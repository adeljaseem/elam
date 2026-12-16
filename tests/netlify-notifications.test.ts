import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { dispatchNotifications, workNotifications } from '../netlify/lib/notification-maintenance';
import { config as dispatchConfig } from '../netlify/functions/elam-notification-dispatch';
import { config as workerConfig } from '../netlify/functions/elam-notification-worker';
import type { NotificationDelivery } from '../src/lib/notifications/types';

const secret = 'synthetic-notification-maintenance-' + 'x'.repeat(32);
const env = {
  SITE_URL: 'https://elam-notifications-fixture.netlify.app',
  ELAM_MAINTENANCE_DRIVER: 'netlify', ELAM_RUN_MAINTENANCE: 'false',
  ELAM_MAINTENANCE_SECRET: secret, ELAM_NOTIFICATION_RUNTIME: 'production', ELAM_NOTIFICATIONS_ENABLED: 'true',
  SUPABASE_URL: 'https://notifications-fixture.supabase.co', SUPABASE_SECRET_KEY: 'synthetic-server-key',
  RESEND_API_KEY: 're_synthetic_key', ELAM_EMAIL_FROM: 'ELAM <orders@example.test>', ELAM_OWNER_EMAIL: 'owner@example.test',
  TELEGRAM_BOT_TOKEN: '123456:synthetic_telegram_token', ELAM_TELEGRAM_CHAT_ID: '987654321',
};
const context = { deploy: { context: 'production', published: true }, site: { url: env.SITE_URL } };
const scheduled = () => new Request(env.SITE_URL + '/.netlify/functions/elam-notification-dispatch', { method: 'POST' });
const authorized = () => new Request(env.SITE_URL + '/.netlify/functions/elam-notification-worker', {
  method: 'POST', headers: { Authorization: 'Bearer ' + secret },
});

function delivery(index = 0, channel: 'email' | 'telegram' = 'email'): NotificationDelivery {
  const id = '11111111-1111-4111-8111-' + String(index + 1).padStart(12, '0');
  return {
    id, event_id: '22222222-2222-4222-8222-222222222222', event: 'paid', audience: 'owner', channel,
    attempts: 1, first_attempt_at: new Date().toISOString(), idempotency_key: 'elam-notification/' + id,
    snapshot: {
      order_id: '33333333-3333-4333-8333-333333333333', order_no: 1, reference: 'EL-000001',
      ticket: '44444444-4444-4444-8444-444444444444', customer_name: 'Private Fixture Customer',
      email: 'private-customer@example.test', phone: '+916000000000', payment_status: 'paid', stage: 'confirmed',
      article: null, subtotal_paise: 10_000, postage_paise: 5_000, total_paise: 15_000,
      payment_provider: 'manual_upi', gateway_mode: null, gateway_refunded_paise: 0, gateway_refund_pending: false,
      event_type: 'paid', event_at: '2026-12-16T07:00:00Z', whatsapp_opt_in: false,
      lines: [{ product_name: 'Lemon pickle', pack_name: '200 g', quantity: 1, unit_paise: 10_000 }],
    },
  };
}

type FixtureOptions = {
  unexpanded?: boolean; due?: boolean; expired?: boolean; jobs?: number;
  providerStatus?: number; providerThrows?: boolean; channel?: 'email' | 'telegram';
  dispatchStatus?: number; queueError?: boolean; finishError?: boolean;
};

