import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const outsider = '99999999-9999-4999-8999-999999999999';

test('order reliability upgrade resolves late cancelled credits and expired stock without manufacturing inventory', async (t) => {
  const db = await PGlite.create();
  let customer = 0;
  const lines = (pack: string) => JSON.stringify([{ pack, quantity: 1 }]);
  const stock = async (pack: string) => (await db.query<{ stock_on_hand: number; reserved: number }>(
    'select stock_on_hand,reserved from public.elam_packs where id=$1', [pack],
  )).rows[0];
  const state = async (id: string) => (await db.query<{ payment_status: string; stage: string; inventory_committed: boolean; revision: number }>(
    'select payment_status,stage,inventory_committed,revision from public.elam_upi_orders where id=$1', [id],
  )).rows[0];
  const pack = async (count = 1) => {
    const product = randomUUID(), id = randomUUID();
    await db.query("insert into public.elam_products(id,handle,name,kind,ingredients,published) values($1,$2,'Audit pickle','plant','Fruit, spice',true)", [product, 'fixture-' + product]);
    await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,'250 g',250,400,8000,$3,true)", [id, product, count]);
    return id;
  };
  const place = async (pack: string) => {
    const details = JSON.stringify({ name: 'Test Customer', phone: '987654' + String(++customer).padStart(4, '0'), address1: '10 Test Street', city: 'Kodur', state: 'Kerala', email: '' });
    const created = (await db.query<{ result: { ticket: string } }>(
      "select public.elam_upi_place($1::jsonb,$2::jsonb,'676504',8500,$3::uuid) as result", [lines(pack), details, randomUUID()],
    )).rows[0].result;
    return (await db.query<{ id: string }>('select id from public.elam_upi_orders where ticket=$1', [created.ticket])).rows[0].id;
  };
  const confirm = async (id: string, reference: string, op = randomUUID(), actor = owner) =>
    (await db.query<{ status: string }>('select public.elam_upi_confirm($1,$2,$3,$4) as status', [id, reference, actor, op])).rows[0].status;
  const refund = (id: string, reference: string, op = randomUUID(), actor = owner) =>
    db.query('select public.elam_upi_refund($1,$2,$3,$4)', [id, reference, actor, op]);
  const cancel = (id: string) => db.query('select public.elam_upi_cancel($1,$2,$3)', [id, owner, randomUUID()]);
  const expire = (id: string) => db.query("update public.elam_upi_orders set expires_at=now()-interval '1 minute' where id=$1", [id]);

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
    for (const name of ['001_elam.sql', '005_direct_upi.sql', '006_kerala_simplified.sql', '007_weights_and_catalogue.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec(`update public.elam_business set details='{"open":true}'::jsonb;
      update public.elam_delivery_regions set enabled=true,postage_paise=500 where state_code='KL';`);

    // Establish the actual pre-upgrade failure and other historical states.
    const legacyPack = await pack(), legacyCancelled = await place(legacyPack);
    await cancel(legacyCancelled);
    assert.equal(await confirm(legacyCancelled, 'LEGACYCREDIT001'), 'paid');
    const legacyPaidPack = await pack(), legacyPaid = await place(legacyPaidPack);
    await confirm(legacyPaid, 'LEGACYCREDIT002');
    const legacyRefundPack = await pack(), legacyRefund = await place(legacyRefundPack);
    await confirm(legacyRefund, 'LEGACYCREDIT003');
    await refund(legacyRefund, 'LEGACYREFUND003');
    const legacyReviewPack = await pack(), legacyReviewRefund = await place(legacyReviewPack);
    await cancel(legacyReviewRefund);
    await db.query("select public.elam_upi_stock($1,-1,'Sold locally',$2,$3)", [legacyReviewPack, owner, randomUUID()]);
    assert.equal(await confirm(legacyReviewRefund, 'LEGACYCREDIT004'), 'review');
    await refund(legacyReviewRefund, 'LEGACYREFUND004');

    // Optional pg_cron is intentionally absent in this test database.
    await db.exec(await readFile(new URL('../supabase/migrations/009_order_reliability.sql', import.meta.url), 'utf8'));

    await t.test('upgrade repairs the legacy paid/cancelled state and correctly backfills consumed inventory', async () => {
      assert.deepEqual(await state(legacyCancelled), { payment_status: 'review', stage: 'cancelled', inventory_committed: true, revision: 3 });
      assert.equal((await state(legacyPaid)).inventory_committed, true);
      assert.equal((await state(legacyRefund)).inventory_committed, true);
      assert.equal((await state(legacyReviewRefund)).inventory_committed, false);
      assert.deepEqual(await stock(legacyPack), { stock_on_hand: 0, reserved: 0 });
      const op = randomUUID();
      await refund(legacyCancelled, 'LEGACYREPAIRREFUND', op);
      await refund(legacyCancelled, 'LEGACYREPAIRREFUND', op);
      assert.equal((await state(legacyCancelled)).payment_status, 'refunded');
      assert.deepEqual(await stock(legacyPack), { stock_on_hand: 0, reserved: 0 });
    });

    await t.test('cancelled late credit stays in review with stock untouched and can be refunded exactly once', async () => {
      const p = await pack(), id = await place(p);
      await cancel(id);
      const op = randomUUID();
      assert.equal(await confirm(id, 'CANCELLEDCREDIT001', op), 'review');
      const beforeReplay = await state(id);
      assert.equal(await confirm(id, 'CANCELLEDCREDIT001', op), 'review');
      assert.deepEqual(await state(id), beforeReplay);
      assert.equal(beforeReplay.stage, 'cancelled');
      assert.equal(beforeReplay.inventory_committed, false);
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 0 });
      const refundOp = randomUUID();
      await refund(id, 'CANCELLEDREFUND001', refundOp);
      await refund(id, 'CANCELLEDREFUND001', refundOp);
      assert.equal((await state(id)).payment_status, 'refunded');
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 0 });
      await assert.rejects(() => refund(id, 'DIFFERENTREFUND001', refundOp), /another action/);
      await assert.rejects(() => refund(id, 'CANCELLEDREFUND001'), /Only unshipped/);
    });

    await t.test('quoting the last expired pack releases its hold without admin activity or another placement', async () => {
      const p = await pack(), id = await place(p);
      await expire(id);
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 1 });
      const quoted = (await db.query<{ value: { total: number } }>(
        "select public.elam_upi_quote($1::jsonb,'676504') as value", [lines(p)],
      )).rows[0].value;
      assert.equal(quoted.total, 8500);
      assert.equal((await state(id)).payment_status, 'expired');
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 0 });
      assert.equal((await db.query<{ n: number }>('select public.elam_upi_release_expired() as n')).rows[0].n, 0);
      await place(p);
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 1 });
    });

    await t.test('ordinary paid refunds preserve consumed-stock history and do not invent returned jars', async () => {
      const p = await pack(2), id = await place(p), op = randomUUID();
      assert.equal(await confirm(id, 'NORMALCREDIT001', op), 'paid');
      assert.equal(await confirm(id, 'NORMALCREDIT001', op), 'paid');
      assert.equal((await state(id)).inventory_committed, true);
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 0 });
      await refund(id, 'NORMALREFUND001');
      assert.equal((await state(id)).inventory_committed, true);
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 0 });
    });

    await t.test('an expired non-cancelled credit can be fulfilled after stock is replenished without double consumption', async () => {
      const p = await pack(), id = await place(p);
      await expire(id);
      await db.query('select public.elam_upi_release_expired()');
      await db.query("select public.elam_upi_stock($1,-1,'Market sale',$2,$3)", [p, owner, randomUUID()]);
      assert.equal(await confirm(id, 'LATECREDIT001'), 'review');
      assert.equal((await state(id)).inventory_committed, false);
      await db.query("select public.elam_upi_stock($1,2,'Fresh batch',$2,$3)", [p, owner, randomUUID()]);
      const op = randomUUID();
      assert.equal(await confirm(id, 'LATECREDIT001', op), 'paid');
      assert.equal(await confirm(id, 'LATECREDIT001', op), 'paid');
      assert.equal((await state(id)).inventory_committed, true);
      assert.deepEqual(await stock(p), { stock_on_hand: 1, reserved: 0 });
      const current = await state(id);
      await db.query("select public.elam_upi_set_stage($1,$2,'packing','Packing',null,$3,$4)", [id, current.revision, owner, randomUUID()]);
      assert.equal((await state(id)).stage, 'packing');
    });

    await t.test('payment invariants and privileged function grants prevent bypasses', async () => {
      const p = await pack(), id = await place(p);
      await assert.rejects(() => confirm(id, 'UNAUTHORIZED001', randomUUID(), outsider), /Administrator required/);
      await assert.rejects(() => refund(legacyPaid, 'UNAUTHORIZEDREFUND', randomUUID(), outsider), /Administrator required/);
      await assert.rejects(() => db.query("update public.elam_upi_orders set payment_status='paid',payment_utr='BYPASS001',verified_at=now() where id=$1", [id]), /elam_upi_paid_inventory_check/);
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        await assert.rejects(() => db.query('select public.elam_upi_release_expired()'), /permission denied/);
        await assert.rejects(() => db.query("select public.elam_upi_quote($1::jsonb,'676504')", [lines(p)]), /permission denied/);
        await assert.rejects(() => confirm(id, 'UNAUTHORIZED002'), /permission denied/);
        await db.exec('reset role');
      }
    });
  } finally { await db.close(); }
});
