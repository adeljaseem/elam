import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as businessModel from '../src/lib/business-model';
import * as support from '../src/lib/support';
import { checkOrdering } from '../src/lib/ordering-checks';
import * as formError from '../src/lib/form-error';

// Run the actual server handler without a Next server or live Supabase account.
// The HTTP validation and business parsing modules are real; only external
// session/database/cache boundaries are supplied by each fixture.
function loadServerModule<T>(path: string, dependencies: Record<string, unknown>): T {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const require = (name: string) => {
    assert.ok(Object.hasOwn(dependencies, name), `Unstubbed dependency: ${name}`);
    return dependencies[name];
  };
  new Function('require', 'module', 'exports', compiled)(require, module, module.exports);
  return module.exports as T;
}

const origin = 'https://elam.example.test';
const operation = '77777777-7777-4777-8777-777777777777';
const blankOpenShop = { ...businessModel.emptyBusiness, footerCredit: '', open: true };
const privateEnv = {
  ENABLE_CHECKOUT: 'true',
  ELAM_PAYMENT_PROVIDER: 'manual_upi',
  ELAM_BAG_SECRET: 'local-route-fixture-signing-secret-123456',
  ELAM_MERCHANT_UPI_ID: 'routefixture@example',
  ELAM_UPI_PAYEE_NAME: 'Route fixture',
  SUPABASE_URL: 'https://supabase.example.test',
  SUPABASE_PUBLISHABLE_KEY: 'route-fixture-public',
  SUPABASE_SECRET_KEY: 'route-fixture-private',
};
const http = loadServerModule<typeof import('../src/lib/http')>('../src/lib/http.ts', {
  'server-only': {},
  'next/server': { NextResponse: Response },
  './config': { siteOrigin: () => origin },
  './form-error': formError,
});

type FixtureOptions = {
  authenticated?: boolean;
  rpcError?: unknown;
  saved?: { details: unknown } | null;
  readError?: unknown;
  delivery?: 'open' | 'closed' | 'unavailable';
};
type Handler = {
  POST: (request: Request, context: { params: Promise<{ task: string }> }) => Promise<Response>;
};

