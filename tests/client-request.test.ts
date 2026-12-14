import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as client from '../src/lib/client-request';

test('a stalled mutation is aborted after its deadline without an automatic retry', async (t) => {
  let signal: AbortSignal | undefined;
  const fetch = t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    signal = init.signal as AbortSignal;
    return new Promise<Response>(() => {});
  });
  await assert.rejects(client.requestJson('/api/test', { method: 'POST' }, 10),
    (error: unknown) => error instanceof client.ClientRequestError && error.kind === 'timeout');
  assert.equal(signal?.aborted, true);
  assert.equal(fetch.mock.callCount(), 1);
});

test('the deadline also covers a response body that never finishes', async (t) => {
  let signal: AbortSignal | undefined;
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    signal = init.signal as AbortSignal;
    return { json: () => new Promise(() => {}) } as Response;
  });
  await assert.rejects(client.requestJson('/api/test', {}, 10),
    (error: unknown) => error instanceof client.ClientRequestError && error.kind === 'timeout');
  assert.equal(signal?.aborted, true);
  assert.equal(fetch.mock.callCount(), 1);
});

test('a successful request clears its deadline and preserves the HTTP result', async (t) => {
  let signal: AbortSignal | undefined;
  const response = Response.json({ ok: false, message: 'Please check the PIN.' }, { status: 409 });
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    signal = init.signal as AbortSignal;
    assert.equal(init.credentials, 'same-origin');
    return response;
  });
  const result = await client.requestJson<{ ok: boolean; message: string }>('/api/test', {}, 10);
  assert.equal(result.response.status, 409);
  assert.equal(result.data.message, 'Please check the PIN.');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(signal?.aborted, false);
  assert.equal(fetch.mock.callCount(), 1);
});

test('network failures and unreadable responses settle without retrying the mutation', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('private internal address'); });
  await assert.rejects(client.requestJson('/api/test', { method: 'POST' }), (error: unknown) => {
    assert.ok(error instanceof client.ClientRequestError);
    assert.equal(error.kind, 'network');
    assert.doesNotMatch(error.message, /private internal/);
    return true;
  });
  fetch.mock.mockImplementation(async () => new Response('not JSON'));
  await assert.rejects(client.requestJson('/api/test', { method: 'POST' }),
    (error: unknown) => error instanceof client.ClientRequestError && error.kind === 'invalid-response');
  assert.equal(fetch.mock.callCount(), 2);
});

test('an operation reference is created on demand and reused for every attempt in the same mounted form', () => {
  let generated = 0;
  const generate = () => `operation-${++generated}`;
  const firstForm = { current: null as string | null };
  assert.equal(generated, 0);
  const initial = client.operationForAttempt(firstForm, generate);
  assert.equal(initial, 'operation-1');
  assert.equal(client.operationForAttempt(firstForm, generate), initial);
  assert.equal(client.operationForAttempt(firstForm, generate), initial);
  assert.equal(generated, 1);
  assert.equal(client.operationForAttempt({ current: null }, generate), 'operation-2');
});

