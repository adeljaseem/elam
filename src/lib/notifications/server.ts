import 'server-only';
import { after } from 'next/server';
import { eventDb } from '@/lib/supabase';
import { notificationConfig } from './config';
import { drainNotifications } from './worker';

/** Best effort immediately after the response; the durable Netlify schedule is
 * the fallback if an invocation ends before this work can run. */
export async function dispatchOrderNotifications(orderId?: string | null) {
  return drainNotifications({ database: eventDb }, { limit: 3, budgetMs: 24_000, orderId });
}

export function isNotificationRequest(request: Request): boolean {
  const config = notificationConfig();
  return config.active && new URL(request.url).origin === config.siteOrigin;
}

/** Call only from a successful mutation route, never during page rendering. */
export function scheduleNotificationDispatch(request: Request, orderId?: string | null) {
  if (!isNotificationRequest(request)) return;
  after(async () => {
    try { await dispatchOrderNotifications(orderId); }
    catch { console.warn('[ELAM notifications] Saved updates remain queued for the next worker.'); }
  });
}
