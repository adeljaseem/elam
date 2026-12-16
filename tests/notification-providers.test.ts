import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationCapabilities, notificationConfig, notificationProduction, canonicalNotificationOrigin } from '../src/lib/notifications/config';
import { renderNotification } from '../src/lib/notifications/messages';
import { sendNotification } from '../src/lib/notifications/providers';
import type { NotificationDelivery, NotificationSnapshot } from '../src/lib/notifications/types';

const env = {
  NODE_ENV: 'production', ELAM_NOTIFICATION_RUNTIME: 'production', ELAM_NOTIFICATIONS_ENABLED: 'true',
  SITE_URL: 'https://elam.example.test',
  RESEND_API_KEY: 're_unitEmailSecret123456', ELAM_EMAIL_FROM: 'ELAM <orders@example.test>', ELAM_OWNER_EMAIL: 'owner@example.test',
  TELEGRAM_BOT_TOKEN: '123456789:unitTelegramSecret123456', ELAM_TELEGRAM_CHAT_ID: '-100123456789',
  WHATSAPP_ACCESS_TOKEN: 'unitWhatsAppSecret123456', WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
  WHATSAPP_API_VERSION: 'v27.0', ELAM_WHATSAPP_TEMPLATE_LANGUAGE: 'en',
  ELAM_WHATSAPP_OWNER_NUMBER: '919876543210', ELAM_WHATSAPP_OWNER_OPT_IN: 'true',
  ELAM_WHATSAPP_OWNER_TEMPLATE: 'elam_owner_order_update', ELAM_WHATSAPP_CUSTOMER_TEMPLATE: 'elam_customer_order_update',
};
const config = notificationConfig(env);
const snapshot: NotificationSnapshot = {
  order_id: '10000000-0000-4000-8000-000000000001', order_no: 42, reference: 'EL-000042',
  ticket: '20000000-0000-4000-8000-000000000002', customer_name: 'Sample Customer',
  email: 'customer@example.test', phone: '9876543210', payment_status: 'paid', stage: 'received', article: null,
  subtotal_paise: 31900, postage_paise: 8000, total_paise: 39900,
  payment_provider: 'razorpay', gateway_mode: 'live', gateway_refunded_paise: 0, gateway_refund_pending: false,
  event_type: 'payment_captured', event_at: '2026-12-16T10:00:00.000Z', whatsapp_opt_in: true,
  lines: [{ product_name: 'Beef Pickle', pack_name: '200 g', quantity: 1, unit_paise: 31900 }],
};
function delivery(changes: Partial<NotificationDelivery> = {}): NotificationDelivery {
  return { id: '30000000-0000-4000-8000-000000000003', event_id: '40000000-0000-4000-8000-000000000004',
    event: 'payment_captured', audience: 'customer', channel: 'email', snapshot: structuredClone(snapshot),
    attempts: 1, first_attempt_at: new Date().toISOString(), idempotency_key: 'elam-notify/30000000-0000-4000-8000-000000000003',
    whatsapp_opt_in: true, whatsapp_opt_in_at: '2026-12-16T09:59:00.000Z', ...changes };
}
type Call = { url: string; init: RequestInit };
function fixture(responses: (Response | Error | ((call: Call) => Response | Promise<Response>))[]) {
  const calls: Call[] = [];
  const transport: typeof fetch = async (input, init = {}) => {
    const call = { url: String(input), init }; calls.push(call);
    const next = responses.shift();
    assert.ok(next, 'Unexpected provider request');
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? await next(call) : next;
  };
  return { calls, transport };
}
const emailSuccess = () => Response.json({ id: '50000000-0000-4000-8000-000000000005' });
const telegramSuccess = () => Response.json({ ok: true, result: { message_id: 42 } });
const whatsappSuccess = () => Response.json({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.unitMessageId123456' }] });

test('configuration defaults off and exposes only safe capabilities', () => {
  assert.equal(notificationConfig({}).active, false);
  assert.deepEqual(notificationCapabilities({}).ownerChannels, []);
  const c = notificationCapabilities(env);
  assert.deepEqual(c.ownerChannels, ['email', 'telegram', 'whatsapp']);
  assert.deepEqual(c.customerChannels, ['email', 'whatsapp']);
  const publicState = JSON.stringify(c);
  for (const key of ['RESEND_API_KEY', 'ELAM_EMAIL_FROM', 'ELAM_OWNER_EMAIL', 'TELEGRAM_BOT_TOKEN', 'ELAM_TELEGRAM_CHAT_ID',
    'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'ELAM_WHATSAPP_OWNER_NUMBER'] as const) {
    assert.equal(publicState.includes(env[key]), false);
  }
  assert.equal(notificationCapabilities({ ...env, ELAM_WHATSAPP_OWNER_OPT_IN: '' }).ownerWhatsApp, false);
  assert.equal(notificationCapabilities({ ...env, ELAM_WHATSAPP_OWNER_NUMBER: '' }).ownerWhatsApp, false);
  assert.equal(notificationCapabilities({ ...env, ELAM_OWNER_EMAIL: '' }).ownerEmail, false);
  assert.equal(notificationCapabilities({ ...env, ELAM_OWNER_EMAIL: '' }).customerEmail, true);
});

test('production activation is explicit and conflicting preview contexts fail closed', () => {
  assert.equal(notificationProduction({ ELAM_NOTIFICATION_RUNTIME: 'production' }), true); // Native functions have no NODE_ENV/CONTEXT guarantee.
  for (const change of [{ ELAM_NOTIFICATION_RUNTIME: undefined }, { NODE_ENV: 'development' }, { NODE_ENV: 'test' },
    { CONTEXT: 'deploy-preview' }, { NETLIFY_CONTEXT: 'branch-deploy' }, { CONTEXT: 'production', NETLIFY_CONTEXT: 'dev' }]) {
    assert.equal(notificationConfig({ ...env, ...change }).active, false);
  }
  assert.equal(notificationConfig({ ...env, CONTEXT: 'production' }).active, true);
  for (const origin of ['http://elam.example.test', 'https://user:pass@elam.example.test', 'https://elam.example.test/path',
    'https://elam.example.test/?key=secret', 'https://localhost', 'https://127.0.0.1', 'https://elam.example.test:8443']) {
    assert.equal(canonicalNotificationOrigin(origin), '');
    assert.equal(notificationConfig({ ...env, SITE_URL: origin }).active, false);
  }
  assert.equal(canonicalNotificationOrigin('https://elam.example.test/'), 'https://elam.example.test');
});

test('malformed channel settings cannot become outgoing requests', async () => {
  const never: typeof fetch = async () => { assert.fail('Unexpected transport request'); };
  const invalidEmail = notificationConfig({ ...env, ELAM_EMAIL_FROM: 'ELAM <orders@example.test>\r\nBcc:other@example.test' });
  assert.equal((await sendNotification(delivery(), invalidEmail, never)).outcome, 'failed');
  for (const version of ['', 'https://another.test', 'v0.0', 'v27.0/../evil', '27']) {
    assert.equal(notificationConfig({ ...env, WHATSAPP_API_VERSION: version }).whatsapp, null);
  }
  assert.equal(notificationConfig({ ...env, ELAM_WHATSAPP_CUSTOMER_TEMPLATE: 'bad template' }).capabilities.customerWhatsApp, false);
  assert.equal(notificationConfig({ ...env, ELAM_WHATSAPP_TEMPLATE_LANGUAGE: '' }).whatsapp, null);
  assert.equal(notificationConfig({ ...env, ELAM_TELEGRAM_CHAT_ID: '@publicchannel' }).telegram, null);
  assert.equal((await sendNotification(delivery(), notificationConfig({ ...env, ELAM_NOTIFICATIONS_ENABLED: 'false' }), never)).outcome, 'skipped');
  assert.equal((await sendNotification(delivery({ snapshot: { ...snapshot, gateway_mode: 'test' } }), config, never)).error, 'test_payment');
  assert.equal((await sendNotification(delivery({ snapshot: { ...snapshot, gateway_mode: null } }), config, never)).error, 'test_payment');
});

test('queued messages whose channel configuration was removed fail visibly for manual retry after repair', async () => {
  let calls = 0;
  const never: typeof fetch = async () => { calls++; assert.fail('Unexpected transport request'); };
  const cases = [
    { channel: 'email', audience: 'customer', changes: { RESEND_API_KEY: '' }, error: 'email_not_configured' },
    { channel: 'email', audience: 'owner', changes: { ELAM_OWNER_EMAIL: '' }, error: 'owner_email_not_configured' },
    { channel: 'telegram', audience: 'owner', changes: { TELEGRAM_BOT_TOKEN: '' }, error: 'telegram_not_configured' },
    { channel: 'whatsapp', audience: 'customer', changes: { WHATSAPP_ACCESS_TOKEN: '' }, error: 'whatsapp_not_configured' },
    { channel: 'whatsapp', audience: 'customer', changes: { ELAM_WHATSAPP_CUSTOMER_TEMPLATE: '' }, error: 'whatsapp_no_template' },
    { channel: 'whatsapp', audience: 'owner', changes: { ELAM_WHATSAPP_OWNER_NUMBER: '' }, error: 'whatsapp_owner_not_configured' },
  ] as const;
  for (const { channel, audience, changes, error } of cases) {
    const changedConfig = notificationConfig({ ...env, ...changes });
    assert.equal(changedConfig.active, true); // Another channel is still running.
    assert.deepEqual(await sendNotification(delivery({ channel, audience }), changedConfig, never), { outcome: 'failed', error });
  }
  assert.deepEqual(await sendNotification(delivery({ snapshot: { ...snapshot, email: '' } }), config, never), {
    outcome: 'skipped', error: 'email_not_provided',
  });
  assert.deepEqual(await sendNotification(delivery({ channel: 'whatsapp', whatsapp_opt_in: false }), config, never), {
    outcome: 'skipped', error: 'whatsapp_no_consent',
  });
  assert.equal(calls, 0);
});

test('Resend requests use one recipient, canonical private links, escaped HTML and a stable delivery key', async () => {
  const dirty = { ...snapshot, customer_name: '<img src=x onerror=alert(1)> & "Me"',
    lines: [{ ...snapshot.lines[0], product_name: '<script>unsafe</script> & pickle', pack_name: '200 g <b>pack</b>' }] };
  const d = delivery({ snapshot: dirty });
  const f = fixture([emailSuccess(), emailSuccess()]);
  assert.equal((await sendNotification(d, config, f.transport)).outcome, 'sent');
  assert.equal((await sendNotification({ ...d, attempts: 2 }, config, f.transport)).outcome, 'sent');
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].init.body, f.calls[1].init.body);
  for (const call of f.calls) {
    assert.equal(call.url, 'https://api.resend.com/emails');
    assert.equal(call.init.method, 'POST');
    assert.equal(call.init.cache, 'no-store');
    assert.equal(call.init.redirect, 'error');
    assert.ok(call.init.signal instanceof AbortSignal);
    const headers = new Headers(call.init.headers);
    assert.equal(headers.get('authorization'), `Bearer ${env.RESEND_API_KEY}`);
    assert.equal(headers.get('idempotency-key'), d.idempotency_key);
    const body = JSON.parse(String(call.init.body));
    assert.deepEqual(body.to, [snapshot.email]);
    assert.equal(body.bcc, undefined);
    assert.equal(body.cc, undefined);
    assert.ok(body.html.includes('&lt;script&gt;unsafe&lt;/script&gt; &amp; pickle'));
    assert.equal(body.html.includes('<img src=x'), false);
    assert.ok(body.text.includes(`${env.SITE_URL}/track/${snapshot.ticket}`));
    assert.ok(body.text.includes('Payment: Confirmed'));
    assert.equal(body.text.includes('tax invoice'), false);
  }
});

test('pending receipts and inconsistent paid events never claim a payment has succeeded', async () => {
  const pending = { ...snapshot, payment_status: 'pending', event_type: 'created' };
  const message = renderNotification(pending, 'customer', env.SITE_URL);
  assert.match(message.subject, /awaiting payment/);
  assert.ok(message.text.includes(`${env.SITE_URL}/pay/${snapshot.ticket}`));
  assert.match(message.text, /please do not pay again/);
  assert.equal(message.text.includes('Your payment has been confirmed'), false);
  const uncertain = renderNotification({ ...pending, event_type: 'payment_captured' }, 'customer', env.SITE_URL);
  assert.equal(uncertain.text.includes('Your payment has been confirmed'), false);
  const never: typeof fetch = async () => { assert.fail('Unexpected transport request'); };
  assert.equal((await sendNotification(delivery({ snapshot: pending }), config, never)).error, 'unconfirmed_payment');
  assert.equal((await sendNotification(delivery({ event: 'created' }), config, never)).error, 'obsolete_payment_request');
});

test('customer lifecycle copy distinguishes dispatch, delivery records, reviews, cancellations and refunds', () => {
  const dispatch = renderNotification({ ...snapshot, stage: 'shipped', article: 'KL123456789IN' }, 'customer', env.SITE_URL, 'shipped');
  assert.match(dispatch.text, /India Post tracking number: KL123456789IN/);
  assert.match(dispatch.subject, /dispatched/);
  const delivered = renderNotification({ ...snapshot, stage: 'delivered' }, 'customer', env.SITE_URL, 'delivered');
  assert.match(delivered.text, /marked as delivered/);
  const cancelled = renderNotification({ ...snapshot, stage: 'cancelled' }, 'customer', env.SITE_URL, 'cancelled');
  assert.match(cancelled.text, /Cancellation alone does not confirm a refund/);
  const review = renderNotification({ ...snapshot, payment_status: 'review' }, 'customer', env.SITE_URL, 'payment_review');
  assert.match(review.text, /please do not pay again/);
  const partial = renderNotification({ ...snapshot, gateway_refunded_paise: 10000 }, 'customer', env.SITE_URL, 'refunded');
  assert.match(partial.subject, /Partial refund recorded/);
  assert.match(partial.text, /₹100.00/);
  const refund = renderNotification({ ...snapshot, payment_status: 'refunded', gateway_refunded_paise: 39900 }, 'customer', env.SITE_URL, 'refunded');
  assert.match(refund.text, /depends on the payment provider and bank/);
  const inProgress = renderNotification({ ...snapshot, gateway_refund_pending: true }, 'customer', env.SITE_URL, 'refunded');
  assert.match(inProgress.text, /not yet confirmation of a completed refund/);
});

test('owner Telegram alert stays literal and private customer access is never embedded', async () => {
  const f = fixture([telegramSuccess()]);
  const result = await sendNotification(delivery({ channel: 'telegram', audience: 'owner' }), config, f.transport);
  assert.deepEqual(result, { outcome: 'sent', providerId: '42' });
  const call = f.calls[0];
  assert.equal(call.url, `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`);
  const body = JSON.parse(String(call.init.body));
  assert.equal(body.chat_id, env.ELAM_TELEGRAM_CHAT_ID);
  assert.equal(body.parse_mode, undefined);
  assert.deepEqual(body.link_preview_options, { is_disabled: true });
  assert.equal(body.protect_content, true);
  assert.equal(body.disable_notification, undefined); // Owner alert uses normal phone notification settings.
  assert.equal(body.allow_paid_broadcast, undefined);
  assert.ok(body.text.includes(`${env.SITE_URL}/admin/orders/${snapshot.order_id}`));
  for (const value of [snapshot.ticket, snapshot.email, snapshot.phone, snapshot.customer_name]) assert.equal(body.text.includes(value), false);
  assert.ok(body.text.length <= 4096);
  const never: typeof fetch = async () => { assert.fail('Unexpected transport request'); };
  assert.equal((await sendNotification(delivery({ channel: 'telegram' }), config, never)).error, 'telegram_owner_only');
});

test('WhatsApp uses the configured version/template and current claimed opt-in, with no inferred owner permission', async () => {
  const f = fixture([whatsappSuccess(), whatsappSuccess()]);
  const d = delivery({ channel: 'whatsapp', snapshot: { ...snapshot, whatsapp_opt_in: false } });
  assert.equal((await sendNotification(d, config, f.transport)).outcome, 'sent'); // Immutable created snapshot can predate consent.
  assert.equal((await sendNotification(delivery({ channel: 'whatsapp', audience: 'owner' }), config, f.transport)).outcome, 'sent');
  const body = JSON.parse(String(f.calls[0].init.body));
  assert.equal(f.calls[0].url, 'https://graph.facebook.com/v27.0/123456789012345/messages');
  assert.equal(new Headers(f.calls[0].init.headers).get('authorization'), `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`);
  assert.equal(body.to, '91' + snapshot.phone);
  assert.equal(body.type, 'template');
  assert.equal(body.template.name, env.ELAM_WHATSAPP_CUSTOMER_TEMPLATE);
  assert.deepEqual(body.template.language, { code: 'en' });
  assert.equal(body.template.components[0].type, 'body');
  const params = body.template.components[0].parameters;
  assert.equal(params.length, 5);
  assert.deepEqual(params[0], { type: 'text', text: snapshot.reference });
  assert.equal(params[4].text, `${env.SITE_URL}/track/${snapshot.ticket}`);
  const ownerBody = JSON.parse(String(f.calls[1].init.body));
  assert.equal(ownerBody.to, env.ELAM_WHATSAPP_OWNER_NUMBER);
  assert.equal(ownerBody.template.components[0].parameters[4].text, `${env.SITE_URL}/admin/orders/${snapshot.order_id}`);
  assert.equal(String(f.calls[1].init.body).includes(snapshot.ticket), false);
  const never: typeof fetch = async () => { assert.fail('Unexpected transport request'); };
  for (const consent of [undefined, false]) assert.equal((await sendNotification(delivery({ channel: 'whatsapp', whatsapp_opt_in: consent }), config, never)).error, 'whatsapp_no_consent');
  assert.equal((await sendNotification(delivery({ channel: 'whatsapp', audience: 'owner' }), notificationConfig({ ...env, ELAM_WHATSAPP_OWNER_OPT_IN: '' }), never)).error, 'whatsapp_no_owner_consent');
});

test('HTTP success requires a valid provider acknowledgement, never just status 200', async () => {
  for (const [channel, audience, body, expected] of [
    ['email', 'customer', {}, 'retry'], ['email', 'customer', { error: 'private' }, 'retry'],
    ['telegram', 'owner', { ok: false, error_code: 403, description: 'private' }, 'failed'],
    ['telegram', 'owner', { ok: true, result: {} }, 'unknown'],
    ['whatsapp', 'customer', { messages: [] }, 'unknown'],
    ['whatsapp', 'customer', { error: { code: 190, message: 'private' } }, 'failed'],
  ] as const) {
    const f = fixture([Response.json(body)]);
    assert.equal((await sendNotification(delivery({ channel, audience }), config, f.transport)).outcome, expected);
    assert.equal(f.calls.length, 1);
  }
});

test('known rejection can retry with provider delay; non-idempotent ambiguous failures stay unknown', async () => {
  const cases: [NotificationDelivery['channel'], NotificationDelivery['audience'], Response, string, number?][] = [
    ['email', 'customer', Response.json({ name: 'concurrent_idempotent_requests' }, { status: 409 }), 'retry'],
    ['email', 'customer', Response.json({ name: 'invalid_idempotent_request' }, { status: 409 }), 'failed'],
    ['email', 'customer', new Response('private', { status: 503 }), 'retry'],
    ['email', 'customer', new Response('private', { status: 429, headers: { 'retry-after': '60' } }), 'retry', 60],
    ['telegram', 'owner', Response.json({ ok: false, error_code: 429, parameters: { retry_after: 90 } }, { status: 429 }), 'retry', 90],
    ['telegram', 'owner', Response.json({ ok: false, error_code: 500 }, { status: 500 }), 'retry'],
    ['telegram', 'owner', new Response('private', { status: 503 }), 'unknown'],
    ['telegram', 'owner', new Response('private', { status: 408 }), 'unknown'],
    ['whatsapp', 'customer', Response.json({ error: { code: 130429 } }, { status: 400, headers: { 'retry-after': '120' } }), 'retry', 120],
    ['whatsapp', 'customer', Response.json({ error: { code: 131016 } }, { status: 503 }), 'retry'],
    ['whatsapp', 'customer', Response.json({ error: { code: 132000 } }, { status: 400 }), 'failed'],
    ['whatsapp', 'customer', new Response('private', { status: 502 }), 'unknown'],
  ];
  for (const [channel, audience, response, expected, delay] of cases) {
    const f = fixture([response]);
    const result = await sendNotification(delivery({ channel, audience }), config, f.transport);
    assert.equal(result.outcome, expected);
    assert.equal(result.retryAfterSeconds, delay);
    assert.equal(JSON.stringify(result).includes('private'), false);
    assert.equal(f.calls.length, 1);
  }
});

test('provider/transport failure text and credentials never escape into diagnostic results', async () => {
  for (const [channel, audience, secret] of [
    ['email', 'customer', env.RESEND_API_KEY], ['telegram', 'owner', env.TELEGRAM_BOT_TOKEN], ['whatsapp', 'customer', env.WHATSAPP_ACCESS_TOKEN],
  ] as const) {
    for (const response of [new Error(`Private transport ${secret} ${snapshot.email}`), new Response(`Private provider ${secret}`, { status: 401 })]) {
      const f = fixture([response]);
      const result = await sendNotification(delivery({ channel, audience }), config, f.transport);
      assert.equal(JSON.stringify(result).includes(secret), false);
      assert.equal(JSON.stringify(result).includes(snapshot.email), false);
      assert.equal(f.calls.length, 1);
    }
  }
});

test('provider waits over 24 hours or malformed/nonfinite waits require review instead of an early retry', async () => {
  for (const [channel, audience] of [['email', 'customer'], ['telegram', 'owner'], ['whatsapp', 'customer']] as const) {
    for (const delay of ['86401', '9'.repeat(400), 'Infinity']) {
      const response = channel === 'telegram'
        ? Response.json({ ok: false, error_code: 429, parameters: { retry_after: delay } }, { status: 429 })
        : new Response('rate limited', { status: 429, headers: { 'retry-after': delay } });
      const f = fixture([response]);
      assert.deepEqual(await sendNotification(delivery({ channel, audience }), config, f.transport), {
        outcome: 'failed', error: 'provider_wait_requires_review',
      });
      assert.equal(f.calls.length, 1);
    }
  }
});

test('Resend retry is blocked once its 24-hour deduplication window may have ended', async () => {
  const never: typeof fetch = async () => { assert.fail('Unexpected transport request'); };
  for (const first_attempt_at of [null, 'not-a-date', new Date(Date.now() - 24 * 3600_000).toISOString()]) {
    const result = await sendNotification(delivery({ attempts: 2, first_attempt_at }), config, never);
    assert.equal(result.outcome, 'unknown');
    assert.equal(result.error, 'email_idempotency_window_ended');
  }
});

test('hung transports abort at eight seconds and non-idempotent messages are never silently replayed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const channel of ['email', 'telegram', 'whatsapp'] as const) {
    let calls = 0;
    let signal: AbortSignal | null | undefined;
    const transport: typeof fetch = async (_url, init) => { calls++; signal = init?.signal; return await new Promise<Response>(() => {}); };
    const pending = sendNotification(delivery({ channel, audience: channel === 'telegram' ? 'owner' : 'customer' }), config, transport);
    t.mock.timers.tick(8_001);
    const result = await pending;
    assert.equal(result.outcome, channel === 'email' ? 'retry' : 'unknown');
    assert.equal(signal?.aborted, true);
    assert.equal(calls, 1);
  }
});

test('a stalled response body is bounded by the same deadline and malformed snapshots never send', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture([() => ({ ok: true, status: 200, headers: new Headers(), json: () => new Promise<unknown>(() => {}) }) as Response]);
  const pending = sendNotification(delivery({ channel: 'telegram', audience: 'owner' }), config, f.transport);
  await Promise.resolve();
  t.mock.timers.tick(8_001);
  assert.equal((await pending).outcome, 'unknown');
  assert.equal(f.calls.length, 1);
  const never: typeof fetch = async () => { assert.fail('Unexpected transport request'); };
  assert.equal((await sendNotification(delivery({ snapshot: { ...snapshot, total_paise: Number.NaN } }), config, never)).error, 'invalid_snapshot');
  assert.equal((await sendNotification(delivery({ snapshot: { ...snapshot, ticket: '../other-order' } }), config, never)).error, 'invalid_snapshot');
});
