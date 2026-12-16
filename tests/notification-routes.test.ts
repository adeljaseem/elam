import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { FormError } from '../src/lib/form-error';
import { checkoutProofHash, canStartCheckout, uuidPattern } from '../src/lib/checkout-proof';
import { validNotificationEmail } from '../src/lib/notifications/config';

function load<T>(path: string, dependencies: Record<string, unknown>): T {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)((name: string) => {
    assert.ok(Object.hasOwn(dependencies, name), 'Unexpected dependency ' + name);
    return dependencies[name];
  }, module, module.exports);
  return module.exports as T;
}

const origin = 'https://elam.example.test';
const ticket = '10000000-0000-4000-8000-000000000001';
const orderId = '20000000-0000-4000-8000-000000000002';
const deliveryId = '30000000-0000-4000-8000-000000000003';
const adminId = '40000000-0000-4000-8000-000000000004';
const proofHash = 'a'.repeat(64);
const sensitive = 'private-database-value-phone-email-token-must-not-appear';
const http = load<typeof import('../src/lib/http')>('../src/lib/http.ts', {
  'server-only': {}, 'next/server': { NextResponse: Response },
  './config': { siteOrigin: () => origin }, './form-error': { FormError },
});
type Route = { POST(request: Request): Promise<Response> };
type RpcCall = { name: string; args: Record<string, unknown> };
type Scheduled = { request: Request; order?: string | null };
function request(path: string, fields: Record<string, string>, requestOrigin: string | null = origin): Request {
  return new Request(origin + path, { method: 'POST', body: new URLSearchParams(fields),
    headers: { Accept: 'application/json', ...(requestOrigin ? { Origin: requestOrigin } : {}) } });
}
function paymentJson(body: Record<string, unknown>, status = 200) {
  return Response.json({ ...body, ok: status < 400 }, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
function paymentFailure(error: unknown) {
  return paymentJson({ message: error instanceof FormError ? error.message : 'The payment request could not be completed.' },
    error instanceof FormError ? error.status : 503);
}
async function safeBody(response: Response) {
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const body = await response.json();
  assert.equal(JSON.stringify(body).includes(sensitive), false);
  assert.equal(JSON.stringify(body).includes(proofHash), false);
  return body;
}

const attempt = 'fixture-verified-checkout-attempt';
const placementFields = { attempt, pin: '676504', name: 'Test Customer', phone: '9876543210', email: 'customer@example.test',
  address1: 'Test address', address2: '', city: 'Malappuram' };
type PlaceOptions = {
  customerWhatsApp?: boolean;
  existing?: string;
  open?: boolean;
  rpcError?: { code: string; message: string };
  rpcThrows?: boolean;
  missingTicket?: boolean;
  barrier?: Promise<void>;
  onRpcStarted?: () => void;
};
function placeFixture(options: PlaceOptions = {}) {
  const calls = { rpc: [] as RpcCall[], scheduled: [] as Scheduled[], savedBags: [] as unknown[][],
    remembered: [] as string[], verified: [] as string[], recovered: [] as string[], capabilityReads: 0, openReads: 0, trace: [] as string[] };
  const proof = { v: 1 as const, operation: '50000000-0000-4000-8000-000000000005',
    lines: [{ pack: '60000000-0000-4000-8000-000000000006', quantity: 2 }], pin: '676504', total: 52000,
    issued: Math.floor(Date.now() / 1000), expires: Math.floor(Date.now() / 1000) + 604800 };
  const route = load<Route>('../src/app/api/upi/place/route.ts', {
    '@/lib/http': http,
    '@/lib/commerce': { saveEntries: async (entries: unknown[]) => { calls.trace.push('clear-bag'); calls.savedBags.push(entries); } },
    '@/lib/sales': { orderingOpen: async () => { calls.openReads++; return options.open !== false; } },
    '@/lib/supabase': { eventDb: () => ({ rpc: async (name: string, args: Record<string, unknown>) => {
      calls.rpc.push({ name, args }); calls.trace.push('rpc-start'); options.onRpcStarted?.();
      if (options.barrier) await options.barrier;
      if (options.rpcThrows) throw new Error(sensitive);
      if (options.rpcError) { calls.trace.push('rpc-rejected'); return { data: null, error: options.rpcError, status: 400 }; }
      calls.trace.push('rpc-committed');
      return { data: options.missingTicket ? {} : { ticket, order_id: orderId }, error: null, status: 200 };
    } }) },
    '@/lib/checkout-proof': { canStartCheckout, checkoutProofHash },
    '@/lib/checkout-server': {
      verifiedCheckoutAttempt: (token: string) => { calls.verified.push(token); return proof; },
      recoverCheckoutAttempt: async (token: string) => { calls.recovered.push(token); return options.existing || null; },
      rememberCheckoutAttempt: async (token: string) => { calls.trace.push('remember'); calls.remembered.push(token); },
    },
    '@/lib/payment-config': { paymentProvider: () => 'razorpay', razorpayMode: () => 'live' },
    '@/lib/payment-http': { paymentJson, paymentFailure },
    '@/lib/checkout-storage-error': { checkoutStorageError: () => new FormError('Order storage is unavailable. Please check the order status before trying again.', 503) },
    '@/lib/notifications/config': { validNotificationEmail, notificationCapabilities: () => {
      calls.capabilityReads++; return { customerWhatsApp: options.customerWhatsApp === true };
    } },
    '@/lib/notifications/server': { scheduleNotificationDispatch: (req: Request, order?: string | null) => {
      calls.trace.push('schedule'); calls.scheduled.push({ request: req, order });
    } },
  });
  return { ...route, calls, proof };
}

test('checkout atomically records WhatsApp consent only when the channel is enabled and checkbox is on', async () => {
  for (const enabled of [true, false]) for (const checkbox of ['on', 'true', '']) {
    const app = placeFixture({ customerWhatsApp: enabled });
    const req = request('/api/upi/place', { ...placementFields, whatsapp_updates: checkbox,
      whatsapp_opt_in: 'true', p_proof_hash: 'attacker-hash', p_expected_total: '1', state: 'attacker-state' });
    const response = await app.POST(req);
    assert.equal(response.status, 200);
    const body = await safeBody(response);
    assert.equal(body.next, '/pay/' + ticket);
    assert.equal(app.calls.rpc.length, 1);
    const rpc = app.calls.rpc[0];
    assert.equal(rpc.name, 'elam_checkout_place_with_notifications');
    assert.deepEqual(rpc.args, {
      p_lines: app.proof.lines,
      p_details: { name: placementFields.name, phone: placementFields.phone, email: placementFields.email,
        address1: placementFields.address1, address2: '', city: placementFields.city, state: 'Kerala',
        whatsapp_opt_in: enabled && checkbox === 'on' },
      p_pin: app.proof.pin, p_expected_total: app.proof.total, p_op: app.proof.operation,
      p_proof_hash: checkoutProofHash(attempt), p_provider: 'razorpay', p_mode: 'live',
    });
    assert.deepEqual(app.calls.remembered, [attempt]);
    assert.deepEqual(app.calls.savedBags, [[]]);
    assert.deepEqual(app.calls.scheduled, [{ request: req, order: orderId }]);
    assert.deepEqual(app.calls.trace, ['rpc-start', 'rpc-committed', 'remember', 'clear-bag', 'schedule']);
    assert.equal(JSON.stringify(body).includes(checkoutProofHash(attempt)), false);
  }
});

test('checkout recovery never rewrites consent or contacts and can recover while ordering is closed', async () => {
  for (const checkbox of ['on', '']) {
    const existing = '/track/' + ticket;
    const app = placeFixture({ existing, open: false, customerWhatsApp: true });
    const req = request('/api/upi/place', { ...placementFields, email: 'changed-but-invalid-email',
      name: 'Changed Name', whatsapp_updates: checkbox });
    const response = await app.POST(req);
    assert.equal(response.status, 200);
    assert.equal((await safeBody(response)).next, existing);
    assert.deepEqual(app.calls.verified, [attempt]);
    assert.deepEqual(app.calls.recovered, [attempt]);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.remembered, []);
    assert.deepEqual(app.calls.savedBags, []);
    assert.equal(app.calls.capabilityReads, 0);
    assert.equal(app.calls.openReads, 0);
    assert.deepEqual(app.calls.scheduled, [{ request: req, order: undefined }]);
  }
});

test('checkout refuses invalid email or foreign/missing origin before writing or scheduling', async () => {
  for (const email of ['missing-at-sign', 'a@example.test,b@example.test', 'a@example.test\r\nBcc:other@example.test']) {
    const app = placeFixture({ customerWhatsApp: true });
    const response = await app.POST(request('/api/upi/place', { ...placementFields, email }));
    assert.equal(response.status, 400);
    assert.match((await safeBody(response)).message, /valid email address/);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.scheduled, []);
  }
  for (const requestOrigin of [null, 'https://foreign.example.test']) {
    const app = placeFixture();
    const response = await app.POST(request('/api/upi/place', placementFields, requestOrigin));
    assert.equal(response.status, 403);
    await safeBody(response);
    assert.deepEqual(app.calls.verified, []);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.scheduled, []);
  }
});

