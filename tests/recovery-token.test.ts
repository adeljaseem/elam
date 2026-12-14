import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryToken, readRecoveryToken } from '../src/lib/recovery-token';
import { boundedFetch } from '../src/lib/server-fetch';

test('password recovery proof expires and cannot be forged by changing its identity or signature', () => {
  const user = '11111111-1111-4111-8111-111111111111';
  const key = 'isolated-recovery-fixture-key-'.repeat(2);
  const now = 1_800_000_000_000;
  const proof = createRecoveryToken(user,key,now);
  assert.equal(readRecoveryToken(proof,key,now),user);
  assert.equal(readRecoveryToken(proof,key,now+601_000),null);
  assert.equal(readRecoveryToken(proof,key+'different',now),null);
  const [,signature] = proof.split('.');
  const otherBody = Buffer.from(JSON.stringify({user:'22222222-2222-4222-8222-222222222222',expires:Math.floor(now/1000)+600})).toString('base64url');
  assert.equal(readRecoveryToken(otherBody+'.'+signature,key,now),null);
  assert.equal(readRecoveryToken(undefined,key,now),null);
  assert.equal(readRecoveryToken(proof+'.extra',key,now),null);
  assert.equal(readRecoveryToken(proof,'short',now),null);
});

test('upstream timeout aborts once and does not retry an uncertain mutation', async () => {
  let attempts = 0;
  const pending: typeof fetch = async (_input,init) => {
    attempts++;
    return await new Promise<Response>((_resolve,reject) => {
      init?.signal?.addEventListener('abort',()=>reject(init.signal?.reason),{once:true});
    });
  };
  // Keep the event loop alive while testing Node's unref'ed AbortSignal timer.
  const alive = setTimeout(()=>{},1000);
  try {
    await assert.rejects(()=>boundedFetch(pending,15)('https://fixture.invalid',{method:'POST'}),/timeout/i);
    assert.equal(attempts,1);
  } finally {clearTimeout(alive);}
});
