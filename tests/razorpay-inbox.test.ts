import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

type Job={event_key:string;payload_hash:string;payment_id:string;event_type:string;mode:string;
  state:string;attempts:number;next_attempt:string;lease_id:string|null;lease_until:string|null;
  received_at:string;last_error:string|null;processed_at:string|null};

test('durable Razorpay inbox deduplicates receipts, leases workers and retries without exposing private data',async t=>{
  const db=await PGlite.create();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    await db.exec(await readFile(new URL('../supabase/migrations/012_razorpay_inbox.sql',import.meta.url),'utf8'));
    const enqueue=(key:string,hash='a'.repeat(64),payment='pay_Fixture12345',event='payment.captured',mode='test')=>
      db.query('select public.elam_gateway_enqueue($1,$2,$3,$4,$5)',[key,hash,payment,event,mode]);
    const claim=async(key:string|null,lease=randomUUID())=>(await db.query<{job:Job|null}>(
      'select public.elam_gateway_inbox_claim($1,$2) as job',[key,lease])).rows[0].job;
    const finish=(key:string,lease:string,success:boolean,error:string|null=null)=>
      db.query('select public.elam_gateway_inbox_finish($1,$2,$3,$4)',[key,lease,success,error]);
    const get=async(key:string)=>(await db.query<Job>('select * from public.elam_razorpay_inbox where event_key=$1',[key])).rows[0];

    await t.test('same event and payload retain the original state while conflicting identities fail',async()=>{
      const key='webhook:test:dedupe';
      await enqueue(key);
      const before=await get(key);
      await enqueue(key);
      assert.deepEqual(await get(key),before);
      await assert.rejects(()=>enqueue(key,'b'.repeat(64)),/different details/);
      await assert.rejects(()=>enqueue(key,'a'.repeat(64),'pay_Other12345'),/different details/);
      await assert.rejects(()=>enqueue(key,'a'.repeat(64),'pay_Fixture12345','order.paid'),/different details/);
      await assert.rejects(()=>enqueue(key,'a'.repeat(64),'pay_Fixture12345','payment.captured','live'),/different details/);
      const lease=randomUUID();
      const active=await claim(key,lease);
      assert.equal(active?.state,'processing');
      await enqueue(key);
      assert.equal((await get(key)).lease_id,lease,'duplicate deliveries cannot steal a live lease');
      await finish(key,lease,true);
      const done=await get(key);
      await enqueue(key);
      assert.deepEqual(await get(key),done,'re-delivery cannot reopen a completed event');
      assert.equal(await claim(key),null);
    });

    await t.test('simultaneous claim calls grant one active lease for an event',async()=>{
      const key='webhook:test:oneworker';
      await enqueue(key);
      const leases=[randomUUID(),randomUUID(),randomUUID()];
      const started=Date.now();
      // PGlite serialises its connection. The SQL row lock/SKIP LOCKED supplies
      // cross-connection exclusion in PostgreSQL; these overlapping callers
      // exercise the same claim-state invariant without a network database.
      const results=await Promise.all(leases.map(lease=>claim(key,lease)));
      const ended=Date.now();
      assert.equal(results.filter(Boolean).length,1);
      const job=results.find(Boolean)!;
      assert.equal(job.attempts,1);
      assert.equal((await get(key)).lease_id,job.lease_id);
      const expiry=new Date(job.lease_until!).getTime();
      assert.ok(expiry>=started+90_000-2 && expiry<=ended+90_000+2);
      await finish(key,job.lease_id!,true);
    });

    await t.test('expired leases can be reclaimed and a stale worker cannot finish the newer lease',async()=>{
      const key='webhook:test:recovery';
      await enqueue(key);
      const first=randomUUID();
      await claim(key,first);
      assert.equal(await claim(key,randomUUID()),null);
      await db.query("update public.elam_razorpay_inbox set lease_until=clock_timestamp()-interval '1 second' where event_key=$1",[key]);
      const second=randomUUID();
      const recovered=await claim(key,second);
      assert.equal(recovered?.lease_id,second);
      assert.equal(recovered?.attempts,2);
      await finish(key,first,true);
      await finish(key,first,false,'provider_unavailable');
      assert.equal((await get(key)).state,'processing');
      assert.equal((await get(key)).lease_id,second);
      await finish(key,second,true);
      const done=await get(key);
      assert.equal(done.state,'done');
      assert.ok(done.processed_at);
      assert.equal(done.lease_id,null);
      await finish(key,second,false,'provider_unavailable');
      assert.deepEqual(await get(key),done);
    });

    await t.test('failures preserve the event with bounded exponential delay and generic errors',async()=>{
      const key='webhook:test:backoff';
      await enqueue(key);
      const expectedMinutes=[1,2,4,8,16,32,60,60];
      for(const [index,minutes] of expectedMinutes.entries()) {
        const lease=randomUUID();
        const job=await claim(key,lease);
        assert.equal(job?.attempts,index+1);
        const started=Date.now();
        await finish(key,lease,false,index===0?'private customer@example.invalid secret-key-value':'provider_unavailable');
        const ended=Date.now();
        const pending=await get(key);
        assert.equal(pending.state,'pending');
        assert.equal(pending.lease_id,null);
        assert.equal(pending.last_error,index===0?'payment_verification_unavailable':'provider_unavailable');
        assert.ok(!JSON.stringify(pending).includes('secret-key-value'));
        const nextAttempt=new Date(pending.next_attempt).getTime();
        assert.ok(nextAttempt>=started+minutes*60_000-2 && nextAttempt<=ended+minutes*60_000+2,`retry should be scheduled after ${minutes} minutes`);
        assert.equal(await claim(key),null,'a named claim cannot bypass retry time');
        await enqueue(key);
        assert.deepEqual(await get(key),pending,'redelivery must not bypass backoff');
        await db.query("update public.elam_razorpay_inbox set next_attempt=clock_timestamp()-interval '1 second' where event_key=$1",[key]);
      }
      const lease=randomUUID();
      await claim(key,lease);
      await finish(key,lease,true);
      assert.equal((await get(key)).last_error,null);
    });

    await t.test('unnamed claims choose the oldest due event and exact claims do not consume other work',async()=>{
      await enqueue('webhook:test:oldest');
      await enqueue('webhook:test:later');
      await enqueue('webhook:test:notdue');
      await db.exec(`update public.elam_razorpay_inbox set received_at=clock_timestamp()-interval '2 hours' where event_key='webhook:test:oldest';
        update public.elam_razorpay_inbox set received_at=clock_timestamp()-interval '1 hour' where event_key='webhook:test:later';
        update public.elam_razorpay_inbox set received_at=clock_timestamp()-interval '3 hours',next_attempt=clock_timestamp()+interval '1 hour' where event_key='webhook:test:notdue';`);
      assert.equal(await claim('webhook:test:missing'),null);
      assert.equal(await claim('webhook:test:notdue'),null);
      const first=await claim(null);
      assert.equal(first?.event_key,'webhook:test:oldest');
      const second=await claim(null);
      assert.equal(second?.event_key,'webhook:test:later');
      assert.equal(await claim(null),null);
      await finish(first!.event_key,first!.lease_id!,true);
      await finish(second!.event_key,second!.lease_id!,true);
    });

    await t.test('malformed events and missing leases are rejected before they become work',async()=>{
      await assert.rejects(()=>enqueue(''),/Invalid payment event/);
      await assert.rejects(()=>enqueue('webhook:test:invalid','short'),/Invalid payment event/);
      await assert.rejects(()=>enqueue('webhook:test:invalid','a'.repeat(64),'bad-payment'),/Invalid payment event/);
      await assert.rejects(()=>enqueue('webhook:test:invalid','a'.repeat(64),'pay_Fixture12345','untrusted.event'),/Invalid payment event/);
      await assert.rejects(()=>enqueue('webhook:test:invalid','a'.repeat(64),'pay_Fixture12345','payment.captured','unknown'),/Invalid payment event/);
      await assert.rejects(()=>db.query('select public.elam_gateway_inbox_claim(null,null)'),/Invalid payment event lease/);
      await assert.rejects(()=>db.query('select public.elam_gateway_inbox_finish($1,$2,null,null)',['webhook:test:invalid',randomUUID()]),/Invalid payment event lease result/);
    });

    await t.test('only service_role can inspect or invoke the queue and direct writes stay revoked',async()=>{
      const rls=await db.query<{enabled:boolean}>("select relrowsecurity as enabled from pg_class where oid='public.elam_razorpay_inbox'::regclass");
      assert.equal(rls.rows[0].enabled,true);
      for(const role of ['anon','authenticated']) {
        await db.exec('set role '+role);
        await assert.rejects(()=>enqueue('webhook:test:permissions'),/permission denied/);
        await assert.rejects(()=>claim(null),/permission denied/);
        await assert.rejects(()=>finish('webhook:test:permissions',randomUUID(),true),/permission denied/);
        await assert.rejects(()=>db.query('select * from public.elam_razorpay_inbox'),/permission denied/);
        await db.exec('reset role');
      }
      await db.exec('set role service_role');
      await enqueue('webhook:test:permissions');
      assert.ok((await db.query('select event_key from public.elam_razorpay_inbox')).rows.length>0);
      const job=await claim('webhook:test:permissions');
      await finish(job!.event_key,job!.lease_id!,true);
      await assert.rejects(()=>db.query("update public.elam_razorpay_inbox set state='done'"),/permission denied/);
      await assert.rejects(()=>db.query('delete from public.elam_razorpay_inbox'),/permission denied/);
    });
  } finally { await db.close(); }
});