test('checkout schedules only after the placement RPC commits, never for rejected or missing results', async () => {
  let release!: () => void;
  let entered!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  const app = placeFixture({ barrier, onRpcStarted: entered });
  const pending = app.POST(request('/api/upi/place', placementFields));
  await started;
  assert.deepEqual(app.calls.scheduled, []);
  assert.deepEqual(app.calls.savedBags, []);
  release();
  assert.equal((await pending).status, 200);
  assert.equal(app.calls.scheduled.length, 1);
  for (const options of [
    { rpcError: { code: 'P0001', message: 'A pack is unavailable. ' + sensitive } },
    { rpcError: { code: 'XX000', message: sensitive } }, { rpcThrows: true }, { missingTicket: true },
  ]) {
    const rejected = placeFixture(options);
    const response = await rejected.POST(request('/api/upi/place', placementFields));
    assert.ok(response.status >= 400);
    await safeBody(response);
    assert.deepEqual(rejected.calls.scheduled, []);
    assert.deepEqual(rejected.calls.remembered, []);
    assert.deepEqual(rejected.calls.savedBags, []);
  }
});

type PreferenceOptions = { optedIn?: boolean; missing?: boolean; queryError?: boolean; queryThrows?: boolean; rpcError?: boolean; rpcThrows?: boolean };
function preferenceFixture(options: PreferenceOptions = {}) {
  const calls = { tables: [] as string[], selections: [] as string[], filters: [] as [string, unknown][],
    rpc: [] as RpcCall[], revalidated: [] as string[] };
  const route = load<Route>('../src/app/api/order/notifications/route.ts', {
    'next/cache': { revalidatePath: (path: string) => calls.revalidated.push(path) },
    '@/lib/http': http, '@/lib/checkout-proof': { uuidPattern },
    '@/lib/supabase': { eventDb: () => ({
      from: (table: string) => {
        calls.tables.push(table);
        return { select: (selection: string) => {
          calls.selections.push(selection);
          return { eq: (field: string, value: unknown) => {
            calls.filters.push([field, value]);
            return { maybeSingle: async () => {
              if (options.queryThrows) throw new Error(sensitive);
              return { data: options.missing ? null : { checkout_proof_hash: proofHash, whatsapp_opt_in: options.optedIn !== false },
                error: options.queryError ? { message: sensitive } : null };
            } };
          } };
        } };
      },
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.rpc.push({ name, args });
        if (options.rpcThrows) throw new Error(sensitive);
        return { error: options.rpcError ? { message: sensitive } : null };
      },
    }) },
  });
  return { ...route, calls };
}

