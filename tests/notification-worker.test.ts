import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationConfig } from '../src/lib/notifications/config';
import { drainNotifications } from '../src/lib/notifications/worker';
import type { NotificationDelivery, NotificationSendResult } from '../src/lib/notifications/types';

const id = '11111111-1111-4111-8111-111111111111';
const config = notificationConfig({ SITE_URL: 'https://elam.example.test', NODE_ENV: 'production',
  ELAM_NOTIFICATIONS_ENABLED: 'true', ELAM_NOTIFICATION_RUNTIME: 'production',
  TELEGRAM_BOT_TOKEN: '123456:fixture_token_not_real', ELAM_TELEGRAM_CHAT_ID: '12345' });
function delivery(channel: 'email' | 'telegram' | 'whatsapp' = 'telegram'): NotificationDelivery {
  return { id, event_id: id, event: 'paid', audience: 'owner', channel, attempts: 1,
    first_attempt_at: new Date().toISOString(), idempotency_key: 'elam-notification-' + id,
    snapshot: { order_id: id, order_no: 1, reference: 'EL-000001', ticket: id, customer_name: 'Fixture',
      phone: '9000000000', email: 'fixture@example.test', payment_status: 'paid', stage: 'received', article: null,
      subtotal_paise: 10000, postage_paise: 1000, total_paise: 11000, payment_provider: 'manual_upi',
      gateway_mode: null, gateway_refunded_paise: 0, gateway_refund_pending: false, event_type: 'paid',
      event_at: new Date().toISOString(), whatsapp_opt_in: false,
      lines: [{ product_name: 'Fixture pickle', pack_name: '200 g', quantity: 1, unit_paise: 10000 }] } };
}
function fixture(jobs: NotificationDelivery[], options: { outcome?: NotificationSendResult; throwSend?: boolean; finishError?: boolean; expandError?: boolean; claimedError?: boolean } = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const sent: NotificationDelivery[] = [];
  const db = { rpc: async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    if (name === 'elam_notification_expand') return { data: 1, error: options.expandError || null };
    if (name === 'elam_notification_claim') return { data: jobs.shift() ?? null, error: options.claimedError || null };
    if (name === 'elam_notification_finish') return { data: null, error: options.finishError || null };
    throw new Error('Unexpected queue RPC');
  } };
  const dependencies = { database: () => db, configuration: () => config, lease: () => id,
    send: async (job: NotificationDelivery) => {
      sent.push(job);
      if (options.throwSend) throw new Error('secret and recipient must not be propagated');
      return options.outcome ?? { outcome: 'sent' as const, providerId: '12345' };
    } };
  return { calls, sent, dependencies };
}

test('disabled, preview and unconfigured channels do not consume or discard saved events', async () => {
  for (const environment of [{}, { ...process.env, ELAM_NOTIFICATIONS_ENABLED: 'false' }, {
    SITE_URL: 'https://elam.example.test', ELAM_NOTIFICATIONS_ENABLED: 'true', ELAM_NOTIFICATION_RUNTIME: 'production',
  }]) {
    const result = await drainNotifications({ database: () => { throw Error('Database must not be touched'); }, configuration: () => notificationConfig(environment) });
    assert.equal(result.processed, 0);
    assert.equal(result.expanded, 0);
  }
});

test('an immediate order dispatch prioritizes expansion and claim of that same order', async () => {
  const app = fixture([delivery()]);
  const result = await drainNotifications(app.dependencies, { orderId: id });
  assert.equal(result.accepted, 1);
  assert.equal(app.calls[0].args.p_order_id, id);
  assert.equal(app.calls[0].args.p_allow_test, false);
  assert.equal(app.calls[1].args.p_order_id, id);
  assert.deepEqual(app.calls[0].args.p_customer_channels, []);
  const finish = app.calls.find(call => call.name === 'elam_notification_finish')!;
  assert.equal(finish.args.p_lease, id);
  assert.equal(finish.args.p_provider_id, '12345');
  assert.equal(finish.args.p_outcome, 'sent');
});

test('provider errors persist a safe outcome and requested wait without retry loops', async () => {
  const app = fixture([delivery()], { outcome: { outcome: 'retry', error: 'telegram_rate_limit', retryAfterSeconds: 123 } });
  const result = await drainNotifications(app.dependencies);
  assert.equal(result.retrying, 1);
  assert.equal(app.sent.length, 1);
  const finish = app.calls.find(call => call.name === 'elam_notification_finish')!;
  assert.equal(finish.args.p_retry_after_seconds, 123);
  assert.equal(finish.args.p_error, 'telegram_rate_limit');
});

test('unexpected interrupted email send can retry, other channels remain uncertain', async () => {
  for (const channel of ['email', 'telegram', 'whatsapp'] as const) {
    const app = fixture([delivery(channel)], { throwSend: true });
    const result = await drainNotifications(app.dependencies);
    assert.equal(channel === 'email' ? result.retrying : result.unknown, 1);
    const finish = app.calls.find(call => call.name === 'elam_notification_finish')!;
    assert.equal(finish.args.p_outcome, channel === 'email' ? 'retry' : 'unknown');
    assert.equal(JSON.stringify(app.calls).includes('secret and recipient'), false);
  }
});

test('a lost result acknowledgement never causes a second immediate send', async () => {
  const app = fixture([delivery(), delivery()], { finishError: true });
  await assert.rejects(drainNotifications(app.dependencies), /notification_result_unavailable/);
  assert.equal(app.sent.length, 1);
  assert.equal(app.calls.filter(call => call.name === 'elam_notification_claim').length, 1);
});

test('queue errors stop before sending and do not return provider or database private errors', async () => {
  for (const option of [{ expandError: true }, { claimedError: true }]) {
    const app = fixture([delivery()], option);
    await assert.rejects(drainNotifications(app.dependencies), /notification_queue_unavailable/);
    assert.equal(app.sent.length, 0);
  }
});

test('worker limits and time budget leave remaining jobs for the durable schedule', async () => {
  const app = fixture([delivery(), delivery(), delivery()]);
  assert.equal((await drainNotifications(app.dependencies, { limit: 1 })).processed, 1);
  assert.equal(app.sent.length, 1);
  const short = fixture([delivery()]);
  const result = await drainNotifications(short.dependencies, { budgetMs: 1_000 });
  assert.equal(result.deferred, true);
  assert.equal(short.calls.filter(call => call.name === 'elam_notification_claim').length, 0);
});

test('a provider wait beyond the supported window is held for review instead of shortened', async () => {
  for (const delay of [86_401, Infinity]) {
    const app = fixture([delivery()], { outcome: { outcome: 'retry', retryAfterSeconds: delay } });
    const result = await drainNotifications(app.dependencies);
    assert.equal(result.failed, 1);
    const finish = app.calls.find(call => call.name === 'elam_notification_finish')!;
    assert.equal(finish.args.p_outcome, 'failed');
    assert.equal(finish.args.p_error, 'provider_wait_requires_review');
    assert.equal(finish.args.p_retry_after_seconds, null);
  }
});
