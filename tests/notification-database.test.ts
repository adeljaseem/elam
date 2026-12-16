import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/', import.meta.url);
const owner = '11111111-1111-4111-8111-111111111111';
const outsider = '99999999-9999-4999-8999-999999999999';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
type Order = {
  id: string; ticket: string; order_no: number; payment_status: string; stage: string; revision: number;
  notification_version: number; whatsapp_opt_in: boolean; whatsapp_opt_in_at: string | null;
  total_paise: number; gateway_mode: string | null; gateway_receipt: string; inventory_committed: boolean;
};
type Fixture = Order & { pack: string; operation: string; proof: string };
type Job = {
  id: string; event_id: string; event: string; audience: string; channel: string; state: string;
  attempts: number; first_attempt_at: string; lease_id: string; idempotency_key: string;
  whatsapp_opt_in: boolean; snapshot: Record<string, unknown>;
};

test('order notifications preserve checkout, consent, private snapshots and durable delivery decisions', async (t) => {
  const db = await PGlite.create();
  const migration = await readFile(new URL('015_order_notifications.sql', migrations), 'utf8');
  let customer = 0, installed = false;
  const count = async (sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(sql, params)).rows[0].n;
  const row = async (id: string) => (await db.query<Order>('select * from public.elam_upi_orders where id=$1', [id])).rows[0];
  const make = async (options: { provider?: string; mode?: string | null; consent?: boolean | string;
    operation?: string; proof?: string; wrapper?: boolean; email?: string } = {}): Promise<Fixture> => {
    const product = randomUUID(), pack = randomUUID(), operation = options.operation ?? randomUUID();
    const proof = options.proof ?? digest(randomUUID());
    await db.query("insert into public.elam_products(id,handle,name,kind,ingredients,published) values($1,$2,'Notification fixture pickle','plant','Test fruit and spice',true)", [product, 'notify-' + product]);
    await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,'200 g',200,400,8000,2,true)", [pack, product]);
    const details = { name: 'Notification Customer', phone: '987654' + String(++customer).padStart(4, '0'),
      email: options.email ?? 'customer@example.test', address1: 'Private street never included in messages', city: 'Kodur',
      state: 'Kerala', whatsapp_opt_in: options.consent ?? false };
    const rpc = (options.wrapper ?? installed) ? 'elam_checkout_place_with_notifications' : 'elam_checkout_place';
    const result = (await db.query<{ value: { ticket: string; order_id?: string } }>(
      `select public.${rpc}($1::jsonb,$2::jsonb,'676504',8500,$3,$4,$5,$6) as value`,
      [JSON.stringify([{ pack, quantity: 1 }]), JSON.stringify(details), operation, proof,
        options.provider ?? 'razorpay', 'mode' in options ? options.mode : 'live'],
    )).rows[0].value;
    const o = (await db.query<Order>('select * from public.elam_upi_orders where ticket=$1', [result.ticket])).rows[0];
    if (rpc === 'elam_checkout_place_with_notifications') assert.equal(result.order_id, o.id);
    return { ...o, pack, operation, proof };
  };
  const expand = async (ownerChannels: string[] = [], customerChannels = ['email'], allowTest = false) =>
    (await db.query<{ n: number }>('select public.elam_notification_expand($1::text[],$2::text[],$3,200) as n',
      [ownerChannels, customerChannels, allowTest])).rows[0].n;
  const claim = async (o: Fixture, lease = randomUUID()) => (await db.query<{ value: Job | null }>(
    'select public.elam_notification_claim($1,$2) as value', [lease, o.id],
  )).rows[0].value;
  const finish = (job: Job, outcome = 'sent', error: string | null = null, lease = job.lease_id, delay: number | null = null) =>
    db.query('select public.elam_notification_finish($1,$2,$3,$4,$5,$6)', [job.id, lease, outcome, 'provider_123', error, delay]);
  const deliveries = (o: Fixture) => db.query<{ id: string; state: string; channel: string; audience: string; attempts: number;
    last_error: string | null; provider_id: string | null; first_attempt_at: string | null }>(
    'select d.* from public.elam_notification_deliveries d join public.elam_notification_events e on e.id=d.event_id where e.order_id=$1 order by e.sequence,d.audience,d.channel', [o.id],
  );
  const events = (o: Fixture) => db.query<{ id: string; event: string; snapshot: Record<string, unknown>; expansion_reason: string | null }>(
    'select * from public.elam_notification_events where order_id=$1 order by sequence', [o.id],
  );
  const preferences = (o: Fixture, value: boolean, proof = o.proof) => db.query(
    'select public.elam_notification_set_preferences($1,$2,$3)', [o.ticket, proof, value],
  );
  const confirm = async (o: Fixture, operation = randomUUID()) => db.query(
    'select public.elam_upi_confirm($1,$2,$3,$4)', [o.id, 'TEST-' + o.id, owner, operation],
  );
  const stage = async (o: Fixture, value: string, article: string | null = null) => db.query(
    'select public.elam_upi_set_stage($1,$2,$3,$4,$5,$6,$7)',
    [o.id, (await row(o.id)).revision, value, 'Internal staff note: never include in customer messages', article, owner, randomUUID()],
  );

  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
      grant usage on schema auth to anon,authenticated,service_role;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));
      alter table storage.objects enable row level security;
      insert into auth.users values('${owner}'),('${outsider}');`);
    await assert.rejects(() => db.exec(migration), /Apply ELAM migrations 001-014/);
    await db.exec('rollback');
    for (const name of (await readdir(migrations)).filter(n => /^\d+.*\.sql$/.test(n) && Number(n.slice(0, 3)) <= 14).sort())
      await db.exec(await readFile(new URL(name, migrations), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec(`update public.elam_business set details='{"open":true}'::jsonb;
      update public.elam_delivery_regions set enabled=true,postage_paise=500 where state_code='KL';`);
    const old = await make();
    await db.exec(migration); installed = true;

    await t.test('installation never sends history or changes old prices, stock, payment or stage', async () => {
      assert.equal((await row(old.id)).notification_version, 0);
      assert.equal((await row(old.id)).total_paise, 8500);
      assert.equal((await row(old.id)).payment_status, 'pending');
      await db.query("insert into public.elam_upi_events(order_id,event) values($1,'confirmed')", [old.id]);
      assert.equal((await events(old)).rows.length, 0, 'Even a future audit event on an old order is excluded.');
      const stock = (await db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [old.pack])).rows[0];
      assert.deepEqual(stock, { stock_on_hand: 2, reserved: 1 });
      const details = (await db.query<{ details: Record<string, string> }>('select details from public.elam_business')).rows[0].details;
      assert.equal(details.supportPhone, '+91 62389 33779');
      assert.equal(details.supportWhatsApp, '916238933779');
    });

    await t.test('deferred created snapshot sees final Razorpay test mode, all lines, and no address/proof', async () => {
      await db.exec('begin');
      const o = await make({ mode: 'test', wrapper: false });
      assert.equal((await events(o)).rows.length, 0, 'Outbox must wait for the transaction to finish.');
      await db.exec('commit');
      const [e] = (await events(o)).rows;
      assert.equal(e.event, 'created');
      assert.equal(e.snapshot.payment_provider, 'razorpay');
      assert.equal(e.snapshot.gateway_mode, 'test');
      assert.equal(e.snapshot.reference, 'EL-' + String(o.order_no).padStart(6, '0'));
      assert.equal(e.snapshot.total_paise, 8500);
      assert.deepEqual(e.snapshot.lines, [{ product_name: 'Notification fixture pickle', pack_name: '200 g', quantity: 1, unit_paise: 8000 }]);
      assert.equal('address1' in e.snapshot, false);
      assert.equal('checkout_proof_hash' in e.snapshot, false);
      await expand(['telegram'], ['email'], false);
      assert.equal((await deliveries(o)).rows.length, 0);
      assert.equal((await events(o)).rows[0].expansion_reason, 'test_mode_suppressed');
      assert.equal(await claim(o), null);
    });

    await t.test('atomic wrapper records affirmative consent before the first snapshot and cannot reconsent on recovery', async () => {
      const o = await make({ consent: true });
      assert.equal((await row(o.id)).whatsapp_opt_in, true);
      assert.equal((await events(o)).rows[0].snapshot.whatsapp_opt_in, true);
      assert.ok((await row(o.id)).whatsapp_opt_in_at);
      await assert.rejects(() => preferences(o, false, '0'.repeat(64)), /Order verification required/);
      await preferences(o, false);
      const revision = (await row(o.id)).revision;
      const recovered = (await db.query<{ value: { ticket: string; order_id: string } }>(
        "select public.elam_checkout_place_with_notifications('[]','{\"whatsapp_opt_in\":true}','000000',0,$1,$2,'razorpay','live') as value",
        [o.operation, o.proof],
      )).rows[0].value;
      assert.equal(recovered.ticket, o.ticket);
      assert.equal(recovered.order_id, o.id);
      assert.equal((await row(o.id)).whatsapp_opt_in, false);
      assert.equal((await row(o.id)).revision, revision);
      assert.equal((await events(o)).rows.length, 1);
      await assert.rejects(() => db.query(
        "select public.elam_checkout_place_with_notifications('[]','{}','676504',0,$1,$2,'razorpay','live')",
        [o.operation, '0'.repeat(64)]), /proof did not match/);
    });

    await t.test('rollback and invalid consent leave no order or event; retired checkout stays retired', async () => {
      const before = await count('select count(*)::integer n from public.elam_upi_orders');
      await assert.rejects(() => make({ consent: 'true' }), /Invalid order notification consent/);
      assert.equal(await count('select count(*)::integer n from public.elam_upi_orders'), before);
      await db.exec('begin'); const rolledBack = await make(); await db.exec('rollback');
      assert.equal((await events(rolledBack)).rows.length, 0);
      const operation = randomUUID(), proof = digest(randomUUID());
      await db.query('select public.elam_checkout_retire($1,$2)', [operation, proof]);
      await assert.rejects(() => make({ operation, proof }), /checkout was closed/);
      assert.equal(await count('select count(*)::integer n from public.elam_upi_orders'), before);
    });

    await t.test('fanout deduplicates configured targets, validates channels and rechecks withdrawn consent', async () => {
      const o = await make({ consent: true });
      await expand(['telegram', 'telegram'], ['email', 'whatsapp', 'whatsapp']);
      await expand(['telegram'], ['email', 'whatsapp']);
      assert.equal((await deliveries(o)).rows.length, 3);
      await assert.rejects(() => expand([], ['telegram']), /Invalid notification channels/);
      await preferences(o, false);
      const first = await claim(o); assert.ok(first); assert.equal(first.channel, 'telegram');
      await finish(first);
      const second = await claim(o); assert.ok(second); assert.equal(second.channel, 'email');
      await finish(second);
      assert.equal(await claim(o), null);
      const whatsapp = (await deliveries(o)).rows.find(d => d.channel === 'whatsapp')!;
      assert.equal(whatsapp.state, 'skipped'); assert.equal(whatsapp.last_error, 'consent_withdrawn');
    });

    await t.test('all five configured channels prioritize owner Telegram, WhatsApp and email before customer copies', async () => {
      const o = await make({ consent: true });
      await expand(['email', 'telegram', 'whatsapp'], ['email', 'whatsapp']);
      const order: string[] = [];
      for (let i = 0; i < 5; i++) {
        const job = await claim(o); assert.ok(job);
        order.push(job.audience + ':' + job.channel); await finish(job);
      }
      assert.deepEqual(order, ['owner:telegram', 'owner:whatsapp', 'owner:email', 'customer:email', 'customer:whatsapp']);
      assert.equal(await claim(o), null);
    });

    await t.test('missing customer email and no WhatsApp consent produce skipped records without a send', async () => {
      const o = await make({ email: '', consent: false });
      await expand([], ['email', 'whatsapp']);
      assert.equal(await claim(o), null);
      assert.deepEqual((await deliveries(o)).rows.map(d => [d.channel, d.state, d.last_error]),
        [['email', 'skipped', 'recipient_unavailable'], ['whatsapp', 'skipped', 'consent_not_given']]);
    });

    await t.test('a targeted expansion reaches the new order before an older unexpanded backlog', async () => {
      const older = await make(); const target = await make();
      const result = (await db.query<{ n: number }>(
        "select public.elam_notification_expand('{}'::text[],'{email}'::text[],false,1,$1) n", [target.id],
      )).rows[0].n;
      assert.equal(result, 1);
      assert.equal((await events(older)).rows[0].expansion_reason, null);
      assert.equal((await deliveries(older)).rows.length, 0);
      assert.equal((await events(target)).rows[0].expansion_reason, 'configured');
      const immediate = await claim(target); assert.ok(immediate); assert.equal(immediate.snapshot.order_id, target.id);
      await finish(immediate);
    });

    await t.test('unknown/internal audit events do not enqueue, and sensitive notes never enter snapshots', async () => {
      const o = await make({ provider: 'manual_upi', mode: null });
      await db.query("insert into public.elam_upi_events(order_id,event,note) values($1,'gateway_created','secret raw provider body')", [o.id]);
      await confirm(o); await stage(o, 'preparing');
      const rows = (await events(o)).rows;
      assert.deepEqual(rows.map(e => e.event), ['created', 'paid', 'preparing']);
      assert.equal(JSON.stringify(rows).includes('Internal staff note'), false);
      assert.equal(JSON.stringify(rows).includes('secret raw provider body'), false);
    });

    await t.test('paid event bypasses an obsolete awaiting-payment retry timer without changing fulfilment', async () => {
      const o = await make({ provider: 'manual_upi', mode: null });
      await expand(); const pending = await claim(o); assert.ok(pending);
      await finish(pending, 'retry', 'provider_unavailable', pending.lease_id, 3600);
      const op = randomUUID(); await confirm(o, op); await confirm(o, op);
      await expand();
      const paid = await claim(o); assert.ok(paid); assert.equal(paid.event, 'paid');
      assert.equal(paid.snapshot.payment_status, 'paid');
      const before = await row(o.id); await finish(paid); const after = await row(o.id);
      assert.deepEqual(after, before, 'Notification acknowledgement cannot modify the order.');
      assert.equal((await events(o)).rows.filter(e => e.event === 'paid').length, 1);
      assert.equal((await deliveries(o)).rows[0].last_error, 'superseded_status');
    });

    await t.test('Razorpay confirmation follows verified capture only, duplicate capture is silent, and refund review supersedes it', async () => {
      const o = await make();
      const providerOrder = 'order_' + randomUUID().replaceAll('-', '');
      const payment = 'pay_' + randomUUID().replaceAll('-', '');
      await db.query("select public.elam_gateway_bind($1,$2,'live',$3,'INR',$4)",
        [o.id, providerOrder, o.total_paise, o.gateway_receipt]);
      const apply = (status: string, pending = false, key = randomUUID()) => db.query(
        "select public.elam_gateway_apply($1,$2,'live',$3,'INR',$4,0,$5,$6,$7)",
        [providerOrder, payment, o.total_paise, status, pending, key, digest(status + pending)],
      );
      await apply('authorized'); await apply('failed');
      assert.deepEqual((await events(o)).rows.map(e => e.event), ['created']);
      assert.equal((await row(o.id)).payment_status, 'pending');
      const captureKey = randomUUID();
      await apply('captured', false, captureKey); await apply('captured', false, captureKey);
      await apply('captured');
      assert.deepEqual((await events(o)).rows.map(e => e.event), ['created', 'paid']);
      assert.equal((await row(o.id)).payment_status, 'paid');
      assert.equal((await row(o.id)).inventory_committed, true);
      await expand();
      await apply('captured', true); await expand();
      const review = await claim(o); assert.ok(review); assert.equal(review.event, 'payment_review');
      assert.equal(review.snapshot.gateway_refund_pending, true);
      assert.equal(review.snapshot.payment_status, 'review');
      await finish(review); assert.equal(await claim(o), null);
      assert.equal((await deliveries(o)).rows.find(d => d.id !== review.id && d.state === 'sent'), undefined);
      assert.deepEqual((await db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [o.pack])).rows[0],
        { stock_on_hand: 1, reserved: 0 }, 'Notification processing does not restore, consume or reserve inventory.');
    });

    await t.test('stale fulfilment snapshots are skipped and the current shipped event includes its article', async () => {
      const o = await make({ provider: 'manual_upi', mode: null });
      await confirm(o); await stage(o, 'confirmed'); await stage(o, 'preparing'); await stage(o, 'packing');
      await stage(o, 'shipped', 'EL123456789IN'); await expand();
      const paid = await claim(o); assert.ok(paid); assert.equal(paid.event, 'paid'); await finish(paid);
      const shipped = await claim(o); assert.ok(shipped); assert.equal(shipped.event, 'shipped');
      assert.equal(shipped.snapshot.article, 'EL123456789IN'); await finish(shipped);
      assert.equal(await claim(o), null);
      await stage(o, 'delivered'); await expand();
      const delivered = await claim(o); assert.ok(delivered); assert.equal(delivered.event, 'delivered'); await finish(delivered);
    });

    await t.test('late full refund suppresses unsent payment confirmation and preparing messages', async () => {
      const o = await make({ provider: 'manual_upi', mode: null });
      await confirm(o); await stage(o, 'preparing');
      await db.query('select public.elam_upi_refund($1,$2,$3,$4)', [o.id, 'TEST-REFUND-12345', owner, randomUUID()]);
      await expand(); const refunded = await claim(o); assert.ok(refunded); assert.equal(refunded.event, 'refunded');
      await finish(refunded); assert.equal(await claim(o), null);
      const state = await row(o.id); assert.equal(state.payment_status, 'refunded'); assert.equal(state.stage, 'cancelled');
      assert.ok((await deliveries(o)).rows.slice(0, -1).every(d => d.state === 'skipped'));
    });

    await t.test('only one active lease exists and a stale owner cannot acknowledge a reclaimed email', async () => {
      const o = await make(); await expand(); const a = await claim(o); assert.ok(a);
      assert.equal(await claim(o), null);
      await finish(a, 'sent', null, randomUUID()); assert.equal((await deliveries(o)).rows[0].state, 'processing');
      await db.query("update public.elam_notification_deliveries set lease_until=now()-interval '1 second' where id=$1", [a.id]);
      await finish(a); assert.equal((await deliveries(o)).rows[0].state, 'processing', 'Expired acknowledgement is ignored.');
      const b = await claim(o); assert.ok(b); assert.equal(b.id, a.id); assert.equal(b.attempts, 2);
      assert.equal(b.idempotency_key, a.idempotency_key); assert.equal(b.first_attempt_at, a.first_attempt_at);
      await finish(a); assert.equal((await deliveries(o)).rows[0].state, 'processing');
      await finish(b); assert.equal((await deliveries(o)).rows[0].state, 'sent');
    });

    await t.test('expired Telegram/WhatsApp leases become uncertain instead of resending automatically', async () => {
      for (const channel of ['telegram', 'whatsapp']) {
        const o = await make({ consent: true }); await expand(channel === 'telegram' ? ['telegram'] : [], channel === 'whatsapp' ? ['whatsapp'] : []);
        const job = await claim(o); assert.ok(job); assert.equal(job.channel, channel);
        await db.query("update public.elam_notification_deliveries set lease_until=now()-interval '1 second' where id=$1", [job.id]);
        assert.equal(await claim(o), null);
        assert.equal((await deliveries(o)).rows[0].state, 'unknown');
        await assert.rejects(() => db.query('select public.elam_notification_retry($1,$2,true)', [job.id, outsider]), /Administrator required/);
        await assert.rejects(() => db.query('select public.elam_notification_retry($1,$2,false)', [job.id, owner]), /Confirm that another message/);
        await db.query('select public.elam_notification_retry($1,$2,true)', [job.id, owner]);
        const retry = await claim(o); assert.ok(retry); assert.equal(retry.id, job.id); await finish(retry);
      }
    });

    await t.test('email idempotency expiration prevents blind retries, including abandoned leases', async () => {
      const o = await make(); await expand(); const job = await claim(o); assert.ok(job);
      await db.query("update public.elam_notification_deliveries set first_attempt_at=now()-interval '25 hours',lease_until=now()-interval '1 second' where id=$1", [job.id]);
      assert.equal(await claim(o), null); assert.equal((await deliveries(o)).rows[0].state, 'unknown');
      await assert.rejects(() => db.query('select public.elam_notification_retry($1,$2,false)', [job.id, owner]), /Confirm that another message/);
    });

    await t.test('WhatsApp accepted message IDs retain long base64 identifiers for provider follow-up', async () => {
      const o = await make({ consent: true }); await expand([], ['whatsapp']);
      const job = await claim(o); assert.ok(job);
      const providerId = 'wamid.' + 'Aa09+/='.repeat(50);
      await db.query('select public.elam_notification_finish($1,$2,$3,$4)', [job.id, job.lease_id, 'sent', providerId]);
      const [delivery] = (await deliveries(o)).rows;
      assert.equal(delivery.state, 'sent'); assert.equal(delivery.provider_id, providerId);
    });

    await t.test('an email retry beyond the safe key window becomes uncertain immediately and does not block later preparation', async () => {
      const o = await make({ provider: 'manual_upi', mode: null }); await confirm(o); await expand();
      const paid = await claim(o); assert.ok(paid); assert.equal(paid.event, 'paid');
      await finish(paid, 'retry', 'email_rate_limit', paid.lease_id, 86400);
      const oldDelivery = (await deliveries(o)).rows.find(d => d.id === paid.id)!;
      assert.equal(oldDelivery.state, 'unknown'); assert.equal(oldDelivery.last_error, 'idempotency_window_expired');
      await stage(o, 'preparing'); await expand();
      const preparing = await claim(o); assert.ok(preparing); assert.equal(preparing.event, 'preparing');
      await finish(preparing);
    });

    await t.test('a provider embargo longer than one day requires review instead of an earlier automatic retry', async () => {
      const o = await make(); await expand(['telegram'], []);
      const job = await claim(o); assert.ok(job);
      await finish(job, 'retry', 'telegram_rate_limit', job.lease_id, 172800);
      const [delivery] = (await deliveries(o)).rows;
      assert.equal(delivery.state, 'failed'); assert.equal(delivery.last_error, 'provider_wait_requires_review');
      assert.equal(await claim(o), null);
    });

    await t.test('retry timing honors provider throttling, bounds attempts, and never stores raw errors', async () => {
      const o = await make(); await expand(); let job = await claim(o); assert.ok(job);
      await finish(job, 'retry', 'Raw network body with a token and customer@example.test', job.lease_id, 3600);
      assert.equal((await deliveries(o)).rows[0].last_error, 'notification_provider_error');
      assert.equal(await claim(o), null);
      const wait = (await db.query<{ seconds: number }>('select extract(epoch from next_attempt-now())::integer seconds from public.elam_notification_deliveries where id=$1', [job.id])).rows[0].seconds;
      assert.ok(wait >= 3595 && wait <= 3605, 'A provider asks for one hour; retry must not happen after only the base minute.');
      for (let attempt = 2; attempt <= 6; attempt++) {
        await db.query("update public.elam_notification_deliveries set next_attempt=now()-interval '1 second' where id=$1", [job.id]);
        job = await claim(o); assert.ok(job); assert.equal(job.attempts, attempt);
        await finish(job, 'retry', 'provider_rate_limited');
      }
      assert.equal((await deliveries(o)).rows[0].state, 'failed');
      assert.equal((await deliveries(o)).rows[0].last_error, 'retry_limit_reached'); assert.equal(await claim(o), null);
    });

    await t.test('anonymous/authenticated roles cannot inspect or mutate the outbox or call its RPCs', async () => {
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        try {
          await assert.rejects(() => db.query('select * from public.elam_notification_events'), { code: '42501' });
          await assert.rejects(() => db.query('select * from public.elam_notification_deliveries'), { code: '42501' });
          await assert.rejects(() => expand(), { code: '42501' });
          await assert.rejects(() => claim(old), { code: '42501' });
          await assert.rejects(() => preferences(old, true), { code: '42501' });
          await assert.rejects(() => db.query("select public.elam_checkout_place_with_notifications('[]','{}','676504',0,$1,$2,'razorpay','live')", [randomUUID(), digest('test')]), { code: '42501' });
        } finally { await db.exec('reset role'); }
      }
      await db.exec('set role service_role');
      try {
        await db.query('select id from public.elam_notification_events limit 1');
        await assert.rejects(() => db.query("update public.elam_notification_deliveries set state='pending'"), { code: '42501' });
        await assert.rejects(() => db.query("update public.elam_notification_events set snapshot='{}'"), { code: '42501' });
      } finally { await db.exec('reset role'); }
    });

    await t.test('repeat migration preserves deliveries, consent, and deliberately cleared or changed contacts', async () => {
      const o = await make({ consent: true }); await expand(); const job = await claim(o); assert.ok(job); await finish(job);
      const before = (await deliveries(o)).rows;
      await db.exec(`update public.elam_business set details=details||'{"supportPhone":"","supportWhatsApp":"919876543210"}'::jsonb`);
      await db.exec(migration);
      assert.deepEqual((await deliveries(o)).rows, before);
      assert.equal((await row(o.id)).whatsapp_opt_in, true);
      const details = (await db.query<{ details: Record<string, string> }>('select details from public.elam_business')).rows[0].details;
      assert.equal(details.supportPhone, ''); assert.equal(details.supportWhatsApp, '919876543210');
      assert.equal((await events(old)).rows.length, 0);
      const future = await make(); assert.equal(future.notification_version, 1); assert.equal((await events(future)).rows.length, 1);
    });
  } finally { await db.close(); }
});