test('customer notification preferences require shop origin and permit only opt-out with a valid ticket', async () => {
  for (const requestOrigin of [null, 'https://foreign.example.test']) {
    const app = preferenceFixture();
    const response = await app.POST(request('/api/order/notifications', { ticket, action: 'stop-whatsapp' }, requestOrigin));
    assert.equal(response.status, 403);
    await safeBody(response);
    assert.deepEqual(app.calls.tables, []);
    assert.deepEqual(app.calls.rpc, []);
  }
  for (const fields of [{ ticket, action: 'start-whatsapp' }, { ticket, action: 'update-contact' },
    { ticket, action: '' }, { ticket: '../another-order', action: 'stop-whatsapp' }]) {
    const app = preferenceFixture();
    const response = await app.POST(request('/api/order/notifications', fields));
    assert.equal(response.status, 400);
    await safeBody(response);
    assert.deepEqual(app.calls.tables, []);
    assert.deepEqual(app.calls.rpc, []);
  }
});

test('customer opt-out fetches proof server-side, ignores forged fields, and cannot mutate other contact details', async () => {
  const app = preferenceFixture();
  const response = await app.POST(request('/api/order/notifications', {
    ticket, action: 'stop-whatsapp', p_proof_hash: 'forged', proof_hash: 'forged', p_whatsapp: 'true', whatsapp_opt_in: 'true',
    email: 'attacker@example.test', phone: '1111111111', name: 'attacker', address1: 'attacker-address',
  }));
  assert.equal(response.status, 200);
  const body = await safeBody(response);
  assert.equal(body.next, '/track/' + ticket);
  assert.match(body.message, /WhatsApp updates are off/);
  assert.deepEqual(app.calls.tables, ['elam_upi_orders']);
  assert.deepEqual(app.calls.selections, ['checkout_proof_hash,whatsapp_opt_in']);
  assert.deepEqual(app.calls.filters, [['ticket', ticket]]);
  assert.deepEqual(app.calls.rpc, [{ name: 'elam_notification_set_preferences',
    args: { p_ticket: ticket, p_proof_hash: proofHash, p_whatsapp: false } }]);
  assert.deepEqual(app.calls.revalidated, ['/track/' + ticket, '/pay/' + ticket]);
  assert.equal(JSON.stringify(body).includes('attacker'), false);
  assert.equal(Object.hasOwn(body, 'checkout_proof_hash'), false);
});

