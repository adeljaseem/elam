import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { issueCheckoutProof, readCheckoutProof, checkoutProofHash, canStartCheckout, type CheckoutProof } from '../src/lib/checkout-proof';

const key='isolated-checkout-fixture-signing-secret-123456789';
const now=1_800_000_000_000;
const input={operation:'11111111-1111-4111-8111-111111111111',lines:[{pack:'abcdefab-cdef-4abc-8def-abcdefabcdef',quantity:2}],pin:'676504',total:16_500};
const token=issueCheckoutProof(input,key,now);
const proof={...input,v:1 as const,issued:now/1000,expires:now/1000+7*24*60*60};
function signed(document:unknown) {
  const body=Buffer.from(JSON.stringify(document)).toString('base64url');
  return body+'.'+createHmac('sha256',key).update('elam-checkout-v1.'+body).digest('base64url');
}

test('checkout proof binds the reviewed total, packs, postal PIN and attempt without exposing the signing key',()=>{
  assert.deepEqual(readCheckoutProof(token,key,now),proof);
  assert.equal(token.includes(key),false);
  const [body,signature]=token.split('.');
  const changed=Buffer.from(JSON.stringify({...proof,total:100})).toString('base64url');
  assert.equal(readCheckoutProof(changed+'.'+signature,key,now),null);
  assert.equal(readCheckoutProof(body+'.'+'A'.repeat(43),key,now),null);
  assert.equal(readCheckoutProof(token,key+'different',now),null);
  assert.match(checkoutProofHash(token),/^[a-f0-9]{64}$/);
  assert.notEqual(checkoutProofHash(token),checkoutProofHash(token+'changed'));
});

test('a quote starts orders for thirty minutes while its signed identity can recover an existing order for seven days',()=>{
  const value=readCheckoutProof(token,key,now)!;
  assert.equal(canStartCheckout(value,now+29*60*1000),true);
  assert.equal(canStartCheckout(value,now+30*60*1000),false);
  assert.equal(canStartCheckout(value,now+60*60*1000),false);
  assert.ok(readCheckoutProof(token,key,now+6*24*60*60*1000));
  assert.equal(readCheckoutProof(token,key,now+7*24*60*60*1000),null);
  assert.equal(readCheckoutProof(signed({...proof,expires:proof.expires+1}),key,now),null);
  assert.equal(readCheckoutProof(signed({...proof,issued:proof.issued+61,expires:proof.expires+61}),key,now),null);
});

test('invalid token encodings are rejected without throwing or accepting extra token segments',()=>{
  const [body]=token.split('.');
  for(const malformed of ['',token+'.',token+'..suffix',token+'.extra',body+'.'+'é'.repeat(43),body+'.'+'!'.repeat(43),'x'.repeat(5001)]) {
    assert.doesNotThrow(()=>readCheckoutProof(malformed,key,now));
    assert.equal(readCheckoutProof(malformed,key,now),null);
  }
  assert.throws(()=>issueCheckoutProof(input,'short',now),/signing/i);
});

test('even validly signed documents cannot bypass quote schema, monetary limits or unique pack constraints',()=>{
  const invalid:unknown[]=[
    {...proof,v:2},{...proof,operation:'invalid'},{...proof,operation:[input.operation]},
    {...proof,pin:'000000'},{...proof,pin:676504},{...proof,pin:['676504']},
    {...proof,total:99},{...proof,total:10_000_001},{...proof,total:1.5},
    {...proof,total:Number.MAX_SAFE_INTEGER+1},{...proof,total:'16500'},
    {...proof,issued:proof.issued+.5},{...proof,lines:[]},
    {...proof,lines:Array.from({length:21},(_,i)=>({pack:`11111111-1111-4111-8111-${String(i).padStart(12,'0')}`,quantity:1}))},
    {...proof,lines:[{pack:'not-a-pack',quantity:1}]},
    {...proof,lines:[{pack:[input.lines[0].pack],quantity:1}]},
    ...[0,11,1.5,'1'].map(quantity=>({...proof,lines:[{pack:input.lines[0].pack,quantity}]})),
    {...proof,lines:[input.lines[0],input.lines[0]]},
    {...proof,lines:[input.lines[0],{...input.lines[0],pack:input.lines[0].pack.toUpperCase()}]},
    null,{},[],
  ];
  for(const document of invalid)assert.equal(readCheckoutProof(signed(document),key,now),null,JSON.stringify(document));
  assert.ok(readCheckoutProof(signed({...proof,total:100}),key,now));
  assert.ok(readCheckoutProof(signed({...proof,total:10_000_000}),key,now));
});