function fixture(options: FixtureOptions = {}) {
  const calls: {
    saves: { name: string; args: { op: string; document: businessModel.Business } }[];
    reads: number;
    statusInputs: businessModel.Business[];
    revalidations: unknown[][];
  } = { saves: [], reads: 0, statusInputs: [], revalidations: [] };
  const db = {
    rpc: async (name: string, args: { op: string; document: businessModel.Business }) => {
      calls.saves.push({ name, args });
      return { error: options.rpcError ?? null };
    },
    from: (table: string) => {
      assert.equal(table, 'elam_business');
      return {
        select: (columns: string) => {
          assert.equal(columns, 'details');
          return {
            eq: (column: string, value: boolean) => {
              assert.equal(column, 'singleton');
              assert.equal(value, true);
              return {
                maybeSingle: async () => {
                  calls.reads += 1;
                  return {
                    data: options.saved !== undefined ? options.saved : { details: calls.saves.at(-1)!.args.document },
                    error: options.readError ?? null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const handler = loadServerModule<Handler>('../src/app/api/manage/[task]/route.ts', {
    'next/cache': { revalidatePath: (...args: unknown[]) => { calls.revalidations.push(args); } },
    '@/lib/supabase': { adminSession: async () => options.authenticated === false ? null : { db } },
    '@/lib/business-model': businessModel,
    '@/lib/support': support,
    '@/lib/http': http,
    '@/lib/sales': {
      orderingStatusFor: async (info: businessModel.Business) => {
        calls.statusInputs.push(info);
        return checkOrdering(info, privateEnv, { siteOrigin: true, delivery: options.delivery ?? 'open', businessAvailable: true });
      },
    },
  });
  return { ...handler, calls };
}

function request(fields: Record<string, string> = {}, requestOrigin = origin) {
  return new Request(origin + '/api/manage/business', {
    method: 'POST',
    headers: { Origin: requestOrigin, Accept: 'application/json' },
    body: new URLSearchParams({ operation, open: 'on', ...fields }),
  });
}
const context = { params: Promise.resolve({ task: 'business' }) };

test('business save accepts blank public details and confirms ordering from the persisted open setting', async () => {
  const app = fixture();
  const response = await app.POST(request(), context);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.match(body.message, /ordering is open/i);
  assert.deepEqual(app.calls.saves, [{ name: 'elam_save_business', args: { op: operation, document: blankOpenShop } }]);
  assert.equal(app.calls.reads, 1);
  assert.deepEqual(app.calls.statusInputs, [blankOpenShop]);
  assert.deepEqual(app.calls.revalidations, [['/', 'layout']]);
});

test('business save reports the persisted pause after an idempotent replay instead of the submitted open value', async () => {
  const paused = { ...blankOpenShop, open: false };
  const app = fixture({ saved: { details: paused } });
  const response = await app.POST(request(), context);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(app.calls.saves[0].args.document.open, true);
  assert.deepEqual(app.calls.statusInputs, [paused]);
  assert.match(body.message, /ordering is paused/i);
  assert.doesNotMatch(body.message, /ordering is open/i);
});

test('business save fails closed when persisted settings are missing or cannot be read back', async () => {
  for (const options of [{ saved: null }, { readError: { message: 'PRIVATE_DATABASE_FAILURE' } }]) {
    const app = fixture(options);
    const response = await app.POST(request(), context);
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.match(body.message, /could not verify/i);
    assert.doesNotMatch(body.message, /ordering is open|PRIVATE_DATABASE_FAILURE/i);
    assert.equal(app.calls.saves.length, 1);
    assert.equal(app.calls.reads, 1);
    assert.deepEqual(app.calls.statusInputs, []);
    assert.deepEqual(app.calls.revalidations, []);
  }
});

test('a failed business RPC cannot produce a successful save or ordering response', async () => {
  const app = fixture({ rpcError: { message: 'PRIVATE_RPC_FAILURE' } });
  const response = await app.POST(request(), context);
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.doesNotMatch(body.message, /ordering is open|PRIVATE_RPC_FAILURE/i);
  assert.equal(app.calls.reads, 0);
  assert.deepEqual(app.calls.statusInputs, []);
  assert.deepEqual(app.calls.revalidations, []);
});

test('a blank profile can be saved while a real delivery prerequisite keeps ordering closed', async () => {
  const app = fixture({ delivery: 'closed' });
  const response = await app.POST(request(), context);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.match(body.message, /ordering is still closed/i);
  assert.match(body.message, /Kerala delivery open/);
  assert.doesNotMatch(body.message, /food licence|registered business name|privacy notice/i);
});

test('business save retains origin, administrator, operation and submitted-value validation', async () => {
  const cases = [
    { options: {}, request: () => request({}, 'https://unrelated.example.test'), status: 403 },
    { options: { authenticated: false }, request: () => request(), status: 403 },
    { options: {}, request: () => request({ operation: 'invalid' }), status: 400 },
    { options: {}, request: () => request({ instagram: 'not-an-instagram-url' }), status: 400 },
    { options: {}, request: () => request({ address: 'x'.repeat(4001) }), status: 400 },
    { options: {}, request: () => request({ supportWhatsApp: 'https://wa.me/916238933779' }), status: 400 },
    { options: {}, request: () => request({ supportPhone: '6238933779;ext=1' }), status: 400 },
    { options: {}, request: () => request({ supportEmail: 'hello@example.test?bcc=other@example.test' }), status: 400 },
    { options: {}, request: () => request({ supportHours: 'x'.repeat(241) }), status: 400 },
  ];
  for (const entry of cases) {
    const app = fixture(entry.options);
    const response = await app.POST(entry.request(), context);
    assert.equal(response.status, entry.status);
    assert.equal((await response.json()).ok, false);
    assert.deepEqual(app.calls.saves, []);
    assert.equal(app.calls.reads, 0);
    assert.deepEqual(app.calls.revalidations, []);
  }
});

test('business save normalizes public support numbers and keeps optional contact settings', async () => {
  const app = fixture();
  const response = await app.POST(request({
    supportPhone: '62389 33779',
    supportWhatsApp: '+91 (62389) 33779',
    supportEmail: 'help@example.test',
    supportHours: 'Mon–Sat, 10 am–6 pm IST',
  }), context);
  assert.equal(response.status, 200);
  const details = app.calls.saves[0].args.document;
  assert.equal(details.supportPhone, '+916238933779');
  assert.equal(details.supportWhatsApp, '916238933779');
  assert.equal(details.supportEmail, 'help@example.test');
  assert.equal(details.supportHours, 'Mon–Sat, 10 am–6 pm IST');
});
