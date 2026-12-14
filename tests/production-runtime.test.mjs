import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createMaintenanceRunner, productionRuntimeConfig, startProductionServer } from '../scripts/production-runtime.mjs';

const secret = 'isolated-runtime-test-secret-123456789';
const success = { released: 2, processed: 1, failed: 0, ok: true };
async function localServer(t, handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return { port: server.address().port, server };
}
async function until(predicate) {
  const expires = Date.now() + 3_000;
  while (!predicate()) {
    if (Date.now() > expires) throw new Error('Runtime test did not reach the expected state.');
    await delay(5);
  }
}
function fakeChild() {
  const child = new EventEmitter();
  child.signals = [];
  child.kill = signal => { child.signals.push(signal); return true; };
  return child;
}

test('production config rejects invalid ports and enabled worker secrets before spawning', () => {
  assert.deepEqual(productionRuntimeConfig({}), { port: 3000, maintenance: false, secret: '' });
  for (const port of ['', '0', '65536', '12.5', '-1', '3107;echo', ' 3107']) {
    assert.throws(() => productionRuntimeConfig({ PORT: port }), /PORT must/);
  }
  assert.equal(productionRuntimeConfig({ PORT: '8080', ELAM_RUN_MAINTENANCE: 'true', ELAM_MAINTENANCE_SECRET: secret }).port, 8080);
  assert.throws(() => productionRuntimeConfig({ ELAM_RUN_MAINTENANCE: 'yes' }), /must be true or false/);
  for (const value of ['', 'short', 'x'.repeat(32) + '\n']) {
    let spawns = 0;
    assert.throws(() => startProductionServer({ project: '/app', cli: '/next',
      env: { ELAM_RUN_MAINTENANCE: 'true', ELAM_MAINTENANCE_SECRET: value },
      spawnProcess: () => { spawns++; return fakeChild(); },
    }), /ELAM_MAINTENANCE_SECRET must/);
    assert.equal(spawns, 0);
  }
});

test('production server listens on the injected port on all interfaces and propagates child failure', async () => {
  const child = fakeChild();
  const signals = new EventEmitter();
  let launched;
  let requests = 0;
  const runtime = startProductionServer({ project: '/isolated/app', cli: '/installed/next',
    env: { PORT: '43127', SITE_URL: 'https://elam.example' }, signalSource: signals,
    spawnProcess: (...args) => { launched = args; return child; },
    fetchImpl: () => { requests++; throw new Error('Disabled worker must not fetch.'); },
  });
  assert.deepEqual(launched[1], ['/installed/next', 'start', '--hostname', '0.0.0.0', '--port', '43127']);
  assert.equal(launched[2].cwd, '/isolated/app');
  assert.equal(launched[2].env.NODE_ENV, 'production');
  assert.equal(launched[2].env.SITE_URL, 'https://elam.example');
  child.emit('exit', 7, null);
  assert.equal(await runtime.closed, 7);
  assert.equal(requests, 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
  assert.equal(signals.listenerCount('SIGINT'), 0);
});

test('maintenance waits for this server, posts its secret only in a header, and logs only safe counts', async t => {
  let ready = false;
  const seen = [];
  const logs = [];
  const { port } = await localServer(t, (req, res) => {
    seen.push({ url: req.url, method: req.method, auth: req.headers.authorization });
    if (req.url === '/version') {
      res.writeHead(ready ? 200 : 503); res.end(ready ? 'ELAM Pantry 2.6.3\n' : 'Starting'); return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ...success, unused: secret }));
  });
  const runner = createMaintenanceRunner({ port, secret, log: value => logs.push(value) });
  t.after(() => runner.stop());
  assert.equal(await runner.tick(), 'waiting');
  assert.equal(seen.length, 1);
  ready = true;
  assert.equal(await runner.tick(), 'completed');
  assert.equal(seen.length, 3);
  assert.equal(seen[1].auth, undefined);
  assert.deepEqual(seen[2], { url: '/api/maintenance/payments', method: 'POST', auth: 'Bearer ' + secret });
  assert.match(logs.join('\n'), /released=2 processed=1 failed=0/);
  assert.ok(!logs.join('\n').includes(secret));
});