function fixture(options: FixtureOptions = {}) {
  let unexpanded = options.unexpanded ?? false;
  const entries = Array.from({ length: options.jobs ?? 1 }, (_, index) => ({
    job: delivery(index, options.channel), state: 'pending', due: options.due ?? true, lease: '',
  }));
  const calls: { url: URL; init: RequestInit }[] = [];
  const logs: string[] = [];
  const finished: Record<string, unknown>[] = [];
  let providerCalls = 0;
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)); calls.push({ url, init });
    const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    if (url.hostname === 'notifications-fixture.supabase.co') {
      assert.equal(new Headers(init.headers).get('apikey'), env.SUPABASE_SECRET_KEY);
      if (url.pathname.endsWith('/elam_notification_events')) {
        assert.equal(url.searchParams.get('select'), 'id');
        assert.equal(url.searchParams.get('expanded_at'), 'is.null');
        assert.equal(url.searchParams.get('limit'), '1');
        if (options.queueError) return Response.json({ message: 'PRIVATE_DATABASE_ERROR' }, { status: 503 });
        return Response.json(unexpanded ? [{ id: delivery().event_id }] : []);
      }
      if (url.pathname.endsWith('/elam_notification_deliveries')) {
        assert.equal(url.searchParams.get('select'), 'id');
        assert.equal(url.searchParams.get('limit'), '1');
        assert.match(url.searchParams.get('or') || '', /state.eq.pending,next_attempt.lte/);
        assert.match(url.searchParams.get('or') || '', /state.eq.processing,lease_until.lte/);
        return Response.json(entries.some(entry => entry.due) || options.expired ? [{ id: delivery().id }] : []);
      }
      if (url.pathname.endsWith('/elam_notification_expand')) {
        assert.equal(body.p_allow_test, false);
        assert.deepEqual(body.p_owner_channels, ['email', 'telegram']);
        const count = unexpanded ? 1 : 0; unexpanded = false;
        return Response.json(count);
      }
      if (url.pathname.endsWith('/elam_notification_claim')) {
        const entry = entries.find(entry => entry.state === 'pending' && entry.due);
        if (!entry) return Response.json(null);
        entry.state = 'processing'; entry.lease = String(body.p_lease);
        return Response.json(entry.job);
      }
      if (url.pathname.endsWith('/elam_notification_finish')) {
        finished.push(body);
        if (options.finishError) return Response.json({ message: 'PRIVATE_ACKNOWLEDGEMENT_ERROR' }, { status: 503 });
        const entry = entries.find(entry => entry.job.id === body.p_id && entry.lease === body.p_lease);
        if (entry) { entry.state = body.p_outcome === 'retry' ? 'pending' : String(body.p_outcome); entry.due = false; }
        return new Response(null, { status: 204 });
      }
    }
    if (url.hostname === 'api.resend.com' || url.hostname === 'api.telegram.org') {
      providerCalls++;
      assert.equal(init.method, 'POST'); assert.equal(init.redirect, 'error'); assert.ok(init.signal);
      if (options.providerThrows) throw new Error('PRIVATE_TRANSPORT_ERROR_WITH_TOKEN_' + env.TELEGRAM_BOT_TOKEN);
      if ((options.providerStatus ?? 200) !== 200) {
        return Response.json({ message: 'PRIVATE_PROVIDER_ERROR' }, { status: options.providerStatus, headers: { 'Retry-After': '120' } });
      }
      return url.hostname === 'api.resend.com'
        ? Response.json({ id: 'synthetic_email_message_' + providerCalls })
        : Response.json({ ok: true, result: { message_id: providerCalls } });
    }
    if (url.origin === env.SITE_URL && url.pathname === '/.netlify/functions/elam-notification-worker') {
      assert.equal(init.method, 'POST'); assert.equal(init.redirect, 'error');
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + secret);
      return new Response(null, { status: options.dispatchStatus ?? 202 });
    }
    throw new Error('Unexpected mocked notification request');
  };
  return { calls, logs, finished, entries, transport, get providerCalls() { return providerCalls; },
    options: { env, transport, log: (message: string) => logs.push(message) } };
}

function assertPrivateLogs(logs: string[]) {
  const text = logs.join('\n');
  for (const value of [secret, env.SUPABASE_SECRET_KEY, env.RESEND_API_KEY, env.TELEGRAM_BOT_TOKEN,
    'Private Fixture Customer', 'private-customer@example.test', 'PRIVATE_', delivery().snapshot.ticket]) {
    assert.ok(!text.includes(value), 'Operational logs must not contain private values');
  }
}

