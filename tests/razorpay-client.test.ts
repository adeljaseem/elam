import test from 'node:test';
import assert from 'node:assert/strict';
import { RazorpayClient, GatewayError } from '../src/lib/razorpay/client';

const keyId='rzp_test_Fixture12345';
const secret='isolated-client-secret-do-not-log';
const sampleOrder={id:'order_Fixture12345',amount:8500,currency:'INR',receipt:'elam_fixture',status:'created',notes:{elam_order_id:'fixture'}};
const orderInput={amount:8500,currency:'INR' as const,receipt:'elam_fixture',notes:{elam_order_id:'fixture'}};
type Call={url:string;init:RequestInit};
function fixture(responses:(Response|Error|((call:Call)=>Response|Promise<Response>))[]) {
  const calls:Call[]=[];
  const transport:typeof fetch=async(input,init={})=>{
    const call={url:String(input),init};calls.push(call);
    const next=responses.shift();
    assert.ok(next,'Unexpected transport request');
    if(next instanceof Error)throw next;
    return typeof next==='function'?await next(call):next;
  };
  return {api:new RazorpayClient(keyId,secret,transport),calls};
}

test('provider calls use HTTPS Basic auth, no-store, explicit server totals and no partial payments',async()=>{
  const {api,calls}=fixture([Response.json(sampleOrder),Response.json(sampleOrder),Response.json({id:'pay_fixture'})]);
  assert.deepEqual(await api.createOrder(orderInput),sampleOrder);
  await api.getOrder('order_Fixture12345');
  await api.getPayment('pay_Fixture12345');
  assert.equal(calls[0].url,'https://api.razorpay.com/v1/orders');
  assert.equal(calls[0].init.method,'POST');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)),{...orderInput,partial_payment:false});
  for(const call of calls) {
    assert.equal(call.init.cache,'no-store');
    assert.equal(new Headers(call.init.headers).get('authorization'),'Basic '+Buffer.from(keyId+':'+secret).toString('base64'));
    assert.ok(call.init.signal instanceof AbortSignal);
    assert.equal(call.url.includes(secret),false);
  }
  assert.equal(calls[1].init.method,'GET');
  assert.equal(calls[1].init.body,undefined);
  assert.equal(calls[2].url,'https://api.razorpay.com/v1/payments/pay_Fixture12345');
});

test('receipt recovery uses an encoded filter and excludes unrelated orders',async()=>{
  const receipt='elam_example + & /';
  const matching={...sampleOrder,receipt};
  const {api,calls}=fixture([Response.json({items:[{...sampleOrder,receipt:'another'},matching]})]);
  assert.deepEqual(await api.findOrders(receipt),[matching]);
  const url=new URL(calls[0].url);
  assert.equal(url.searchParams.get('receipt'),receipt);
  assert.equal(url.searchParams.get('count'),'100');
  assert.equal(calls.length,1);
});

test('refund reconciliation fetches subsequent pages and never returns an incomplete capped history as complete',async()=>{
  const make=(start:number,n:number)=>Array.from({length:n},(_,i)=>({id:'rfnd_Fixture'+(start+i),payment_id:'pay_Fixture12345',amount:100,status:'processed'}));
  const {api,calls}=fixture([Response.json({items:make(0,100)}),Response.json({items:make(100,2)})]);
  const refunds=await api.getRefunds('pay_Fixture12345');
  assert.equal(refunds.length,102);
  assert.equal(new URL(calls[0].url).searchParams.get('skip'),'0');
  assert.equal(new URL(calls[1].url).searchParams.get('skip'),'100');
  assert.equal(new URL(calls[1].url).searchParams.get('count'),'100');
  assert.equal(calls.length,2);
  const capped=fixture(Array.from({length:10},(_,i)=>Response.json({items:make(i*100,100)})));
  await assert.rejects(()=>capped.api.getRefunds('pay_Fixture12345'),GatewayError);
  assert.equal(capped.calls.length,10);
});

test('transport/HTTP/JSON failures are sanitized and mutations are never automatically retried',async()=>{
  for(const response of [new Error('Private transport error '+secret),new Response('Provider says '+secret,{status:500}),new Response('Timeout '+secret,{status:408}),new Response('Conflict '+secret,{status:409}),new Response('not-json '+secret,{status:200})]) {
    const {api,calls}=fixture([response]);
    await assert.rejects(()=>api.createOrder(orderInput),(error:unknown)=>{
      assert.ok(error instanceof GatewayError);
      assert.equal(error.retrySafe,false);
      assert.ok(!String(error).includes(secret));
      assert.ok(!error.stack?.includes(secret));
      return true;
    });
    assert.equal(calls.length,1);
  }
  const declined=fixture([new Response('private '+secret,{status:400})]);
  await assert.rejects(()=>declined.api.createOrder(orderInput),(error:unknown)=>{
    assert.ok(error instanceof GatewayError);assert.equal(error.status,400);assert.equal(error.retrySafe,true);return true;
  });
  assert.equal(declined.calls.length,1);
  const unavailable=fixture([new Response('private '+secret,{status:503})]);
  await assert.rejects(()=>unavailable.api.getOrder('order_Fixture12345'),GatewayError);
  assert.equal(unavailable.calls.length,1);
});

test('malformed collection responses fail closed instead of looking like no payments/refunds',async()=>{
  for(const payload of [null, false, 7, 'invalid', [], {}, {items:null}, {items:'invalid'}, {items:[null]}, {items:[false]}, {items:[7]}, {items:['invalid']}, {items:[[]]}, {items:[sampleOrder,null]}]) {
    const order=fixture([Response.json(payload)]);
    await assert.rejects(()=>order.api.findOrders('elam_fixture'),GatewayError);
    const payments=fixture([Response.json(payload)]);
    await assert.rejects(()=>payments.api.getOrderPayments('order_Fixture12345'),GatewayError);
    const refunds=fixture([Response.json(payload)]);
    await assert.rejects(()=>refunds.api.getRefunds('pay_Fixture12345'),GatewayError);
  }
});

test('a hung provider call is aborted by its deadline and no second order POST is issued',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let calls=0;
  let signal:AbortSignal|undefined;
  const transport:typeof fetch=async(_input,init)=>{
    calls++;signal=init?.signal??undefined;return await new Promise<Response>(()=>{});
  };
  const api=new RazorpayClient(keyId,secret,transport);
  const rejected=assert.rejects(()=>api.createOrder(orderInput),GatewayError);
  t.mock.timers.tick(12_001);
  await rejected;
  assert.equal(calls,1);
  assert.equal(signal?.aborted,true);
});