test('customer opt-out is a read-only no-op when updates are already off', async () => {
  const app = preferenceFixture({ optedIn: false });
  const response = await app.POST(request('/api/order/notifications', { ticket, action: 'stop-whatsapp' }));
  assert.equal(response.status, 200);
  assert.match((await safeBody(response)).message, /WhatsApp updates are off/);
  assert.deepEqual(app.calls.rpc, []);
  assert.deepEqual(app.calls.revalidated, ['/track/' + ticket, '/pay/' + ticket]);
});

test('customer preference failures return fixed errors without database data or proof hashes', async () => {
  for (const options of [{ queryError: true }, { queryThrows: true }, { rpcError: true }, { rpcThrows: true }, { missing: true }]) {
    const app = preferenceFixture(options);
    const response = await app.POST(request('/api/order/notifications', { ticket, action: 'stop-whatsapp' }));
    assert.equal(response.status, options.missing ? 404 : 503);
    const body = await safeBody(response);
    assert.equal(body.ok, false);
    assert.deepEqual(app.calls.revalidated, []);
    if (options.queryError || options.queryThrows || options.missing) assert.deepEqual(app.calls.rpc, []);
  }
});

type AdminOptions = { authenticated?: boolean; active?: boolean; noChannels?: boolean; rpcError?: boolean; rpcThrows?: boolean };
function adminFixture(options: AdminOptions = {}) {
  const calls = { sessions: 0, capabilities: 0, rpc: [] as RpcCall[], scheduled: [] as Scheduled[], revalidated: [] as string[], trace: [] as string[] };
  const route = load<Route>('../src/app/api/admin/notifications/route.ts', {
    'next/cache': { revalidatePath: (path: string) => { calls.trace.push('revalidate'); calls.revalidated.push(path); } },
    '@/lib/http': http, '@/lib/checkout-proof': { uuidPattern },
    '@/lib/supabase': {
      adminSession: async () => { calls.sessions++; return options.authenticated === false ? null : { user: { id: adminId } }; },
      eventDb: () => ({ rpc: async (name: string, args: Record<string, unknown>) => {
        calls.rpc.push({ name, args }); calls.trace.push('rpc-start');
        if (options.rpcThrows) throw new Error(sensitive);
        if (options.rpcError) { calls.trace.push('rpc-rejected'); return { error: { message: sensitive } }; }
        calls.trace.push('rpc-success'); return { error: null };
      } }),
    },
    '@/lib/notifications/config': { notificationCapabilities: () => {
      calls.capabilities++; return { active: options.active !== false,
        ownerChannels: options.noChannels ? [] : ['telegram'], customerChannels: [] };
    } },
    '@/lib/notifications/server': { scheduleNotificationDispatch: (req: Request, order?: string | null) => {
      calls.trace.push('schedule'); calls.scheduled.push({ request: req, order });
    } },
  });
  return { ...route, calls };
}

