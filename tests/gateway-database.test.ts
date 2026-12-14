import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const outsider = '99999999-9999-4999-8999-999999999999';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const providerId = (kind: 'order' | 'pay') => kind + '_' + randomUUID().replaceAll('-', '');
type Row = {
  id: string; ticket: string; total_paise: number; payment_status: string; stage: string;
  inventory_committed: boolean; revision: number; payment_provider: string; gateway_mode: string | null;
  gateway_receipt: string; gateway_order_id: string | null; gateway_payment_id: string | null;
  gateway_refunded_paise: number; gateway_refund_pending: boolean; gateway_create_state: string;
  gateway_lease: string | null; checkout_proof_hash: string | null;
};
type Fixture = Row & { pack: string; operation: string; proof: string };

test('Razorpay SQL verifies identities and preserves checkout, stock and refund state across retries and reordered events', async (t) => {
  const db = await PGlite.create();
  let customer = 0;
  const row = async (id: string) => (await db.query<Row>('select * from public.elam_upi_orders where id=$1', [id])).rows[0];
  const stock = async (pack: string) => (await db.query<{ stock_on_hand: number; reserved: number }>(
    'select stock_on_hand,reserved from public.elam_packs where id=$1', [pack],
  )).rows[0];
  const make = async (provider = 'razorpay', mode: string | null = 'test'): Promise<Fixture> => {
    const product = randomUUID(), pack = randomUUID(), operation = randomUUID(), proof = hash(randomUUID());
    await db.query("insert into public.elam_products(id,handle,name,kind,ingredients,published) values($1,$2,'Gateway test pickle','plant','Fruit, spice',true)", [product, 'gateway-' + product]);
    await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,'250 g',250,400,8000,1,true)", [pack, product]);
    const details = JSON.stringify({ name: 'Test Customer', phone: '987654' + String(++customer).padStart(4, '0'), address1: '10 Test Street', city: 'Kodur', state: 'Kerala', email: '' });
    const result = (await db.query<{ result: { ticket: string } }>(
      "select public.elam_checkout_place($1::jsonb,$2::jsonb,'676504',8500,$3,$4,$5,$6) as result",
      [JSON.stringify([{ pack, quantity: 1 }]), details, operation, proof, provider, mode],
    )).rows[0].result;
    const value = (await db.query<Row>('select * from public.elam_upi_orders where ticket=$1', [result.ticket])).rows[0];
    return { ...value, pack, operation, proof };
  };
  const bind = async (o: Fixture, id = providerId('order')) => {
    await db.query("select public.elam_gateway_bind($1,$2,$3,$4,'INR',$5)", [o.id, id, o.gateway_mode, o.total_paise, o.gateway_receipt]);
    o.gateway_order_id = id;
    return id;
  };
  const claim = async (o: Fixture, lease = randomUUID(), mode = 'test') =>
    (await db.query<{ result: { action: string; order: Row } }>('select public.elam_gateway_claim($1,$2,$3) as result', [o.ticket, mode, lease])).rows[0].result;
  const apply = async (o: Fixture, payment: string, options: {
    status?: string; amount?: number; currency?: string; mode?: string; refunded?: number;
    pending?: boolean; key?: string; payloadHash?: string;
  } = {}) => {
    const values = {
      order: o.gateway_order_id, payment, mode: options.mode ?? 'test', amount: options.amount ?? o.total_paise,
      currency: options.currency ?? 'INR', status: options.status ?? 'captured', refunded: options.refunded ?? 0,
      pending: options.pending ?? false,
    };
    const key = options.key ?? 'test:' + randomUUID(), payloadHash = options.payloadHash ?? hash(JSON.stringify(values));
    return (await db.query<{ status: string }>('select public.elam_gateway_apply($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as status',
      [values.order, values.payment, values.mode, values.amount, values.currency, values.status, values.refunded, values.pending, key, payloadHash],
    )).rows[0].status;
  };
  const expire = (o: Fixture) => db.query("update public.elam_upi_orders set expires_at=now()-interval '1 minute' where id=$1", [o.id]);
  const cancel = (o: Fixture) => db.query('select public.elam_upi_cancel($1,$2,$3)', [o.id, owner, randomUUID()]);

  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text);
      alter table storage.objects enable row level security;
      insert into auth.users values('${owner}'),('${outsider}');`);
    for (const migration of ['001_elam.sql', '005_direct_upi.sql', '006_kerala_simplified.sql', '007_weights_and_catalogue.sql', '009_order_reliability.sql', '010_razorpay_checkout.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/' + migration, import.meta.url), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec(`update public.elam_business set details='{"open":true}'::jsonb;
      update public.elam_delivery_regions set enabled=true,postage_paise=500 where state_code='KL';`);

    await t.test('checkout recovery requires the original proof and survives an empty bag or subsequently closed shop', async () => {
      const o = await make();
      assert.equal(o.gateway_receipt, 'elam_' + o.id.replaceAll('-', ''));
      assert.equal(o.gateway_receipt.length, 37);
      assert.equal(o.checkout_proof_hash, o.proof);
      await db.exec("update public.elam_business set details='{" + '"open":false' + "}'::jsonb");
      const replay = async (proof: string) => (await db.query<{ result: { ticket: string } }>(
        "select public.elam_checkout_place('[]','{}',null,null,$1,$2,'razorpay','test') as result", [o.operation, proof],
      )).rows[0].result;
      assert.equal((await replay(o.proof.toUpperCase())).ticket, o.ticket);
      await assert.rejects(() => replay(hash('wrong proof')), /proof did not match/);
      await assert.rejects(() => replay('short'), /valid checkout recovery proof/);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 1 });
      assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_upi_orders where client_operation=$1', [o.operation])).rows[0].n, 1);
      await db.exec("update public.elam_business set details='{" + '"open":true' + "}'::jsonb");
      await assert.rejects(() => db.query("select public.elam_checkout_place('[]','{}',null,null,$1,$2,'razorpay',null)", [randomUUID(), hash('new')]), /Invalid payment provider/);
      await assert.rejects(() => db.query("select public.elam_checkout_place('[]','{}',null,null,$1,$2,'manual_upi','test')", [randomUUID(), hash('new')]), /Invalid payment provider/);
    });

    await t.test('gateway creation is leased, unknown outcomes reconcile, and a stale worker cannot erase a bound order', async () => {
      const o = await make(), lease = randomUUID();
      assert.equal((await claim(o, lease)).action, 'create');
      assert.equal((await claim(o)).action, 'wait');
      await db.query('select public.elam_gateway_mark_uncertain($1,$2,false)', [o.id, randomUUID()]);
      assert.equal((await row(o.id)).gateway_create_state, 'creating');
      await db.query('select public.elam_gateway_mark_uncertain($1,$2,false)', [o.id, lease]);
      assert.equal((await claim(o)).action, 'reconcile');
      await assert.rejects(() => db.query("select public.elam_gateway_reset_creation($1,'test',$2)", [o.ticket, owner]), /cannot be reset yet/);
      await db.query("update public.elam_upi_orders set gateway_lease_until=now()-interval '2 minutes' where id=$1", [o.id]);
      await assert.rejects(() => db.query("select public.elam_gateway_reset_creation($1,'test',$2)", [o.ticket, outsider]), /Administrator required/);
      await db.query("select public.elam_gateway_reset_creation($1,'test',$2)", [o.ticket, owner]);
      const retryLease = randomUUID();
      assert.equal((await claim(o, retryLease)).action, 'create');
      await db.query('select public.elam_gateway_mark_uncertain($1,$2,true)', [o.id, retryLease]);
      assert.equal((await row(o.id)).gateway_create_state, 'idle');
      const finalLease = randomUUID();
      assert.equal((await claim(o, finalLease)).action, 'create');
      await db.query("update public.elam_upi_orders set gateway_lease_until=now()-interval '1 second' where id=$1", [o.id]);
      assert.equal((await claim(o)).action, 'reconcile');
      await bind(o);
      await db.query('select public.elam_gateway_mark_uncertain($1,$2,true)', [o.id, finalLease]);
      assert.equal((await row(o.id)).gateway_create_state, 'ready');
      assert.equal((await claim(o)).action, 'ready');
      await assert.rejects(() => claim(o, randomUUID(), 'live'), /mode did not match/);
    });

    await t.test('provider order binding checks amount, currency, receipt and mode and cannot be replaced', async () => {
      const o = await make(), id = providerId('order');
      const attempt = (amount: number, currency: string, receipt: string, mode = 'test') =>
        db.query('select public.elam_gateway_bind($1,$2,$3,$4,$5,$6)', [o.id, id, mode, amount, currency, receipt]);
      await assert.rejects(() => attempt(o.total_paise - 1, 'INR', o.gateway_receipt), /details did not match/);
      await assert.rejects(() => attempt(o.total_paise, 'USD', o.gateway_receipt), /details did not match/);
      await assert.rejects(() => attempt(o.total_paise, 'INR', 'wrong-receipt'), /details did not match/);
      await assert.rejects(() => attempt(o.total_paise, 'INR', o.gateway_receipt, 'live'), /details did not match/);
      assert.equal((await row(o.id)).gateway_order_id, null);
      await bind(o, id);
      await bind(o, id);
      await assert.rejects(() => bind(o, providerId('order')), /different gateway order/);
      assert.equal((await row(o.id)).gateway_order_id, id);
    });

    await t.test('customer reconciliation is throttled and expiry wins over an already-created payment order', async () => {
      const o = await make();
      await bind(o);
      const check = async () => (await db.query<{ result: boolean }>("select public.elam_gateway_check_claim($1,'test') as result", [o.ticket])).rows[0].result;
      assert.equal(await check(), true);
      assert.equal(await check(), false);
      await db.query("update public.elam_upi_orders set gateway_check_after=now()-interval '1 second' where id=$1", [o.id]);
      assert.equal(await check(), true);
      await expire(o);
      assert.equal((await claim(o)).action, 'expired');
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
    });

    await t.test('wrong payment amount, currency, mode or malformed IDs cannot commit money or stock', async () => {
      const o = await make();
      await bind(o);
      const payment = providerId('pay');
      await assert.rejects(() => apply(o, payment, { amount: o.total_paise + 1 }), /details did not match/);
      await assert.rejects(() => apply(o, payment, { currency: 'USD' }), /details did not match/);
      await assert.rejects(() => apply(o, payment, { mode: 'live' }), /details did not match/);
      await assert.rejects(() => apply(o, 'not-a-payment'), /Invalid gateway payment/);
      await assert.rejects(() => apply(o, payment, { refunded: o.total_paise + 1 }), /details did not match/);
      assert.equal((await row(o.id)).payment_status, 'pending');
      assert.equal((await row(o.id)).gateway_payment_id, null);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 1 });
      assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_gateway_events where order_id=$1', [o.id])).rows[0].n, 0);
    });

    await t.test('failed and authorized attempts do not bind the eventual successful payment or mark an order paid', async () => {
      const o = await make();
      await bind(o);
      assert.equal(await apply(o, providerId('pay'), { status: 'failed' }), 'pending');
      assert.equal(await apply(o, providerId('pay'), { status: 'authorized' }), 'pending');
      assert.equal((await row(o.id)).gateway_payment_id, null);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 1 });
      const payment = providerId('pay');
      assert.equal(await apply(o, payment), 'paid');
      assert.equal((await row(o.id)).gateway_payment_id, payment);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 0, reserved: 0 });
      assert.equal(await apply(o, providerId('pay'), { status: 'failed' }), 'paid');
      assert.equal(await apply(o, providerId('pay'), { status: 'authorized' }), 'paid');
      assert.equal((await row(o.id)).gateway_payment_id, payment);
      assert.equal((await claim(o)).action, 'resolved');
    });

    await t.test('duplicate captured observations consume inventory once and reused event keys with changed payloads fail', async () => {
      const o = await make();
      await bind(o);
      const payment = providerId('pay'), key = 'evt:' + randomUUID(), payloadHash = hash('original webhook body');
      assert.equal(await apply(o, payment, { key, payloadHash }), 'paid');
      const revision = (await row(o.id)).revision;
      assert.equal(await apply(o, payment, { key, payloadHash }), 'paid');
      assert.equal(await apply(o, payment), 'paid');
      assert.equal((await row(o.id)).revision, revision);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 0, reserved: 0 });
      assert.equal((await row(o.id)).inventory_committed, true);
      assert.equal((await db.query<{ n: number }>("select count(*)::int as n from public.elam_upi_events where order_id=$1 and event='paid'", [o.id])).rows[0].n, 1);
      await assert.rejects(() => apply(o, payment, { key, payloadHash: hash('different body') }), /different payload/);
      await assert.rejects(() => apply(o, providerId('pay')), /different captured payment/);
      const other = await make();
      await bind(other);
      await assert.rejects(() => apply(other, payment), /unique constraint/);
      assert.equal((await row(other.id)).payment_status, 'pending');
      assert.deepEqual(await stock(other.pack), { stock_on_hand: 1, reserved: 1 });
    });

    await t.test('cancelled late captures go to review with no stock consumption and resolve through a provider refund', async () => {
      const o = await make();
      await bind(o);
      await cancel(o);
      const payment = providerId('pay');
      assert.equal(await apply(o, payment), 'review');
      assert.equal(await apply(o, payment), 'review');
      assert.equal((await row(o.id)).stage, 'cancelled');
      assert.equal((await row(o.id)).inventory_committed, false);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
      await assert.rejects(() => db.query("select public.elam_upi_confirm($1,'BANKFAKE001',$2,$3)", [o.id, owner, randomUUID()]), /reconciled with the provider/);
      await assert.rejects(() => db.query("select public.elam_upi_refund($1,'REFUNDFAKE001',$2,$3)", [o.id, owner, randomUUID()]), /reconciled with the provider/);
      assert.equal(await apply(o, payment, { status: 'refunded', refunded: o.total_paise }), 'refunded');
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
    });

    await t.test('a late expired capture reclaims available stock, but stock-unavailable review never silently reopens', async () => {
      const available = await make();
      await bind(available);
      await expire(available);
      assert.equal(await apply(available, providerId('pay')), 'paid');
      assert.deepEqual(await stock(available.pack), { stock_on_hand: 0, reserved: 0 });
      const gone = await make();
      await bind(gone);
      await expire(gone);
      await db.query('select public.elam_upi_release_expired()');
      await db.query("select public.elam_upi_stock($1,-1,'Local sale',$2,$3)", [gone.pack, owner, randomUUID()]);
      const payment = providerId('pay');
      assert.equal(await apply(gone, payment), 'review');
      assert.equal((await row(gone.id)).inventory_committed, false);
      await db.query("select public.elam_upi_stock($1,1,'New batch',$2,$3)", [gone.pack, owner, randomUUID()]);
      assert.equal(await apply(gone, payment), 'review');
      assert.deepEqual(await stock(gone.pack), { stock_on_hand: 1, reserved: 0 });
    });

    await t.test('a full refund before capture releases holds and delayed capture cannot resurrect the order', async () => {
      const o = await make();
      await bind(o);
      const payment = providerId('pay');
      assert.equal(await apply(o, payment, { status: 'refunded', refunded: o.total_paise }), 'refunded');
      assert.equal((await row(o.id)).inventory_committed, false);
      assert.equal((await row(o.id)).gateway_refunded_paise, o.total_paise);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
      assert.equal(await apply(o, payment), 'refunded');
      assert.equal(await apply(o, providerId('pay'), { status: 'failed' }), 'refunded');
      assert.equal((await row(o.id)).stage, 'cancelled');
      assert.equal((await row(o.id)).gateway_refunded_paise, o.total_paise);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
    });

    await t.test('partial and pending refunds pause fulfilment, release uncommitted holds and never reduce processed refunds', async () => {
      const o = await make();
      await bind(o);
      const payment = providerId('pay');
      assert.equal(await apply(o, payment, { refunded: 2000, pending: true }), 'review');
      let current = await row(o.id);
      assert.equal(current.stage, 'on_hold');
      assert.equal(current.inventory_committed, false);
      assert.equal(current.gateway_refund_pending, true);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
      await assert.rejects(() => db.query("select public.elam_upi_set_stage($1,$2,'shipped','Ready','EE123456789IN',$3,$4)", [o.id, current.revision, owner, randomUUID()]), /Refresh this paid order/);
      assert.equal(await apply(o, payment, { refunded: 1000, pending: false }), 'review');
      current = await row(o.id);
      assert.equal(current.gateway_refunded_paise, 2000);
      assert.equal(current.gateway_refund_pending, true);
      assert.equal(await apply(o, payment, { refunded: 4000 }), 'review');
      assert.equal((await row(o.id)).gateway_refund_pending, false);
      assert.equal(await apply(o, payment, { status: 'refunded', refunded: o.total_paise }), 'refunded');
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 1, reserved: 0 });
      const waiting = await make();
      await bind(waiting);
      const waitingPayment = providerId('pay');
      assert.equal(await apply(waiting, waitingPayment, { pending: true }), 'review');
      assert.equal(await apply(waiting, waitingPayment, { pending: false }), 'review');
      assert.deepEqual(await stock(waiting.pack), { stock_on_hand: 1, reserved: 0 });
    });

    await t.test('refunds after stock commitment retain physical accounting and shipped history', async () => {
      const o = await make();
      await bind(o);
      const payment = providerId('pay');
      await apply(o, payment);
      let current = await row(o.id);
      await db.query("select public.elam_upi_set_stage($1,$2,'shipped','Parcel booked','EE123456789IN',$3,$4)", [o.id, current.revision, owner, randomUUID()]);
      assert.equal(await apply(o, payment, { refunded: 2000 }), 'review');
      current = await row(o.id);
      assert.equal(current.stage, 'shipped');
      assert.equal(current.inventory_committed, true);
      assert.equal(await apply(o, payment, { status: 'refunded', refunded: o.total_paise }), 'refunded');
      assert.equal((await row(o.id)).stage, 'shipped');
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 0, reserved: 0 });
    });

    await t.test('explicit administrator review resolution consumes available stock once and records a private audit', async () => {
      const o = await make();
      await bind(o);
      await cancel(o);
      const payment = providerId('pay');
      assert.equal(await apply(o, payment), 'review');
      const operation = randomUUID();
      await assert.rejects(() => db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, outsider, operation]), /Administrator required/);
      await db.query("select public.elam_upi_stock($1,-1,'Local sale',$2,$3)", [o.pack, owner, randomUUID()]);
      await assert.rejects(() => db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, operation]), /Stock is unavailable/);
      await db.query("select public.elam_upi_stock($1,1,'New verified batch',$2,$3)", [o.pack, owner, randomUUID()]);
      await db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, operation]);
      const after = await row(o.id);
      assert.equal(after.payment_status, 'paid');
      assert.equal(after.stage, 'received');
      assert.equal(after.inventory_committed, true);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 0, reserved: 0 });
      await db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, operation]);
      assert.equal((await row(o.id)).revision, after.revision);
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 0, reserved: 0 });
      const audit = (await db.query<{ action: string; status: string; actor: string; details: { payment_id: string } }>(
        'select action,status,actor,details from public.elam_operations where id=$1', [operation],
      )).rows[0];
      assert.equal(audit.action, 'gateway_resume');
      assert.equal(audit.status, 'done');
      assert.equal(audit.actor, owner);
      assert.equal(audit.details.payment_id, payment);
      await apply(o, payment, { status: 'refunded', refunded: o.total_paise });
      await db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, operation]);
      assert.equal((await row(o.id)).payment_status, 'refunded');
      await assert.rejects(() => db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, randomUUID()]), /unrefunded verified payment/);
    });

    await t.test('resuming an already-committed review never consumes twice and refunds continue to block fulfilment', async () => {
      const o = await make();
      await bind(o);
      const payment = providerId('pay');
      await apply(o, payment);
      await apply(o, payment, { pending: true });
      await assert.rejects(() => db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, randomUUID()]), /unrefunded verified payment/);
      await apply(o, payment, { pending: false });
      assert.equal((await row(o.id)).payment_status, 'review');
      assert.equal((await row(o.id)).inventory_committed, true);
      await db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, randomUUID()]);
      assert.equal((await row(o.id)).payment_status, 'paid');
      assert.deepEqual(await stock(o.pack), { stock_on_hand: 0, reserved: 0 });
      await apply(o, payment, { refunded: 1000 });
      await assert.rejects(() => db.query('select public.elam_gateway_resume($1,$2,$3)', [o.id, owner, randomUUID()]), /unrefunded verified payment/);
    });

    await t.test('manual UPI remains usable but gateway internals and observations are unavailable to public clients', async () => {
      const manual = await make('manual_upi', null);
      await db.query("select public.elam_upi_confirm($1,'MANUALCREDIT001',$2,$3)", [manual.id, owner, randomUUID()]);
      assert.equal((await row(manual.id)).payment_status, 'paid');
      await db.query("select public.elam_upi_refund($1,'MANUALREFUND001',$2,$3)", [manual.id, owner, randomUUID()]);
      assert.equal((await row(manual.id)).payment_status, 'refunded');
      const gateway = await make();
      await bind(gateway);
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        await assert.rejects(() => db.query('select * from public.elam_gateway_events'), /permission denied/);
        await assert.rejects(() => claim(gateway), /permission denied/);
        await assert.rejects(() => apply(gateway, providerId('pay')), /permission denied/);
        await assert.rejects(() => db.query('select public.elam_gateway_resume($1,$2,$3)', [gateway.id, owner, randomUUID()]), /permission denied/);
        await assert.rejects(() => db.query("select public.elam_checkout_place('[]','{}',null,null,$1,$2,'razorpay','test')", [randomUUID(), hash('proof')]), /permission denied/);
        await db.exec('reset role');
      }
      await db.exec('set role service_role');
      await assert.rejects(() => db.query("select public.elam_upi_confirm_manual($1,'BYPASS123',$2,$3)", [gateway.id, owner, randomUUID()]), /permission denied/);
      await assert.rejects(() => db.query("select public.elam_upi_refund_manual($1,'BYPASS123',$2,$3)", [gateway.id, owner, randomUUID()]), /permission denied/);
      assert.equal((await claim(gateway)).action, 'ready');
      assert.equal(await apply(gateway, providerId('pay')), 'paid');
      await db.exec('reset role');
    });
  } finally { await db.close(); }
});
