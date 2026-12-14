import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { validSignature, validCheckoutSignature, gatewayReceipt, assertProviderOrder, assertProviderPayment, type RazorpayOrder, type RazorpayPayment } from '../src/lib/razorpay/protocol';

const secret='isolated-api-signature-fixture-secret';
const orderId='order_Fixture123456';
const paymentId='pay_Fixture123456';
const elamId='11111111-1111-4111-8111-111111111111';
const sign=(value:string|Uint8Array,key=secret)=>createHmac('sha256',key).update(value).digest('hex');

test('checkout callback verifies the server-stored order and payment identity with the API secret',()=>{
  const signature=sign(orderId+'|'+paymentId);
  assert.equal(validCheckoutSignature(orderId,paymentId,signature,secret),true);
  assert.equal(validCheckoutSignature('order_Different123',paymentId,signature,secret),false);
  assert.equal(validCheckoutSignature(orderId,'pay_Different123',signature,secret),false);
  assert.equal(validCheckoutSignature(orderId,paymentId,signature,secret+'other'),false);
  assert.equal(validCheckoutSignature('https://foreign.example',paymentId,signature,secret),false);
  assert.equal(validCheckoutSignature(orderId,'../payments',signature,secret),false);
  for(const invalid of ['', 'x'.repeat(64),'é'.repeat(64),'0'.repeat(63),'0'.repeat(65)]) {
    assert.doesNotThrow(()=>validCheckoutSignature(orderId,paymentId,invalid,secret));
    assert.equal(validCheckoutSignature(orderId,paymentId,invalid,secret),false);
  }
});

test('webhook signatures bind exact raw bytes and the separate webhook secret',()=>{
  const webhookSecret='isolated-webhook-secret-123456789012345';
  const raw=Buffer.from('{"event":"payment.captured", "note":"കേരളം"}\n');
  const signature=sign(raw,webhookSecret);
  assert.equal(validSignature(raw,signature,webhookSecret),true);
  assert.equal(validSignature(raw,signature.toUpperCase(),webhookSecret),true);
  assert.equal(validSignature(JSON.stringify(JSON.parse(raw.toString())),signature,webhookSecret),false,'parsing/re-encoding is not the signed body');
  assert.equal(validSignature(Buffer.concat([raw,Buffer.from(' ')]),signature,webhookSecret),false);
  assert.equal(validSignature(raw,signature,secret),false,'API secret and webhook secret have different roles');
  assert.equal(validSignature(raw,signature,''),false);
});

test('provider orders must match the ELAM receipt, private note, exact amount and INR currency',()=>{
  const expected={id:elamId,total_paise:8500};
  const order:RazorpayOrder={id:orderId,amount:8500,currency:'INR',receipt:gatewayReceipt(elamId),status:'created',notes:{elam_order_id:elamId}};
  assert.equal(gatewayReceipt(elamId),'elam_11111111111141118111111111111111');
  assert.ok(gatewayReceipt(elamId).length<=40);
  assert.doesNotThrow(()=>assertProviderOrder(order,expected));
  const invalid:Partial<RazorpayOrder>[]=[
    {id:'invalid'},{amount:8499},{currency:'USD'},{receipt:'other_receipt'},
    {notes:{}},{notes:{elam_order_id:'22222222-2222-4222-8222-222222222222'}},
  ];
  for(const changes of invalid)assert.throws(()=>assertProviderOrder({...order,...changes},expected),/does not match/);
  assert.throws(()=>assertProviderOrder(null as unknown as RazorpayOrder,expected),/does not match/);
});

test('payment identity and capture assertions reject wrong amounts/currencies/unbound orders and do not promote authorisation to capture',()=>{
  const expected={gateway_order_id:orderId,total_paise:8500};
  const payment:RazorpayPayment={id:paymentId,order_id:orderId,amount:8500,currency:'INR',status:'authorized',captured:false};
  assert.doesNotThrow(()=>assertProviderPayment(payment,expected));
  assert.equal(payment.status,'authorized');
  assert.equal(payment.captured,false);
  assert.throws(()=>assertProviderPayment({...payment,status:'captured'},expected),/not confirmed capture/);
  assert.throws(()=>assertProviderPayment({...payment,status:'refunded'},expected),/not confirmed capture/);
  assert.doesNotThrow(()=>assertProviderPayment({...payment,status:'captured',captured:true},expected));
  for(const changes of [{id:'invalid'},{order_id:'order_Other12345'},{amount:8499},{currency:'USD'},{status:'paid'}]) {
    assert.throws(()=>assertProviderPayment({...payment,...changes},expected),/does not match/);
  }
  assert.throws(()=>assertProviderPayment({...payment,order_id:null} as unknown as RazorpayPayment,{...expected,gateway_order_id:null}),/does not match/);
  assert.throws(()=>assertProviderPayment(null as unknown as RazorpayPayment,expected),/does not match/);
});
