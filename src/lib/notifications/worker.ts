import { randomUUID } from 'node:crypto';
import { notificationConfig, type NotificationConfig } from './config';
import { sendNotification } from './providers';
import type { NotificationDelivery, NotificationSendResult } from './types';

export type NotificationDatabase = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};
export type NotificationWorkerResult = {
  expanded: number; processed: number; accepted: number; retrying: number;
  failed: number; unknown: number; skipped: number; deferred: boolean;
};
type Dependencies = {
  database: () => NotificationDatabase;
  configuration?: () => NotificationConfig;
  send?: (delivery: NotificationDelivery, config: NotificationConfig) => Promise<NotificationSendResult>;
  now?: () => number;
  lease?: () => string;
};

/** SQL owns deduplication, consent, ordering, stale-status checks and leases.
 * A failed send never changes an order, payment, stock level or tracking link.
 * A provider acknowledgement is acceptance only, not a delivery/read receipt. */
export async function drainNotifications(
  dependencies: Dependencies,
  options: { limit?: number; budgetMs?: number; orderId?: string | null } = {},
): Promise<NotificationWorkerResult> {
  const result: NotificationWorkerResult = {
    expanded: 0, processed: 0, accepted: 0, retrying: 0,
    failed: 0, unknown: 0, skipped: 0, deferred: false,
  };
  const config = (dependencies.configuration ?? notificationConfig)();
  const { ownerChannels, customerChannels } = config.capabilities;
  // Preserve events while setup is incomplete; do not silently expand to zero
  // recipients. Test orders are also suppressed in SQL and in each adapter.
  if (!config.active || (!ownerChannels.length && !customerChannels.length)) return result;
  const limit = Math.min(40, Math.max(1, Math.floor(options.limit ?? 3)));
  const budget = Math.min(600_000, Math.max(1_000, options.budgetMs ?? 24_000));
  const now = dependencies.now ?? Date.now;
  const deadline = now() + budget;
  const db = dependencies.database();
  const expanded = await db.rpc('elam_notification_expand', {
    p_owner_channels: ownerChannels, p_customer_channels: customerChannels,
    p_allow_test: false, p_limit: 100, p_order_id: options.orderId ?? null,
  });
  if (expanded.error || !Number.isSafeInteger(expanded.data) || Number(expanded.data) < 0) {
    throw new Error('notification_queue_unavailable');
  }
  result.expanded = Number(expanded.data);
  for (let i = 0; i < limit; i++) {
    // Leave enough time for the provider's bounded request and the result write.
    if (now() + 10_000 > deadline) { result.deferred = true; break; }
    const lease = (dependencies.lease ?? randomUUID)();
    const claimed = await db.rpc('elam_notification_claim', {
      p_lease: lease, p_order_id: options.orderId ?? null,
    });
    if (claimed.error) throw new Error('notification_queue_unavailable');
    if (!claimed.data) break;
    const job = claimed.data as NotificationDelivery;
    if (typeof job.id !== 'string' || typeof job.channel !== 'string' || !job.snapshot) {
      throw new Error('notification_job_unavailable');
    }
    let outcome: NotificationSendResult;
    try {
      outcome = await (dependencies.send ?? sendNotification)(job, config);
    } catch {
      // An unexpected transport/runtime exception can occur after acceptance.
      // Only email has a provider idempotency key. Other channels need review.
      outcome = job.channel === 'email'
        ? { outcome: 'retry', error: 'notification_send_interrupted' }
        : { outcome: 'unknown', error: 'notification_acceptance_unknown' };
    }
    if (outcome.outcome === 'retry' && outcome.retryAfterSeconds !== undefined
      && (!Number.isFinite(outcome.retryAfterSeconds) || outcome.retryAfterSeconds > 86_400)) {
      outcome = { outcome: 'failed', error: 'provider_wait_requires_review' };
    }
    const finished = await db.rpc('elam_notification_finish', {
      p_id: job.id, p_lease: lease, p_outcome: outcome.outcome,
      p_provider_id: outcome.providerId ?? null, p_error: outcome.error ?? null,
      p_retry_after_seconds: Number.isFinite(outcome.retryAfterSeconds)
        ? Math.min(86_400, Math.max(0, Math.ceil(outcome.retryAfterSeconds!))) : null,
    });
    // Never immediately re-send after an acknowledgement-write failure. SQL
    // preserves the lease and later handles email deduplication or uncertainty.
    if (finished.error) throw new Error('notification_result_unavailable');
    result.processed++;
    if (outcome.outcome === 'sent') result.accepted++;
    else if (outcome.outcome === 'retry') result.retrying++;
    else result[outcome.outcome]++;
  }
  return result;
}
