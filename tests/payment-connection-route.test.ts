import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { FormError } from '../src/lib/form-error';
import { GatewayError } from '../src/lib/razorpay/client';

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
const sensitive = 'private-provider-record-and-secret-must-not-appear';
const http = load<typeof import('../src/lib/http')>('../src/lib/http.ts', {
  'server-only': {}, 'next/server': { NextResponse: Response },
  './config': { siteOrigin: () => origin }, './form-error': { FormError },
});
type Options = {
  authenticated?: boolean;
  mode?: 'test' | 'live' | null;
  provider?: 'razorpay' | 'manual_upi';
  error?: unknown;
  configurationError?: unknown;
  issues?: string[];
};
function fixture(options: Options = {}) {
  const mode = options.mode === undefined ? 'test' : options.mode;
  const calls = { sessions: 0, configurations: 0, connections: 0, summaries: 0, guidance: 0, failureOperations: [] as string[] };
  function paymentJson(body: Record<string, unknown>, status = 200) {
    return Response.json({ ...body, ok: status < 400 }, { status, headers: { 'Cache-Control': 'private, no-store' } });
  }
  const route = load<{ POST(request: Request): Promise<Response> }>('../src/app/api/payments/razorpay/connection/route.ts', {
    '@/lib/http': http,
    '@/lib/supabase': { adminSession: async () => { calls.sessions++; return options.authenticated === false ? null : { user: { id: 'fixture' } }; } },
    '@/lib/payment-config': {
      paymentProvider: () => { calls.summaries++; return options.provider || 'razorpay'; },
      razorpayMode: () => { calls.summaries++; return mode; },
      razorpayConfigurationIssues: () => { calls.guidance++; return options.issues || []; },
    },
    '@/lib/razorpay/server': {
      razorpayConfiguration: () => {
        calls.configurations++;
        if (options.configurationError) throw options.configurationError;
        return { mode, keyId: sensitive, keySecret: sensitive, webhookSecret: sensitive, api: {
          // This boundary exposes no order/payment mutation methods. Returned
          // provider records must not be forwarded by the diagnostic handler.
          checkConnection: async () => { calls.connections++; if (options.error) throw options.error; return { items: [{ customer: sensitive }] }; },
        } };
      },
    },
    '@/lib/razorpay/client': { GatewayError },
    '@/lib/razorpay/diagnostics': { describeGatewayError: () => ({ code: 'FIXTURE-AUTH', message: 'Connection unavailable.', adminHelp: 'Restore the matching API key pair and deploy again.' }) },
    '@/lib/payment-http': {
      paymentJson,
      paymentFailure: (error: unknown, operation: string) => {
        calls.failureOperations.push(operation);
        return paymentJson({ message: error instanceof FormError ? error.message : 'Connection unavailable.',
          ...(error instanceof GatewayError ? { code: 'FIXTURE-AUTH' } : {}) }, error instanceof FormError ? error.status : 503);
      },
    },
  });
  return { ...route, calls };
}
function request(requestOrigin: string | null = origin) {
  return new Request(origin + '/api/payments/razorpay/connection', {
    method: 'POST', headers: requestOrigin ? { Origin: requestOrigin } : {},
  });
}

test('connection diagnostics require the shop origin and an administrator before reading configuration', async () => {
  for (const requestOrigin of ['https://foreign.example.test', null]) {
    const app = fixture();
    const response = await app.POST(request(requestOrigin));
    assert.equal(response.status, 403);
    const body = await response.json();
    for (const field of ['mode', 'selectedProvider', 'adminHelp']) assert.equal(Object.hasOwn(body, field), false);
    assert.equal(app.calls.sessions, 0);
    assert.equal(app.calls.configurations, 0);
    assert.equal(app.calls.connections, 0);
    assert.equal(app.calls.summaries, 0);
  }
  const app = fixture({ authenticated: false });
  const response = await app.POST(request());
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.match(body.message, /Administrator sign-in/);
  for (const field of ['mode', 'selectedProvider', 'adminHelp']) assert.equal(Object.hasOwn(body, field), false);
  assert.equal(app.calls.configurations, 0);
  assert.equal(app.calls.connections, 0);
  assert.equal(app.calls.summaries, 0);
});

test('successful connection checks report the deployment mode and provider without returning credentials or records', async () => {
  for (const mode of ['test', 'live'] as const) for (const provider of ['razorpay', 'manual_upi'] as const) {
    const app = fixture({ mode, provider });
    const response = await app.POST(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.mode, mode);
    assert.equal(body.selectedProvider, provider);
    assert.match(body.adminHelp, /does not verify website approval, webhook delivery or payment capture/);
    if (mode === 'test') assert.match(body.adminHelp, /matching Live API key pair/);
    assert.equal(JSON.stringify(body).includes(sensitive), false);
    for (const field of ['keyId', 'keySecret', 'webhookSecret', 'items', 'api']) assert.equal(Object.hasOwn(body, field), false);
    assert.equal(app.calls.connections, 1);
  }
});

test('authenticated failures retain active mode and safe admin guidance without exposing provider errors', async () => {
  const error = new GatewayError(false, 401);
  error.message = sensitive;
  const app = fixture({ mode: 'live', error });
  const response = await app.POST(request());
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.mode, 'live');
  assert.equal(body.code, 'FIXTURE-AUTH');
  assert.match(body.adminHelp, /matching API key pair/);
  assert.equal(JSON.stringify(body).includes(sensitive), false);
  assert.deepEqual(app.calls.failureOperations, ['connection']);
  assert.equal(app.calls.connections, 1);
});

test('incomplete configuration is described with setting names and never attempts a provider request', async () => {
  const app = fixture({ mode: 'live', provider: 'manual_upi',
    configurationError: new FormError('Payment configuration is incomplete.', 503),
    issues: ['RAZORPAY_KEY_SECRET is missing'] });
  const response = await app.POST(request());
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.mode, 'live');
  assert.equal(body.selectedProvider, 'manual_upi');
  assert.match(body.adminHelp, /RAZORPAY_KEY_SECRET is missing/);
  assert.equal(app.calls.connections, 0);
});

test('unexpected authenticated exceptions produce fixed instructions instead of echoing raw errors', async () => {
  const app = fixture({ error: new Error(sensitive) });
  const response = await app.POST(request());
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.match(body.adminHelp, /Netlify function logs/);
  assert.equal(JSON.stringify(body).includes(sensitive), false);
  assert.equal(app.calls.connections, 1);
});
