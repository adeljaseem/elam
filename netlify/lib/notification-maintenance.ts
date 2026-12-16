import { timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { boundedFetch } from '../../src/lib/server-fetch';
import { canonicalNotificationOrigin, notificationConfig, type NotificationEnvironment } from '../../src/lib/notifications/config';
import { sendNotification } from '../../src/lib/notifications/providers';
import { drainNotifications } from '../../src/lib/notifications/worker';

/** These fields come from Netlify's runtime Context, never request headers. */
export type NotificationFunctionContext = {
  deploy?: { context?: string; published?: boolean };
  site?: { url?: string };
};
type Dependencies = {
  env?: NotificationEnvironment;
  transport?: typeof fetch;
  log?: (message: string) => void;
  deadlineMs?: number;
};
const workerPath = '/.netlify/functions/elam-notification-worker';
const privateHeaders = { 'Cache-Control': 'private, no-store' };
const reply = (status: number) => new Response(null, { status, headers: privateHeaders });

function activeOrigin(context: NotificationFunctionContext, env: NotificationEnvironment) {
  if (context.deploy?.context !== 'production' || context.deploy.published !== true
    || env.ELAM_MAINTENANCE_DRIVER !== 'netlify' || env.ELAM_RUN_MAINTENANCE !== 'false'
    || env.ELAM_NOTIFICATION_RUNTIME !== 'production' || env.ELAM_NOTIFICATIONS_ENABLED !== 'true') return null;
  const origin = canonicalNotificationOrigin(context.site?.url || '');
  // A copied preview configuration, forged Host header or unrelated SITE_URL
  // must never receive the maintenance token or send a notification.
  return origin && origin === canonicalNotificationOrigin(env.SITE_URL || '') ? origin : null;
}

function maintenanceSecret(env: NotificationEnvironment) {
  const secret = env.ELAM_MAINTENANCE_SECRET || '';
  return secret.length >= 32 && /^[\x21-\x7e]+$/.test(secret) ? secret : null;
}

function timedTransport(transport: typeof fetch, signal: AbortSignal): typeof fetch {
  const bounded = boundedFetch(transport);
  return (input, init = {}) => {
    const supplied = init.signal || (input instanceof Request ? input.signal : undefined);
    return bounded(input, { ...init, signal: supplied ? AbortSignal.any([supplied, signal]) : signal });
  };
}

function database(env: NotificationEnvironment, transport: typeof fetch): SupabaseClient {
  if (!canonicalNotificationOrigin(env.SUPABASE_URL || '') || !env.SUPABASE_SECRET_KEY?.trim()) {
    throw new Error('notification_database_unavailable');
  }
  return createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY, {
    global: { fetch: transport }, auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The five-minute schedule only probes IDs and launches a background worker.
 * A 202 means the invocation was accepted, not that any message was delivered. */
export async function dispatchNotifications(_request: Request, context: NotificationFunctionContext, dependencies: Dependencies = {}) {
  const env = dependencies.env ?? process.env;
  const log = dependencies.log ?? console.log;
  const origin = activeOrigin(context, env);
  if (!origin) return reply(204);
  const secret = maintenanceSecret(env);
  if (!secret) { log('[ELAM notification schedule] Configure a valid maintenance secret.'); return reply(503); }
  const config = notificationConfig({ ...env, CONTEXT: context.deploy!.context });
  if (!config.active) return reply(204);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(20_000, Math.max(1, dependencies.deadlineMs ?? 20_000)));
  const transport = timedTransport(dependencies.transport ?? fetch, controller.signal);
  try {
    const db = database(env, transport);
    const at = new Date().toISOString();
    const [events, deliveries] = await Promise.all([
      db.from('elam_notification_events').select('id').is('expanded_at', null).limit(1),
      db.from('elam_notification_deliveries').select('id').or(
        `and(state.eq.pending,next_attempt.lte.${at}),and(state.eq.processing,lease_until.lte.${at})`,
      ).limit(1),
    ]);
    if (events.error || deliveries.error || !Array.isArray(events.data) || !Array.isArray(deliveries.data)) {
      throw new Error('notification_queue_unavailable');
    }
    if (!events.data.length && !deliveries.data.length) {
      log('[ELAM notification schedule] queue=empty');
      return reply(204);
    }
    if (!config.capabilities.ownerChannels.length && !config.capabilities.customerChannels.length) {
      log('[ELAM notification schedule] Configure an order notification channel. Saved events have not been claimed.');
      return reply(503);
    }
    const response = await transport(origin + workerPath, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + secret },
    });
    await response.body?.cancel();
    if (response.status !== 202) throw new Error('notification_dispatch_unavailable');
    log('[ELAM notification schedule] background_worker=accepted');
    return reply(204);
  } catch {
    log('[ELAM notification schedule] Dispatch did not complete. Saved events remain available for the next schedule.');
    return reply(503);
  } finally { clearTimeout(timer); }
}

/** SQL controls leases, consent, due times and duplicate protection. Only the
 * current published production deployment may run this bounded worker. */
export async function workNotifications(request: Request, context: NotificationFunctionContext, dependencies: Dependencies = {}) {
  const env = dependencies.env ?? process.env;
  const log = dependencies.log ?? console.log;
  if (!activeOrigin(context, env)) return reply(204);
  const secret = maintenanceSecret(env);
  if (!secret || request.method !== 'POST') return reply(401);
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply(401);
  const config = notificationConfig({ ...env, CONTEXT: context.deploy!.context });
  if (!config.active) return reply(204);
  if (!config.capabilities.ownerChannels.length && !config.capabilities.customerChannels.length) {
    log('[ELAM notification worker] Configure an order notification channel. Saved events have not been claimed.');
    return reply(503);
  }
  const controller = new AbortController();
  const budgetMs = Math.min(120_000, Math.max(1, dependencies.deadlineMs ?? 120_000));
  const timer = setTimeout(() => controller.abort(), budgetMs);
  const transport = timedTransport(dependencies.transport ?? fetch, controller.signal);
  let result: Awaited<ReturnType<typeof drainNotifications>>;
  try {
    const db = database(env, transport);
    result = await drainNotifications({
      database: () => db,
      configuration: () => config,
      send: (delivery, configuration) => sendNotification(delivery, configuration, transport),
    }, { limit: 12, budgetMs });
  } catch {
    log('[ELAM notification worker] Work was interrupted. Check Order notifications; eligible queued jobs retry and uncertain messages may need review.');
    // Netlify ignores a background handler's returned response. Throw a fixed
    // error so invocation failures are visible without logging tokens or PII.
    throw new Error('ELAM notification work was interrupted. Check Order notifications.');
  } finally { clearTimeout(timer); }
  log(`[ELAM notification worker] processed=${result.processed} accepted=${result.accepted} retrying=${result.retrying} failed=${result.failed} unknown=${result.unknown} skipped=${result.skipped} deferred=${result.deferred}`);
  if (result.failed || result.unknown) {
    throw new Error('ELAM notifications need review. Check Order notifications; only queued jobs retry automatically.');
  }
  if (result.retrying) {
    throw new Error('ELAM notification retries are pending. Saved jobs obey their queue retry times.');
  }
  return reply(204);
}
