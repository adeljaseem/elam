import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const outsider = '99999999-9999-4999-8999-999999999999';
const product = '33333333-3333-4333-8333-333333333333';
const smallPack = '22222222-2222-4222-8222-222222222222';
const migrations = new URL('../supabase/migrations/', import.meta.url);
type Lines = { pack: string; quantity: number }[];
type Quote = { subtotal: number; postage: number; total: number };
const lines: Lines = [{ pack: smallPack, quantity: 1 }];
// Deliberately synthetic charges for arithmetic tests; these are not a postal tariff.
const bands = [
  { max_weight_grams: 500, postage_paise: 4000, packing_paise: 1000 },
  { max_weight_grams: 1000, postage_paise: 6000, packing_paise: 2000 },
  { max_weight_grams: 6000, postage_paise: 15000, packing_paise: 4000 },
];

test('draft packed weights and optional delivery bands preserve checkout and existing data', async (t) => {
  const db = await PGlite.create();
  let customer = 0;
  const quote = async (items = lines, pin = '676504') => (await db.query<{ value: Quote }>(
    'select public.elam_upi_quote($1::jsonb,$2) as value', [JSON.stringify(items), pin],
  )).rows[0].value;
  const charge = async (grams: number | null, pin = '676504') => (await db.query<{ value: number }>(
    "select public.elam_delivery_charge($1,'Kerala',$2) as value", [pin, grams],
  )).rows[0].value;
  const saveBands = (rates = bands, limit = 6000, verified: boolean | null = true, actor = owner) => db.query(
    'select public.elam_save_delivery_weight_rates($1::jsonb,$2,$3,$4)', [JSON.stringify(rates), limit, verified, actor],
  );
  const savePack = async (net: number, shipping: number | null, active: boolean, id: string | null = null) => (await db.query<{ value: string }>(
    'select public.elam_save_pack($1,$2,$3,$4,8000,$5,$6) as value', [id, product, net, shipping, active, owner],
  )).rows[0].value;
  const packRow = async (id: string) => (await db.query<{
    shipping_grams: number | null; active: boolean; stock_on_hand: number; reserved: number;
  }>('select shipping_grams,active,stock_on_hand,reserved from public.elam_packs where id=$1', [id])).rows[0];
  const place = async (items: Lines, total: number, operation = randomUUID(), pin = '676504', proof = 'a'.repeat(64)) => {
    const details = { name: 'Delivery Test Customer', phone: '987654' + String(++customer).padStart(4, '0'),
      address1: '10 Fixture Street', city: 'Kodur', state: 'Kerala', email: '' };
    return (await db.query<{ value: { ticket: string } }>(
      "select public.elam_checkout_place($1::jsonb,$2::jsonb,$3,$4,$5,$6,'razorpay','test') as value",
      [JSON.stringify(items), JSON.stringify(details), pin, total, operation, proof],
    )).rows[0].value;
  };
  const orderRow = async (ticket: string) => (await db.query<{ value: Record<string, unknown> }>(
    'select to_jsonb(o) as value from public.elam_upi_orders o where ticket=$1', [ticket],
  )).rows[0].value;
  const deliverySnapshot = async () => (await db.query<{ value: unknown }>(`select jsonb_build_object(
    'region',(select to_jsonb(r) from public.elam_delivery_regions r where state_code='KL'),
    'rates',(select jsonb_agg(to_jsonb(r) order by max_weight_grams) from public.elam_delivery_weight_rates r),
    'zones',(select jsonb_agg(to_jsonb(z) order by pin) from public.elam_delivery_zones z)
  ) as value`)).rows[0].value;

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
    for (const name of (await readdir(migrations)).filter(name => /^\d+.*\.sql$/.test(name) && Number(name.slice(0, 3)) <= 13).sort())
      await db.exec(await readFile(new URL(name, migrations), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec(`update public.elam_business set details='{"open":true}'::jsonb;
      update public.elam_delivery_regions set enabled=true,postage_paise=2500 where state_code='KL';
      insert into public.elam_products(id,handle,name,kind,ingredients,published)
       values('${product}','delivery-fixture','Delivery fixture pickle','plant','Test fruit and spice',true);
      insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active)
       values('${smallPack}','${product}','250 g',250,500,8000,30,true);
      insert into public.elam_delivery_zones(pin,postage_paise,enabled) values('695001',3300,true),('695002',0,false);`);

    const oldOperation = randomUUID();
    const oldOrder = await place(lines, 10500, oldOperation);
    const oldRecord = await orderRow(oldOrder.ticket);
    const originalPack = await packRow(smallPack);
    const migration = await readFile(new URL('014_catalog_delivery.sql', migrations), 'utf8');
    await db.exec(migration);

    await t.test('installing changes no prices, stock, old order totals, flat rates or PIN exceptions', async () => {
      assert.deepEqual(await packRow(smallPack), originalPack);
      assert.deepEqual(await orderRow(oldOrder.ticket), oldRecord);
      assert.deepEqual(await quote(), { subtotal: 8000, postage: 2500, total: 10500 });
      assert.equal(await charge(500, '695001'), 3300);
      await assert.rejects(() => charge(500, '695002'), /temporarily closed/);
      assert.deepEqual((await db.query('select rate_mode,postage_paise,max_weight_grams,enabled from public.elam_delivery_regions')).rows[0],
        { rate_mode: 'flat', postage_paise: 2500, max_weight_grams: 5000, enabled: true });
      assert.equal((await db.query<{ n: number }>('select count(*)::integer as n from public.elam_delivery_weight_rates')).rows[0].n, 0);
    });

    await t.test('unmeasured draft sizes cannot be activated, quoted, or used to change a reserved size', async () => {
      const draft = await savePack(200, null, false);
      assert.deepEqual(await packRow(draft), { shipping_grams: null, active: false, stock_on_hand: 0, reserved: 0 });
      await assert.rejects(() => savePack(200, null, true, draft), /measured packed weight/);
      await assert.rejects(() => db.query('update public.elam_packs set active=true where id=$1', [draft]), /active_shipping_weight/);
      await assert.rejects(() => savePack(200, 199, false, draft), /Invalid pack weight/);
      await assert.rejects(() => savePack(200, 10001, false, draft), /Invalid pack weight/);
      await assert.rejects(() => quote([{ pack: draft, quantity: 1 }]), /sold out/);
      await assert.rejects(() => place([{ pack: draft, quantity: 1 }], 10500), /sold out/);
      await assert.rejects(() => savePack(250, null, false, smallPack), /reserved orders/);
      await savePack(200, 350, true, draft);
      assert.deepEqual(await packRow(draft), { shipping_grams: 350, active: true, stock_on_hand: 0, reserved: 0 });
      await assert.rejects(() => quote([{ pack: draft, quantity: 1 }]), /sold out/);
    });

    await t.test('tariffs cannot be activated without verification, sufficient coverage and a permitted administrator', async () => {
      const before = await deliverySnapshot();
      await assert.rejects(() => saveBands(bands, 6000, false), /Verify the postal/);
      await assert.rejects(() => saveBands(bands, 6000, null), /Verify the postal/);
      await assert.rejects(() => saveBands(bands, 6000, true, outsider), /Administrator required/);
      await assert.rejects(() => saveBands([], 6000), /one to twenty/);
      await assert.rejects(() => saveBands(bands, 6001), /cover the whole/);
      await assert.rejects(() => saveBands([bands[0], bands[0]], 500), /repeated/);
      await assert.rejects(() => saveBands([{ ...bands[0], packing_paise: 1_000_000 }], 500), /Invalid/);
      await assert.rejects(() => saveBands([{ ...bands[0], max_weight_grams: 500.5 }], 500), /Invalid/);
      await assert.rejects(() => db.query('select public.elam_save_delivery_weight_rates($1::jsonb,500,true,$2)',
        ['[{"max_weight_grams":500,"postage_paise":4000}]', owner]), /Invalid/);
      assert.deepEqual(await deliverySnapshot(), before, 'Failed edits leave every rate and mode unchanged.');
    });

    await t.test('public roles cannot access tariff data or configuration RPCs', async () => {
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        try {
          await assert.rejects(() => charge(500), { code: '42501' });
          await assert.rejects(() => saveBands(), { code: '42501' });
          await assert.rejects(() => db.query('select * from public.elam_delivery_weight_rates'), { code: '42501' });
        } finally { await db.exec('reset role'); }
      }
      await db.exec('set role service_role');
      try {
        assert.equal(await charge(500), 2500);
        await assert.rejects(() => db.query("insert into public.elam_delivery_weight_rates values('KL',500,1000,0,now())"), { code: '42501' });
        await saveBands();
      } finally { await db.exec('reset role'); }
    });

    await t.test('bands round upward at exact gross-weight boundaries and include outer packing once', async () => {
      for (const [grams, expected] of [[1, 5000], [500, 5000], [501, 8000], [1000, 8000], [1001, 19000], [6000, 19000]])
        assert.equal(await charge(grams), expected, grams + ' grams');
      for (const grams of [null, 0, -1, 10001]) await assert.rejects(() => charge(grams), /Invalid packed parcel/);
      await assert.rejects(() => charge(6001), /configured weight limit/);
      assert.deepEqual(await quote(), { subtotal: 8000, postage: 5000, total: 13000 });
      assert.deepEqual(await quote([{ pack: smallPack, quantity: 2 }]), { subtotal: 16000, postage: 8000, total: 24000 });
      await assert.rejects(() => quote([{ pack: smallPack, quantity: 11 }]), /Limit each jar/);
    });

    await t.test('mixed sizes quote and place the same combined amount; historical orders still recover at their saved total', async () => {
      const large = await savePack(1000, 1200, true);
      await db.query("select public.elam_upi_stock($1,5,'Fixture capacity',$2,$3)", [large, owner, randomUUID()]);
      const mixed = [{ pack: smallPack, quantity: 2 }, { pack: large, quantity: 1 }];
      const quoted = await quote(mixed);
      assert.deepEqual(quoted, { subtotal: 24000, postage: 19000, total: 43000 });
      const op = randomUUID();
      const placed = await place(mixed, quoted.total, op);
      const saved = await orderRow(placed.ticket);
      assert.equal(saved.subtotal_paise, quoted.subtotal);
      assert.equal(saved.postage_paise, quoted.postage);
      assert.equal(saved.total_paise, quoted.total);
      assert.equal(saved.payment_provider, 'razorpay');
      assert.equal(saved.checkout_proof_hash, 'a'.repeat(64));
      const reserved = await packRow(smallPack);
      assert.equal((await place(mixed, quoted.total, op)).ticket, placed.ticket);
      assert.deepEqual(await packRow(smallPack), reserved, 'Retry must not reserve twice.');
      assert.equal((await place(lines, 10500, oldOperation)).ticket, oldOrder.ticket);
      assert.deepEqual(await orderRow(oldOrder.ticket), oldRecord);
      const fiveKg = await savePack(5000, 5800, true);
      await db.query("select public.elam_upi_stock($1,2,'Fixture capacity',$2,$3)", [fiveKg, owner, randomUUID()]);
      assert.equal((await quote([{ pack: fiveKg, quantity: 1 }])).postage, 19000);
      await assert.rejects(() => quote([{ pack: fiveKg, quantity: 1 }, { pack: smallPack, quantity: 1 }]), /configured weight/);
    });

    await t.test('made-to-order quantities are finite cooking capacity, released on expiry and consumed after payment', async () => {
      const madeProduct = randomUUID(), madePack = randomUUID();
      await db.query("insert into public.elam_products(id,handle,name,kind,ingredients,preparation,published) values($1,$2,'Made-to-order fixture','plant','Fixture ingredients','to_order',true)",
        [madeProduct, 'made-' + madeProduct]);
      await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,active) values($1,$2,'500 g',500,700,8000,true)",
        [madePack, madeProduct]);
      const madeLines = [{ pack: madePack, quantity: 1 }];
      await assert.rejects(() => quote(madeLines), /sold out/);
      await db.query("select public.elam_upi_stock($1,2,'Confirmed fixture cooking slots',$2,$3)", [madePack, owner, randomUUID()]);
      const held = await place(madeLines, (await quote(madeLines)).total);
      assert.deepEqual(await packRow(madePack), { shipping_grams: 700, active: true, stock_on_hand: 2, reserved: 1 });
      await assert.rejects(() => quote([{ pack: madePack, quantity: 2 }]), /sold out/);
      await db.query("update public.elam_upi_orders set expires_at=now()-interval '1 minute' where ticket=$1", [held.ticket]);
      await db.query('select public.elam_upi_release_expired()');
      assert.equal((await packRow(madePack)).reserved, 0);
      const twoSlots = [{ pack: madePack, quantity: 2 }];
      const reviewed = await quote(twoSlots);
      const details = { name: 'Cooking Capacity Test', phone: '987654' + String(++customer).padStart(4, '0'),
        address1: '10 Fixture Street', city: 'Kodur', state: 'Kerala' };
      const paid = (await db.query<{ value: { ticket: string } }>(
        "select public.elam_checkout_place($1::jsonb,$2::jsonb,'676504',$3,$4,$5,'manual_upi',null) as value",
        [JSON.stringify(twoSlots), JSON.stringify(details), reviewed.total, randomUUID(), 'b'.repeat(64)],
      )).rows[0].value;
      const order = await orderRow(paid.ticket);
      assert.equal((await db.query<{ preparation: string }>('select preparation from public.elam_upi_lines where order_id=$1', [order.id])).rows[0].preparation, 'to_order');
      await db.query("select public.elam_upi_confirm($1,'FIXTURE-COOKING-PAID',$2,$3)", [order.id, owner, randomUUID()]);
      assert.deepEqual(await packRow(madePack), { shipping_grams: 700, active: true, stock_on_hand: 0, reserved: 0 });
      await assert.rejects(() => quote(madeLines), /sold out/);
    });

    await t.test('PIN closures and complete PIN charges retain precedence over weight bands', async () => {
      assert.equal(await charge(6000, '695001'), 3300);
      const quoted = await quote(lines, '695001');
      const placed = await place(lines, quoted.total, randomUUID(), '695001');
      assert.equal((await orderRow(placed.ticket)).postage_paise, 3300);
      await assert.rejects(() => quote(lines, '695002'), /temporarily closed/);
      await assert.rejects(() => place(lines, 13000, randomUUID(), '695002'), /temporarily closed/);
      await assert.rejects(() => charge(500, '673310'), /listed Kerala/);
      await assert.rejects(() => db.query("select public.elam_delivery_charge('676504','Karnataka',500)"), /listed Kerala/);
      await db.exec("update public.elam_delivery_regions set enabled=false where state_code='KL'");
      await assert.rejects(() => quote(), /currently closed/);
      await assert.rejects(() => place(lines, 13000), /currently closed/);
      await db.exec("update public.elam_delivery_regions set enabled=true where state_code='KL'");
    });

    await t.test('a changed tariff rejects the earlier quote without reserving stock; retry retirement still fences placement', async () => {
      const previous = await quote();
      const stock = await packRow(smallPack);
      await saveBands(bands.map(rate => ({ ...rate, packing_paise: rate.packing_paise + 100 })));
      await assert.rejects(() => place(lines, previous.total), /total changed/);
      assert.deepEqual(await packRow(smallPack), stock);
      const current = await quote();
      assert.equal(current.total, previous.total + 100);
      const op = randomUUID();
      await db.query('select public.elam_checkout_retire($1,$2)', [op, 'a'.repeat(64)]);
      await assert.rejects(() => place(lines, current.total, op), /checkout was closed/);
      assert.deepEqual(await packRow(smallPack), stock);
    });

    await t.test('unreviewed bands fail closed, returning to flat is explicit, and repeating the migration retains configuration', async () => {
      await db.exec("update public.elam_delivery_weight_rates set reviewed_at=null where max_weight_grams=500");
      await assert.rejects(() => quote(), /need review/);
      await assert.rejects(() => place(lines, 13100), /need review/);
      await db.exec("update public.elam_delivery_regions set rate_mode='flat' where state_code='KL'");
      assert.equal((await quote()).postage, 2500);
      await saveBands();
      const settings = await deliverySnapshot();
      const pack = await packRow(smallPack);
      await db.exec(migration);
      assert.deepEqual(await deliverySnapshot(), settings);
      assert.deepEqual(await packRow(smallPack), pack);
      assert.deepEqual(await orderRow(oldOrder.ticket), oldRecord);
      assert.deepEqual(await quote(), { subtotal: 8000, postage: 5000, total: 13000 });
    });
  } finally { await db.close(); }
});
