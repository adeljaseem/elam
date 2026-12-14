import { timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { boundedFetch } from '../../src/lib/server-fetch';
import { razorpayConfigured, razorpayMode } from '../../src/lib/payment-config';
import { RazorpayClient } from '../../src/lib/razorpay/client';
import { drainPaymentInboxCore } from '../../src/lib/razorpay/inbox-core';

/** The fields below come from Netlify's runtime Context, not request headers.
 * https://docs.netlify.com/build/functions/api/#context-object */
export type PaymentFunctionContext = {
  deploy?: { context?: string; published?: boolean };
  site?: { url?: string };
};
type Environment = Record<string, string | undefined>;
type Dependencies = {
  env?: Environment;
  transport?: typeof fetch;
  log?: (message: string) => void;
  deadlineMs?: number;
};
const workerPath = '/.netlify/functions/elam-payment-worker';
const privateHeaders = { 'Cache-Control': 'private, no-store' };
const reply = (status: number) => new Response(null, { status, headers: privateHeaders });

function httpsOrigin(value: string | undefined) {
  try {
    const url = new URL(value || '');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        url.pathname !== '/' || url.search || url.hash || !url.hostname.includes('.')) return null;
    return url.origin;
  } catch { return null; }
}

function activeOrigin(context: PaymentFunctionContext, env: Environment) {
  if (context.deploy?.context !== 'production' || context.deploy.published !== true ||
      env.ELAM_MAINTENANCE_DRIVER !== 'netlify' || env.ELAM_RUN_MAINTENANCE !== 'false') return null;
  const origin = httpsOrigin(context.site?.url);
  // Only send the secret to this deployment's own canonical origin. A copied
  // preview, forged Host header or arbitrary SITE_URL cannot redirect the call.
  return origin && origin === httpsOrigin(env.SITE_URL) ? origin : null;
}

function maintenanceSecret(env: Environment) {
  const secret = env.ELAM_MAINTENANCE_SECRET || '';
  return secret.length >= 32 && /^[\x21-\x7e]+$/.test(secret) ? secret : null;
}

function database(env: Environment, transport: typeof fetch, signal?: AbortSignal): SupabaseClient {
  if (!httpsOrigin(env.SUPABASE_URL) || !env.SUPABASE_SECRET_KEY?.trim()) throw new Error('database_unavailable');
  const bounded = boundedFetch(transport);
  const timed: typeof fetch = (input, init = {}) => bounded(input, {
    ...init,
    ...(signal ? { signal: init.signal ? AbortSignal.any([init.signal, signal]) : signal } : {}),
  });
  return createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY, {
    global: { fetch: timed }, auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A short five-minute schedule releases stock and checks the queue. It only
 * launches a longer background invocation when there is payment work to do. */
export async function dispatchPayments(_request: Request, context: PaymentFunctionContext, dependencies: Dependencies = {}) {
  const env = dependencies.env ?? process.env;
  const transport = dependencies.transport ?? fetch;
  const log = dependencies.log ?? console.log;
  const origin = activeOrigin(context, env);
  if (!origin) return reply(204);
  const secret = maintenanceSecret(env);
  if (!secret) { log('[ELAM schedule] Configure a valid maintenance secret.'); return reply(503); }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), dependencies.deadlineMs ?? 20_000);
  try {
    const db = database(env, transport, controller.signal);
    const at = new Date().toISOString();
    const [release, pending] = await Promise.all([
      db.rpc('elam_upi_release_expired'),
      db.from('elam_razorpay_inbox').select('event_key').or(
        `and(state.eq.pending,next_attempt.lte.${at}),and(state.eq.processing,lease_until.lte.${at})`,
      ).limit(1),
    ]);
    if (release.error || !Number.isSafeInteger(release.data) || release.data < 0 || pending.error || !Array.isArray(pending.data)) {
      throw new Error('database_unavailable');
    }
    if (!pending.data.length) {
      log(`[ELAM schedule] released=${release.data} queue=empty`);
      return reply(204);
    }
    if (!razorpayConfigured(env)) {
      log('[ELAM schedule] Saved payment jobs need their original Razorpay keys and webhook configuration. Stock cleanup completed.');
      return reply(503);
    }
    const response = await transport(origin + workerPath, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: controller.signal,
      headers: { Authorization: 'Bearer ' + secret },
    });
    await response.body?.cancel();
    if (response.status !== 202) throw new Error('dispatch_unavailable');
    log(`[ELAM schedule] released=${release.data} payment_worker=accepted`);
    return reply(204);
  } catch {
    log('[ELAM schedule] Maintenance did not complete. Saved payment jobs remain available for the next schedule.');
    return reply(503);
  } finally { clearTimeout(timer); }
}

/** Netlify acknowledges a background invocation with 202 before this handler
 * runs. That response means accepted, never verified or paid. Durable SQL
 * leases and provider verification are the source of payment status. */
export async function workPayments(request: Request, context: PaymentFunctionContext, dependencies: Dependencies = {}) {
  const env = dependencies.env ?? process.env;
  const transport = dependencies.transport ?? fetch;
  const log = dependencies.log ?? console.log;
  if (!activeOrigin(context, env)) return reply(204);
  const secret = maintenanceSecret(env);
  if (!secret || request.method !== 'POST') return reply(401);
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply(401);
  const mode = razorpayMode(env);
  if (!mode || !razorpayConfigured(env)) {
    log('[ELAM payment worker] Original Razorpay configuration is unavailable; saved jobs were not claimed.');
    return reply(503);
  }
  try {
    const db = database(env, transport);
    const api = new RazorpayClient(env.RAZORPAY_KEY_ID!, env.RAZORPAY_KEY_SECRET!, transport);
    const result = await drainPaymentInboxCore({ database: () => db, configuration: () => ({ mode, api }) });
    log(`[ELAM payment worker] processed=${result.processed} failed=${result.failed}`);
    if (result.failed) throw new Error('verification_unavailable');
    return reply(204);
  } catch {
    // Do not log provider responses, environment values, bearer tokens or PII.
    log('[ELAM payment worker] Verification could not complete; saved jobs remain available for retry.');
    // Background return values are ignored by Netlify. Throw a fixed error so
    // its invocation retry and failure logs work; SQL still governs due times.
    throw new Error('ELAM payment verification could not complete. Saved jobs remain available for retry.');
  }
}
