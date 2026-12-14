/** Isolated native bundling check: no account, actual keys or external calls.
 * Run: node tests/integration/netlify-functions.mjs */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const directory = await mkdtemp(join(tmpdir(), 'elam-native-functions-'));
try {
  const functions = ['elam-payment-dispatch', 'elam-payment-worker'];
  for (const name of functions) {
    const result = await build({ entryPoints: [`netlify/functions/${name}.ts`], bundle: true,
      platform: 'node', target: 'node24', format: 'cjs', metafile: true,
      outfile: join(directory, name + '.cjs'), logLevel: 'silent' });
    assert.ok(!Object.keys(result.metafile.inputs).some(path => /(?:^|\/)(?:next|server-only)\//.test(path)),
      'Native functions must not import the Next.js runtime or its server-only sentinel');
  }
  const runner = String.raw`
    const assert = require('node:assert/strict');
    Object.assign(process.env, {
      SITE_URL: 'https://native-fixture.netlify.app', ELAM_MAINTENANCE_DRIVER: 'netlify', ELAM_RUN_MAINTENANCE: 'false',
      ELAM_MAINTENANCE_SECRET: 'synthetic-only-maintenance-secret-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
      SUPABASE_URL: 'https://native-fixture.supabase.co', SUPABASE_SECRET_KEY: 'synthetic-only-service-key',
      RAZORPAY_KEY_ID: 'rzp_test_Fixture12345', RAZORPAY_KEY_SECRET: 'synthetic-only-provider-key', RAZORPAY_WEBHOOK_SECRET: 'w'.repeat(64),
    });
    let calls = 0;
    global.fetch = async input => {
      calls++;
      const url = new URL(String(input));
      assert.equal(url.hostname, 'native-fixture.supabase.co');
      if (url.pathname.endsWith('/elam_upi_release_expired')) return Response.json(0);
      if (url.pathname.endsWith('/elam_razorpay_inbox')) return Response.json([]);
      if (url.pathname.endsWith('/elam_gateway_inbox_claim')) return Response.json(null);
      throw Error('Unexpected fixture request');
    };
    const dispatch = require('./elam-payment-dispatch.cjs');
    const worker = require('./elam-payment-worker.cjs');
    assert.equal(dispatch.config.schedule, '*/5 * * * *');
    assert.equal(worker.config.background, true);
    const context = { deploy: { context: 'production', published: true }, site: { url: process.env.SITE_URL } };
    (async () => {
      assert.equal((await dispatch.default(new Request(process.env.SITE_URL), context)).status, 204);
      assert.equal(calls, 2);
      assert.equal((await worker.default(new Request(process.env.SITE_URL, { method: 'POST' }), context)).status, 401);
      assert.equal(calls, 2);
      const request = new Request(process.env.SITE_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.ELAM_MAINTENANCE_SECRET } });
      assert.equal((await worker.default(request, context)).status, 204);
      assert.equal(calls, 3);
      console.log('PASS: both bundled native handlers ran in plain Node, with guarded mocked DB calls and no Next runtime.');
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  await writeFile(join(directory, 'invoke.cjs'), runner);
  const result = spawnSync(process.execPath, [join(directory, 'invoke.cjs')], { encoding: 'utf8', timeout: 30_000 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, 'Native bundled handler invocation failed');
} finally { await rm(directory, { recursive: true, force: true }); }