test('overlapping ticks cannot start a second request and stopping cancels the active client', async t => {
  let posts = 0;
  const { port } = await localServer(t, (req, res) => {
    if (req.url === '/version') { res.end('ELAM Pantry 2.6.3'); return; }
    posts++;
    // Intentionally keep the maintenance response pending until the client stops.
  });
  const runner = createMaintenanceRunner({ port, secret, log() {} });
  t.after(() => runner.stop());
  const pending = runner.tick();
  await until(() => posts === 1);
  assert.equal(await runner.tick(), 'skipped');
  assert.equal(posts, 1);
  runner.stop();
  await pending;
  assert.equal(await runner.tick(), 'skipped');
  assert.equal(posts, 1);
});

test('a maintenance redirect cannot forward the bearer secret or leak response details into logs', async t => {
  let externalHits = 0;
  const external = await localServer(t, (req, res) => { externalHits++; res.end('unexpected'); });
  const logs = [];
  const { port } = await localServer(t, (req, res) => {
    if (req.url === '/version') { res.end('ELAM Pantry 2.6.3'); return; }
    res.writeHead(307, { Location: `http://127.0.0.1:${external.port}/private` });
    res.end(secret);
  });
  const runner = createMaintenanceRunner({ port, secret, log: value => logs.push(value) });
  t.after(() => runner.stop());
  assert.equal(await runner.tick(), 'completed');
  assert.equal(externalHits, 0);
  assert.ok(!logs.join('\n').includes(secret));
  assert.match(logs.join('\n'), /could not complete/);
});

test('the request deadline includes a stalled response body and releases the runner for a later retry', async t => {
  let stall = true;
  let posts = 0;
  const logs = [];
  const { port } = await localServer(t, (req, res) => {
    if (req.url === '/version') { res.end('ELAM Pantry 2.6.3'); return; }
    posts++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.flushHeaders();
    if (!stall) res.end(JSON.stringify(success));
  });
  const runner = createMaintenanceRunner({ port, secret, requestTimeoutMs: 50, log: value => logs.push(value) });
  t.after(() => runner.stop());
  assert.equal(await runner.tick(), 'completed');
  assert.match(logs.join('\n'), /timed out/);
  stall = false;
  assert.equal(await runner.tick(), 'completed');
  assert.equal(posts, 2);
  assert.match(logs.at(-1), /released=2/);
});

test('supervisor retries readiness, stops scheduling on termination, and allows a graceful child drain', async t => {
  let ready = false;
  let posts = 0;
  let checks = 0;
  const { port } = await localServer(t, (req, res) => {
    if (req.url === '/version') { checks++; res.writeHead(ready ? 200 : 503); res.end('ELAM Pantry 2.6.3'); return; }
    posts++; res.end(JSON.stringify(success));
  });
  const child = fakeChild();
  const signals = new EventEmitter();
  const runtime = startProductionServer({ project: '/app', cli: '/next',
    env: { PORT: String(port), ELAM_RUN_MAINTENANCE: 'true', ELAM_MAINTENANCE_SECRET: secret },
    spawnProcess: () => child, signalSource: signals, log() {}, intervalMs: 10, readinessIntervalMs: 10,
  });
  t.after(() => { runtime.stop(); child.emit('exit', 0, null); });
  await until(() => checks > 0);
  assert.equal(posts, 0);
  ready = true;
  await until(() => posts > 0);
  signals.emit('SIGTERM');
  assert.deepEqual(child.signals, ['SIGTERM']);
  let resolved = false;
  runtime.closed.then(() => { resolved = true; });
  const before = posts;
  await delay(30);
  assert.equal(posts, before);
  assert.equal(resolved, false);
  child.emit('exit', 0, null);
  assert.equal(await runtime.closed, 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
});

test('a child that refuses shutdown is killed after its drain deadline and signal listeners are removed', async () => {
  const child = fakeChild();
  const signals = new EventEmitter();
  const runtime = startProductionServer({ project: '/app', cli: '/next', env: {},
    spawnProcess: () => child, signalSource: signals, shutdownGraceMs: 20,
  });
  signals.emit('SIGINT');
  signals.emit('SIGTERM');
  await until(() => child.signals.includes('SIGKILL'));
  assert.deepEqual(child.signals, ['SIGINT', 'SIGKILL']);
  child.emit('exit', null, 'SIGKILL');
  assert.equal(await runtime.closed, 1);
  assert.equal(signals.listenerCount('SIGINT'), 0);
});
