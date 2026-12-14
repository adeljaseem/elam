import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const product = '33333333-3333-4333-8333-333333333333';
const pack = '22222222-2222-4222-8222-222222222222';
const lines = JSON.stringify([{ pack, quantity: 1 }]);
const details = JSON.stringify({ name: 'Upgrade Test Customer', phone: '9876543210', email: '',
  address1: '10 Fixture Street', address2: '', city: 'Kodur', state: 'Kerala' });
const proof = 'a'.repeat(64);
const migrationsUrl = new URL('../supabase/migrations/', import.meta.url);
const upgradeUrl = new URL('../supabase/upgrade-to-2.5.2.sql', import.meta.url);

async function fixture(through: number) {
  const db = await PGlite.create();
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
      insert into auth.users values('${owner}');`);
    const names = (await readdir(migrationsUrl)).filter(n => /^\d+.*\.sql$/.test(n) && Number(n.slice(0, 3)) <= through).sort();
    for (const name of names) await db.exec(await readFile(new URL(name, migrationsUrl), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec(`update public.elam_business set details='{"open":true,"footerCredit":"Saved family business"}'::jsonb;
      update public.elam_delivery_regions set enabled=true,postage_paise=2000 where state_code='KL';
      insert into public.elam_products(id,handle,name,kind,ingredients,published)
       values('${product}','upgrade-fixture','Upgrade fixture pickle','plant','Fruit, spice',true);
      insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active)
       values('${pack}','${product}','200 g',200,400,8000,30,true);
      create table public.unrelated_business_data(id integer primary key,note text);
      insert into public.unrelated_business_data values(1,'Do not modify');`);
    return db;
  } catch (error) { await db.close(); throw error; }
}

async function asService<T>(db: PGlite, run: () => Promise<T>) {
  await db.exec('set role service_role');
  try { return await run(); } finally { await db.exec('reset role'); }
}

async function oldOrder(db: PGlite, paid = false) {
  return asService(db, async () => {
    const operation = randomUUID();
    const result = (await db.query<{ value: { ticket: string } }>(
      "select public.elam_upi_place($1::jsonb,$2::jsonb,'673642',10000,$3) as value",
      [lines, details, operation],
    )).rows[0].value;
    const order = (await db.query<{ id: string; ticket: string; client_operation: string }>(
      'select id,ticket,client_operation from public.elam_upi_orders where ticket=$1', [result.ticket],
    )).rows[0];
    if (paid) await db.query('select public.elam_upi_confirm($1,$2,$3,$4)',
      [order.id, 'BANK-' + operation, owner, randomUUID()]);
    return order;
  });
}

async function snapshot(db: PGlite) {
  return (await db.query<{ value: unknown }>(`select jsonb_build_object(
    'orders',(select jsonb_agg(to_jsonb(o) order by o.id) from public.elam_upi_orders o),
    'lines',(select jsonb_agg(to_jsonb(l) order by l.order_id,l.pack_id) from public.elam_upi_lines l),
    'events',(select jsonb_agg(to_jsonb(e) order by e.id) from public.elam_upi_events e),
    'products',(select jsonb_agg(to_jsonb(p) order by p.id) from public.elam_products p),
    'packs',(select jsonb_agg(to_jsonb(p) order by p.id) from public.elam_packs p),
    'business',(select details from public.elam_business where singleton),
    'unrelated',(select jsonb_agg(to_jsonb(u) order by u.id) from public.unrelated_business_data u)
  ) as value`)).rows[0].value;
}

test('database helper upgrades supported checkpoints without losing orders, stock, proof identity or service-role protections', async (t) => {
  const upgrade = await readFile(upgradeUrl, 'utf8');
  for (const through of [8, 9, 10, 11, 12, 13]) {
    await t.test('complete migrations through ' + through, async () => {
      const db = await fixture(through);
      try {
        const pending = await oldOrder(db);
        const paid = await oldOrder(db, true);
        const before = (await db.query<{ value: Record<string, unknown> }>(
          'select to_jsonb(o) as value from public.elam_upi_orders o where id=$1', [pending.id],
        )).rows[0].value;
        const stock = (await db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [pack])).rows;

        if (through < 10) {
          // Reproduce the reported shape: the legacy quote works, then the new
          // recovery SELECT fails before a Razorpay order is ever requested.
          const quote = await asService(db, async () => (await db.query<{ value: { total: number } }>(
            "select public.elam_upi_quote($1::jsonb,'673642') as value", [lines],
          )).rows[0].value);
          assert.equal(quote.total, 10000);
          await assert.rejects(() => asService(db, () => db.query(
            'select ticket,checkout_proof_hash from public.elam_upi_orders where client_operation=$1', [pending.client_operation],
          )), { code: '42703' });
          assert.equal((await db.query<{ exists: boolean }>(
            "select to_regprocedure('public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)') is not null as exists",
          )).rows[0].exists, false);
        }

        await db.exec(upgrade);
        const after = (await db.query<{ value: Record<string, unknown> }>(
          'select to_jsonb(o) as value from public.elam_upi_orders o where id=$1', [pending.id],
        )).rows[0].value;
        for (const [key, value] of Object.entries(before)) assert.deepEqual(after[key], value, 'Original order field preserved: ' + key);
        assert.equal(after.payment_provider, 'manual_upi');
        assert.equal(after.checkout_proof_hash, null);
        assert.deepEqual((await db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [pack])).rows, stock);
        assert.equal((await db.query<{ committed: boolean }>(
          'select inventory_committed as committed from public.elam_upi_orders where id=$1', [paid.id],
        )).rows[0].committed, true);
        assert.equal((await db.query<{ note: string }>('select note from public.unrelated_business_data')).rows[0].note, 'Do not modify');

        const operation = randomUUID();
        const place = () => asService(db, async () => (await db.query<{ value: { ticket: string } }>(
          "select public.elam_checkout_place($1::jsonb,$2::jsonb,'673642',10000,$3,$4,'razorpay','test') as value",
          [lines, details, operation, proof],
        )).rows[0].value);
        const first = await place();
        assert.equal((await place()).ticket, first.ticket);
        assert.equal((await db.query<{ count: number }>(
          'select count(*)::integer as count from public.elam_upi_orders where client_operation=$1', [operation],
        )).rows[0].count, 1);
        assert.deepEqual((await db.query('select payment_provider,gateway_mode,checkout_proof_hash from public.elam_upi_orders where ticket=$1', [first.ticket])).rows[0],
          { payment_provider: 'razorpay', gateway_mode: 'test', checkout_proof_hash: proof });
        for (const role of ['anon', 'authenticated']) {
          assert.equal((await db.query<{ allowed: boolean }>(
            "select has_function_privilege($1,'public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)','EXECUTE') as allowed", [role],
          )).rows[0].allowed, false);
        }

        const settled = await snapshot(db);
        await db.exec(upgrade);
        assert.deepEqual(await snapshot(db), settled, 'Repeating a completed upgrade must not rewrite data or inventory.');
      } finally { await db.close(); }
    });
  }
});

test('retiring an uncertain checkout recovers a committed order or fences all later creation for that operation', async (t) => {
  const db = await fixture(13);
  const retire = (operation: string, hash = proof) => asService(db, async () => (await db.query<{
    value: { retired: boolean; ticket?: string };
  }>('select public.elam_checkout_retire($1,$2) as value', [operation, hash])).rows[0].value);
  const place = (operation: string, hash = proof) => asService(db, async () => (await db.query<{
    value: { ticket: string };
  }>("select public.elam_checkout_place($1::jsonb,$2::jsonb,'673642',10000,$3,$4,'razorpay','test') as value",
    [lines, details, operation, hash])).rows[0].value);
  try {
    await t.test('retirement wins: idempotent fence rejects a delayed placement without reserving stock', async () => {
      const operation = randomUUID();
      const before = await snapshot(db);
      assert.deepEqual(await retire(operation), { retired: true });
      assert.deepEqual(await retire(operation, proof.toUpperCase()), { retired: true });
      await assert.rejects(() => place(operation), /This checkout was closed/);
      assert.deepEqual(await snapshot(db), before);
      assert.equal((await db.query<{ count: number }>(
        'select count(*)::integer as count from public.elam_checkout_retired where client_operation=$1', [operation],
      )).rows[0].count, 1);
      await assert.rejects(() => retire(operation, 'b'.repeat(64)), /proof did not match/);
      await assert.rejects(() => place(operation, 'b'.repeat(64)), /proof did not match/);
      assert.deepEqual(await snapshot(db), before);
    });
    await t.test('placement wins: recover the original ticket instead of retiring or duplicating its order', async () => {
      const operation = randomUUID();
      const order = await place(operation);
      const before = await snapshot(db);
      assert.deepEqual(await retire(operation), { retired: false, ticket: order.ticket });
      assert.deepEqual(await retire(operation), { retired: false, ticket: order.ticket });
      assert.equal((await place(operation)).ticket, order.ticket);
      await assert.rejects(() => retire(operation, 'b'.repeat(64)), /proof did not match/);
      assert.deepEqual(await snapshot(db), before);
      assert.equal((await db.query<{ count: number }>(
        'select count(*)::integer as count from public.elam_checkout_retired where client_operation=$1', [operation],
      )).rows[0].count, 0);
    });
    await t.test('public callers cannot retire or inspect private checkout operations', async () => {
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        try {
          await assert.rejects(() => db.query('select public.elam_checkout_retire($1,$2)', [randomUUID(), proof]), { code: '42501' });
          await assert.rejects(() => db.query('select * from public.elam_checkout_retired'), { code: '42501' });
        } finally { await db.exec('reset role'); }
      }
    });
  } finally { await db.close(); }
});

test('upgrade helper refuses partial or customised schemas and rolls back without applying later migrations', async (t) => {
  const upgrade = await readFile(upgradeUrl, 'utf8');
  for (const variant of ['partial-column', 'changed-function', 'extra-overload', 'weakened-nullability', 'unsafe-grant'] as const) {
    await t.test(variant, async () => {
      const db = await fixture(variant === 'unsafe-grant' ? 12 : 8);
      try {
        await oldOrder(db);
        if (variant === 'partial-column') await db.exec('alter table public.elam_upi_orders add column inventory_committed boolean not null default false');
        if (variant === 'changed-function') await db.exec("create or replace function public.elam_session_ready() returns boolean language sql stable security definer set search_path='' as $$select false$$");
        if (variant === 'extra-overload') await db.exec('create function public.elam_checkout_place(p_op uuid) returns jsonb language sql as $$select null::jsonb$$');
        if (variant === 'weakened-nullability') await db.exec('alter table public.elam_upi_orders alter column customer_name drop not null');
        if (variant === 'unsafe-grant') await db.exec('grant execute on function public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) to anon');
        const before = await snapshot(db);
        await assert.rejects(() => db.exec(upgrade), variant === 'unsafe-grant' ? /RPC privileges differ/ : /not a complete supported/);
        await db.exec('rollback');
        assert.deepEqual(await snapshot(db), before);
        if (variant !== 'unsafe-grant') assert.equal((await db.query<{ absent: boolean }>(
          "select to_regclass('public.elam_razorpay_inbox') is null as absent",
        )).rows[0].absent, true);
      } finally { await db.close(); }
    });
  }
});