test('admin notification actions require shop origin and authenticated staff before capabilities or writes', async () => {
  for (const requestOrigin of [null, 'https://foreign.example.test']) {
    const app = adminFixture();
    const response = await app.POST(request('/api/admin/notifications', { action: 'dispatch' }, requestOrigin));
    assert.equal(response.status, 403);
    await safeBody(response);
    assert.equal(app.calls.sessions, 0);
    assert.equal(app.calls.capabilities, 0);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.scheduled, []);
  }
  const app = adminFixture({ authenticated: false });
  const response = await app.POST(request('/api/admin/notifications', { action: 'dispatch' }));
  assert.equal(response.status, 403);
  assert.match((await safeBody(response)).message, /Administrator sign-in/);
  assert.equal(app.calls.capabilities, 0);
  assert.deepEqual(app.calls.scheduled, []);
  assert.deepEqual(app.calls.rpc, []);
});

test('admin actions cannot retry or dispatch while notifications are inactive or have no configured channels', async () => {
  for (const options of [{ active: false }, { noChannels: true }]) for (const action of ['dispatch', 'retry']) {
    const app = adminFixture(options);
    const response = await app.POST(request('/api/admin/notifications', { action, id: deliveryId, confirm_duplicate_risk: 'on' }));
    assert.equal(response.status, 409);
    assert.match((await safeBody(response)).message, /Configure and enable/);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.scheduled, []);
    assert.deepEqual(app.calls.revalidated, []);
  }
});

test('admin retries require a valid delivery ID and explicit duplicate-risk checkbox', async () => {
  const cases: Record<string, string>[] = [
    { action: 'retry', id: deliveryId }, { action: 'retry', id: deliveryId, confirm_duplicate_risk: 'true' },
    { action: 'retry', id: '../another-id', confirm_duplicate_risk: 'on' },
    { action: 'retry', id: deliveryId, confirm_duplicate_risk: 'on', order: 'not-an-order' },
    { action: 'unknown', id: deliveryId, confirm_duplicate_risk: 'on' },
  ];
  for (const fields of cases) {
    const app = adminFixture();
    const response = await app.POST(request('/api/admin/notifications', fields));
    assert.equal(response.status, 400);
    await safeBody(response);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.scheduled, []);
  }
});

test('admin retry records the trusted session actor and schedules only after the RPC succeeds', async () => {
  const app = adminFixture();
  const req = request('/api/admin/notifications', { action: 'retry', id: deliveryId, order: orderId,
    confirm_duplicate_risk: 'on', actor: 'forged-actor', p_actor: 'forged-actor', channel: 'forged-channel' });
  const response = await app.POST(req);
  assert.equal(response.status, 200);
  const body = await safeBody(response);
  assert.equal(body.next, '/admin/notifications?order=' + orderId);
  assert.match(body.message, /queued for another attempt/);
  assert.deepEqual(app.calls.rpc, [{ name: 'elam_notification_retry',
    args: { p_id: deliveryId, p_actor: adminId, p_confirm_duplicate_risk: true } }]);
  assert.deepEqual(app.calls.scheduled, [{ request: req, order: orderId }]);
  assert.deepEqual(app.calls.trace, ['rpc-start', 'rpc-success', 'schedule', 'revalidate']);
  assert.deepEqual(app.calls.revalidated, ['/admin/notifications']);
});

test('admin dispatch schedules due work without altering deliveries and rejected retries schedule nothing', async () => {
  for (const order of ['', orderId]) {
    const app = adminFixture();
    const req = request('/api/admin/notifications', { action: 'dispatch', order });
    const response = await app.POST(req);
    assert.equal(response.status, 200);
    await safeBody(response);
    assert.deepEqual(app.calls.rpc, []);
    assert.deepEqual(app.calls.scheduled, [{ request: req, order: order || null }]);
  }
  for (const options of [{ rpcError: true }, { rpcThrows: true }]) {
    const app = adminFixture(options);
    const response = await app.POST(request('/api/admin/notifications', { action: 'retry', id: deliveryId, confirm_duplicate_risk: 'on' }));
    assert.equal(response.status, options.rpcError ? 409 : 503);
    await safeBody(response);
    assert.deepEqual(app.calls.scheduled, []);
    assert.deepEqual(app.calls.revalidated, []);
  }
});
