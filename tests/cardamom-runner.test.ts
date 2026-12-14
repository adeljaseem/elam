import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceRunner, clampRunnerPoint, isRunnerTap, runnerAllowedPath, runnerTarget } from '../src/lib/cardamom-runner';

test('runner stays off payment, checkout, administrator and private tracking routes', () => {
  for (const path of ['/checkout', '/pay/private-ticket', '/admin', '/admin/products', '/track/private-ticket', '/tracking/private-ticket', '/api/bag/add', '/auth/callback', '/version', null]) assert.equal(runnerAllowedPath(path), false, String(path));
  for (const path of ['/', '/shop', '/cart', '/pickles/mango', '/story', '/delivery']) assert.equal(runnerAllowedPath(path), true, path);
});

test('pointer offsets reverse at screen edges and remain within safe bounds', () => {
  const bounds = { left: 32, top: 88, right: 358, bottom: 780 };
  assert.deepEqual(runnerTarget({ x: 200, y: 400 }, bounds), { x: 164, y: 434 });
  assert.deepEqual(runnerTarget({ x: 8, y: 820 }, bounds), { x: 44, y: 780 });
  assert.deepEqual(clampRunnerPoint({ x: -100, y: 2000 }, bounds), { x: 32, y: 780 });
});

test('damped chase bounds speed and converges without an endless idle movement', () => {
  let point = { x: 20, y: 500, vx: 0, vy: 0 };
  const target = { x: 800, y: 150 };
  for (let frame = 0; frame < 360; frame++) {
    point = advanceRunner(point, target, 1 / 60, 480);
    assert.ok(Math.hypot(point.vx, point.vy) <= 480.0001);
  }
  assert.ok(Math.hypot(point.x - target.x, point.y - target.y) < 0.05);
  assert.ok(Math.hypot(point.vx, point.vy) < 0.05);
  assert.deepEqual(advanceRunner(point, target, 0), point);
});

test('only a short single-finger stationary tap can summon the mobile companion', () => {
  const tap = { elapsedMs: 140, maximumDistance: 3, scrollChanged: false, cancelled: false, primary: true, contactsRemaining: 0 };
  assert.equal(isRunnerTap(tap), true);
  for (const change of [{ elapsedMs: 700 }, { maximumDistance: 11 }, { scrollChanged: true }, { cancelled: true }, { primary: false }, { contactsRemaining: 1 }]) assert.equal(isRunnerTap({ ...tap, ...change }), false);
});