test('notification native functions declare a five-minute schedule/background job and bundle without Next', async () => {
  assert.equal(dispatchConfig.schedule, '*/5 * * * *');
  assert.deepEqual(workerConfig, { background: true, method: 'POST' });
  for (const name of ['elam-notification-dispatch', 'elam-notification-worker']) {
    const result = await build({ entryPoints: [`netlify/functions/${name}.ts`], bundle: true, write: false,
      platform: 'node', target: 'node24', format: 'cjs', metafile: true, logLevel: 'silent' });
    assert.ok(!Object.keys(result.metafile.inputs).some(path => /(?:^|\/)(?:next|server-only)\//.test(path)));
  }
});

test('notification dispatcher checks only queue IDs and avoids background invocations for an empty queue', async () => {
  const f = fixture({ due: false });
  const response = await dispatchNotifications(scheduled(), context, f.options);
  assert.equal(response.status, 204); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(f.calls.length, 2); assert.equal(f.providerCalls, 0);
  assert.match(f.logs[0], /queue=empty/);
});

test('unexpanded events, due jobs and expired leases each launch only the canonical background endpoint', async () => {
  for (const setup of [{ unexpanded: true, due: false }, { due: true }, { expired: true, due: false }]) {
    const f = fixture(setup);
    const spoofed = new Request('https://unrelated.example.test/schedule', { headers: { Host: 'unrelated.example.test' } });
    assert.equal((await dispatchNotifications(spoofed, context, f.options)).status, 204);
    assert.equal(f.calls.length, 3); assert.equal(f.calls[2].url.origin, context.site.url);
    assert.equal(f.providerCalls, 0); assert.equal(f.finished.length, 0);
    assert.equal(f.entries[0].state, 'pending', '202 is invocation acceptance, never delivery or a SQL claim');
    assertPrivateLogs(f.logs);
  }
});

test('actual published production context, origin, driver and enablement independently guard every side effect', async () => {
  const cases = [
    { c: { ...context, deploy: { context: 'deploy-preview', published: true } }, e: { ...env, CONTEXT: 'production' } },
    { c: { ...context, deploy: { context: 'branch-deploy', published: true } }, e: env },
    { c: { ...context, deploy: { context: 'production', published: false } }, e: env },
    { c: {}, e: env },
    { c: context, e: { ...env, ELAM_MAINTENANCE_DRIVER: 'node' } },
    { c: context, e: { ...env, ELAM_RUN_MAINTENANCE: 'true' } },
    { c: context, e: { ...env, ELAM_NOTIFICATIONS_ENABLED: 'false' } },
    { c: context, e: { ...env, ELAM_NOTIFICATION_RUNTIME: '' } },
    { c: context, e: { ...env, NODE_ENV: 'development' } },
    { c: context, e: { ...env, SITE_URL: 'https://unrelated.example.test' } },
    { c: context, e: { ...env, SITE_URL: env.SITE_URL + '/path' } },
    { c: context, e: { ...env, SITE_URL: env.SITE_URL + '?redirect=other' } },
    { c: context, e: { ...env, SITE_URL: 'https://user:password@elam-notifications-fixture.netlify.app' } },
    { c: { ...context, site: { url: 'http://elam-notifications-fixture.netlify.app' } }, e: { ...env, SITE_URL: 'http://elam-notifications-fixture.netlify.app' } },
  ];
  for (const { c, e } of cases) {
    const f = fixture(); const options = { ...f.options, env: e };
    assert.equal((await dispatchNotifications(scheduled(), c, options)).status, 204);
    assert.equal((await workNotifications(authorized(), c, options)).status, 204);
    assert.equal(f.calls.length, 0);
  }
});

test('actual Netlify production context is trusted over a stale environment context', async () => {
  const f = fixture({ due: false });
  assert.equal((await dispatchNotifications(scheduled(), context, { ...f.options, env: { ...env, CONTEXT: 'deploy-preview' } })).status, 204);
  assert.equal(f.calls.length, 2);
});

test('worker rejects incorrect bearer tokens and methods before reading private data', async () => {
  for (const token of ['', 'Bearer wrong', 'Bearer ' + secret.replace('x', 'y')]) {
    const f = fixture();
    const request = new Request(env.SITE_URL, { method: 'POST', headers: { Authorization: token } });
    assert.equal((await workNotifications(request, context, f.options)).status, 401);
    assert.equal(f.calls.length, 0);
  }
  const f = fixture();
  assert.equal((await workNotifications(new Request(env.SITE_URL), context, f.options)).status, 401);
  for (const token of ['short', 'x'.repeat(31), 'x'.repeat(32) + ' ']) {
    const options = { ...f.options, env: { ...env, ELAM_MAINTENANCE_SECRET: token } };
    assert.equal((await dispatchNotifications(scheduled(), context, options)).status, 503);
    assert.equal((await workNotifications(authorized(), context, options)).status, 401);
  }
  assert.equal(f.calls.length, 0);
});

test('unconfigured channels keep saved events untouched', async () => {
  const f = fixture({ unexpanded: true });
  const options = { ...f.options, env: { ...env, RESEND_API_KEY: '', TELEGRAM_BOT_TOKEN: '' } };
  assert.equal((await dispatchNotifications(scheduled(), context, options)).status, 503);
  assert.equal(f.calls.length, 2);
  assert.equal((await workNotifications(authorized(), context, options)).status, 503);
  assert.equal(f.calls.length, 2); assert.equal(f.entries[0].state, 'pending');
});

test('duplicate native workers rely on SQL leases and record provider acceptance once', async () => {
  const f = fixture({ unexpanded: true });
  const responses = await Promise.all([
    workNotifications(authorized(), context, f.options), workNotifications(authorized(), context, f.options),
  ]);
  assert.deepEqual(responses.map(response => response.status), [204, 204]);
  assert.equal(f.providerCalls, 1); assert.equal(f.finished.length, 1); assert.equal(f.entries[0].state, 'sent');
  assert.equal(f.finished[0].p_outcome, 'sent');
  assert.ok(f.calls.every(call => !/elam_(?:gateway_apply|upi_set_stage|upi_verify)/.test(call.url.pathname)));
  await workNotifications(authorized(), context, f.options);
  assert.equal(f.providerCalls, 1);
  assertPrivateLogs(f.logs);
});

test('temporary email errors retain SQL retry timing and log no recipient or provider details', async () => {
  const f = fixture({ providerStatus: 503 });
  await assert.rejects(() => workNotifications(authorized(), context, f.options), /retries are pending/);
  assert.equal(f.entries[0].state, 'pending'); assert.equal(f.entries[0].due, false);
  assert.equal(f.finished[0].p_outcome, 'retry'); assert.equal(f.finished[0].p_retry_after_seconds, 120);
  assert.equal((await workNotifications(authorized(), context, f.options)).status, 204);
  assert.equal(f.providerCalls, 1, 'background retries must respect SQL due times');
  assertPrivateLogs(f.logs);
});

test('uncertain Telegram acceptance is surfaced for review and is not called an automatic retry', async () => {
  const f = fixture({ channel: 'telegram', providerThrows: true });
  await assert.rejects(() => workNotifications(authorized(), context, f.options), /notifications need review/);
  assert.equal(f.entries[0].state, 'unknown'); assert.equal(f.finished[0].p_outcome, 'unknown');
  assert.equal((await workNotifications(authorized(), context, f.options)).status, 204);
  assert.equal(f.providerCalls, 1);
  assertPrivateLogs(f.logs);
});

test('acknowledgement write failure leaves the lease in place without immediately resending', async () => {
  const f = fixture({ finishError: true });
  await assert.rejects(() => workNotifications(authorized(), context, f.options), /work was interrupted/);
  assert.equal(f.providerCalls, 1); assert.equal(f.entries[0].state, 'processing');
  assert.equal((await workNotifications(authorized(), context, f.options)).status, 204);
  assert.equal(f.providerCalls, 1); assertPrivateLogs(f.logs);
});

test('native notification workers handle at most twelve messages per invocation', async () => {
  const f = fixture({ jobs: 15 });
  assert.equal((await workNotifications(authorized(), context, f.options)).status, 204);
  assert.equal(f.providerCalls, 12);
  assert.equal(f.entries.filter(entry => entry.state === 'pending').length, 3);
});

test('dispatcher rejects redirect/non-202 acknowledgements and failed queue reads', async () => {
  for (const options of [{ dispatchStatus: 302 }, { dispatchStatus: 200 }, { queueError: true }]) {
    const f = fixture(options);
    assert.equal((await dispatchNotifications(scheduled(), context, f.options)).status, 503);
    assert.equal(f.entries[0].state, 'pending'); assert.equal(f.providerCalls, 0); assertPrivateLogs(f.logs);
  }
});

test('dispatch and worker database waits abort at their bounded invocation deadline', async () => {
  let aborted = 0;
  const transport: typeof fetch = async (_input, init) => new Promise((_resolve, reject) => {
    const fail = () => { aborted++; reject(new DOMException('Aborted', 'AbortError')); };
    if (init?.signal?.aborted) fail(); else init?.signal?.addEventListener('abort', fail, { once: true });
  });
  const start = Date.now();
  assert.equal((await dispatchNotifications(scheduled(), context, { env, transport, log: () => {}, deadlineMs: 20 })).status, 503);
  assert.equal(aborted, 2);
  await assert.rejects(() => workNotifications(authorized(), context, { env, transport, log: () => {}, deadlineMs: 20 }), /work was interrupted/);
  assert.equal(aborted, 3);
  assert.ok(Date.now() - start < 1_000);
});
