import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const migrationsUrl = new URL('../supabase/migrations/', import.meta.url);
const catalogueSql = await readFile(new URL('../supabase/seeds/20261215_launch_catalogue.sql', import.meta.url), 'utf8');
const deliverySql = await readFile(new URL('../supabase/seeds/20261215_delivery_rates.sql', import.meta.url), 'utf8');
type ProductPlan = {
  handle: string; name: string; category: string; kind: string; description: string;
  ingredients: string; allergens: string; species: string; pricing_tentative: boolean;
  packs: { net_grams: number; price_paise: number }[];
};
const plan = JSON.parse(await readFile(new URL('../docs/catalogue/launch-catalogue-data.json', import.meta.url), 'utf8')) as {
  import_key: string; products: ProductPlan[];
  delivery: { bands: { max_weight_grams: number; postal_including_gst_paise: number; customer_charge_paise: number }[] };
};
const migrationFiles = (await readdir(migrationsUrl)).filter(name => /^\d+.*\.sql$/.test(name)).sort();
const migrationSql = await Promise.all(migrationFiles.map(async name => ({
  version: Number(name.slice(0, 3)), sql: await readFile(new URL(name, migrationsUrl), 'utf8'),
})));
type Row = Record<string, any>;

async function migrate(db: PGlite, from: number, through: number) {
  for (const migration of migrationSql.filter(item => item.version >= from && item.version <= through)) await db.exec(migration.sql);
}
async function fixture(through = 14) {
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
    await migrate(db, 1, through);
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    return db;
  } catch (error) { await db.close(); throw error; }
}
async function row(db: PGlite, table: 'elam_products' | 'elam_packs', id: string): Promise<Row> {
  return (await db.query<{ value: Row }>('select to_jsonb(t) as value from public.' + table + ' t where id=$1', [id])).rows[0].value;
}
async function catalogueSnapshot(db: PGlite) {
  return (await db.query<{ value: unknown }>(`select jsonb_build_object(
    'products',(select jsonb_agg(to_jsonb(p) order by id) from public.elam_products p),
    'packs',(select jsonb_agg(to_jsonb(p) order by id) from public.elam_packs p),
    'photos',(select jsonb_agg(to_jsonb(p) order by id) from public.elam_product_photos p),
    'stock_moves',(select jsonb_agg(to_jsonb(s) order by id) from public.elam_stock_moves s),
    'orders',(select jsonb_agg(to_jsonb(o) order by id) from public.elam_upi_orders o),
    'lines',(select jsonb_agg(to_jsonb(l) order by id) from public.elam_upi_lines l),
    'events',(select jsonb_agg(to_jsonb(e) order by id) from public.elam_upi_events e),
    'business',(select details from public.elam_business where singleton),
    'regions',(select jsonb_agg(to_jsonb(r) order by state_code) from public.elam_delivery_regions r),
    'rates',(select jsonb_agg(to_jsonb(r) order by state_code,max_weight_grams) from public.elam_delivery_weight_rates r),
    'zones',(select jsonb_agg(to_jsonb(z) order by pin) from public.elam_delivery_zones z)
  ) as value`)).rows[0].value;
}
async function operationalSnapshot(db: PGlite) {
  return (await db.query<{ value: unknown }>(`select jsonb_build_object(
    'photos',(select jsonb_agg(to_jsonb(p) order by id) from public.elam_product_photos p),
    'stock_moves',(select jsonb_agg(to_jsonb(s) order by id) from public.elam_stock_moves s),
    'orders',(select jsonb_agg(to_jsonb(o) order by id) from public.elam_upi_orders o),
    'lines',(select jsonb_agg(to_jsonb(l) order by id) from public.elam_upi_lines l),
    'events',(select jsonb_agg(to_jsonb(e) order by id) from public.elam_upi_events e)
  ) as value`)).rows[0].value;
}
async function receipt(db: PGlite) {
  return (await db.query<{ value: Row }>('select to_jsonb(r) as value from public.elam_catalog_import_runs r where import_key=$1', [plan.import_key])).rows[0].value;
}
function price(handle: string, grams: number) {
  const value = plan.products.find(product => product.handle === handle)?.packs.find(pack => pack.net_grams === grams)?.price_paise;
  assert.ok(value, 'The approved plan contains ' + handle + ' ' + grams + ' g');
  return value;
}
async function product(db: PGlite, handle: string, options: { kind?: string; published?: boolean; ingredients?: string } = {}) {
  const id = randomUUID();
  await db.query(`insert into public.elam_products(id,handle,name,kind,description,ingredients,allergens,storage,storage_after,shelf_life,label_details,label_version,published)
    values($1,$2,$3,$4,'Existing merchant description',$5,'Existing allergen statement','Existing storage instruction',
      'Existing opened-storage instruction','Existing shelf-life statement','Existing label details','Existing label reference',$6)`,
  [id, handle, 'Existing ' + handle, options.kind ?? 'plant', options.ingredients ?? 'Existing merchant recipe', options.published ?? false]);
  return id;
}
async function pack(db: PGlite, productId: string, grams: number, paise: number, options: {
  active?: boolean; stock?: number; name?: string;
} = {}) {
  const id = randomUUID();
  await db.query(`insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active)
    values($1,$2,$3,$4,$5,$6,$7,$8)`,
  [id, productId, options.name ?? grams + ' g', grams, grams + 200, paise, options.stock ?? 10, options.active ?? true]);
  return id;
}
let customer = 0;
async function place(db: PGlite, lines: { pack: string; quantity: number }[], total: number) {
  const details = { name: 'Catalog Import Test', phone: '987654' + String(++customer).padStart(4, '0'),
    address1: '10 Fixture Street', city: 'Kodur', state: 'Kerala' };
  const operation = randomUUID();
  const value = (await db.query<{ value: { ticket: string } }>(
    "select public.elam_checkout_place($1::jsonb,$2::jsonb,'676504',$3,$4,$5,'manual_upi',null) as value",
    [JSON.stringify(lines), JSON.stringify(details), total, operation, 'a'.repeat(64)],
  )).rows[0].value;
  const saved = (await db.query<{ id: string; ticket: string }>('select id,ticket from public.elam_upi_orders where ticket=$1', [value.ticket])).rows[0];
  return { ...saved, operation };
}
async function quote(db: PGlite, packId: string) {
  return (await db.query<{ value: { subtotal: number; postage: number; total: number } }>(
    "select public.elam_upi_quote($1::jsonb,'676504') as value", [JSON.stringify([{ pack: packId, quantity: 1 }])],
  )).rows[0].value;
}

test('fresh launch import creates the complete draft catalogue and a private one-time receipt', async (t) => {
  const db = await fixture();
  try {
    const settingsBefore = (await db.query('select * from public.elam_delivery_regions')).rows;
    const businessBefore = (await db.query('select * from public.elam_business')).rows;
    await db.exec(catalogueSql);
    const products = (await db.query<Row>('select * from public.elam_products order by handle')).rows;
    const packs = (await db.query<Row>('select p.handle,v.* from public.elam_packs v join public.elam_products p on p.id=v.product_id order by p.handle,v.net_grams')).rows;

    await t.test('twelve products contain exactly the 36 approved sizes, without stock or guessed packed weights', async () => {
      assert.equal(products.length, 12);
      assert.equal(packs.length, 36);
      assert.deepEqual(products.map(item => item.handle), plan.products.map(item => item.handle).sort());
      for (const expected of plan.products) {
        const actual = products.find(item => item.handle === expected.handle)!;
        assert.equal(actual.name, expected.name);
        assert.equal(actual.kind, expected.kind);
        assert.equal(actual.category, expected.category);
        assert.equal(actual.preparation, 'to_order');
        assert.equal(actual.published, false);
        assert.equal(actual.ingredients, expected.ingredients);
        assert.equal(actual.allergens, expected.allergens);
        assert.equal(actual.species, expected.species);
        for (const key of ['storage', 'storage_after', 'shelf_life', 'lead_time', 'dietary', 'label_details', 'label_version'])
          assert.equal(actual[key], '', expected.handle + ' has no invented ' + key);
        const sizes = packs.filter(item => item.handle === expected.handle);
        assert.deepEqual(sizes.map(item => item.net_grams), [200, 500, 1000]);
        for (const size of sizes) {
          assert.equal(size.price_paise, price(expected.handle, size.net_grams));
          assert.equal(size.shipping_grams, null);
          assert.equal(size.stock_on_hand, 0);
          assert.equal(size.reserved, 0);
          assert.equal(size.active, false);
          assert.equal(size.deleted_at, null);
        }
      }
      const brines = products.filter(item => item.category === 'In Brine');
      assert.equal(brines.length, 2);
      assert.ok(brines.every(item => item.ingredients === '' && item.allergens === '' && item.shelf_life === '' && !item.published));
      assert.deepEqual((await db.query('select * from public.elam_delivery_regions')).rows, settingsBefore);
      assert.deepEqual((await db.query('select * from public.elam_business')).rows, businessBefore);
      assert.deepEqual((await db.query('select count(*)::integer as n from public.elam_product_photos')).rows[0], { n: 0 });
      assert.deepEqual((await db.query('select count(*)::integer as n from public.elam_stock_moves')).rows[0], { n: 0 });
      assert.deepEqual((await db.query('select count(*)::integer as n from public.elam_upi_orders')).rows[0], { n: 0 });
    });

    await t.test('draft rows remain unsellable even when the fixture shop is otherwise open', async () => {
      await db.exec("update public.elam_business set details='{\"open\":true}'::jsonb; update public.elam_delivery_regions set enabled=true,postage_paise=2500 where state_code='KL'");
      await assert.rejects(() => quote(db, packs[0].id), /sold out/);
      await assert.rejects(() => db.query('update public.elam_packs set active=true where id=$1', [packs[0].id]), /active_shipping_weight/);
      const brine = products.find(item => item.handle === 'mango-brine')!;
      await assert.rejects(() => db.query('update public.elam_products set published=true where id=$1', [brine.id]), /sale_information/);
    });

    await t.test('import receipts have RLS and cannot be read or modified by public users', async () => {
      assert.equal((await db.query<{ enabled: boolean }>("select relrowsecurity as enabled from pg_class where oid='public.elam_catalog_import_runs'::regclass")).rows[0].enabled, true);
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        try {
          await assert.rejects(() => db.query('select * from public.elam_catalog_import_runs'), { code: '42501' });
          await assert.rejects(() => db.query('delete from public.elam_catalog_import_runs'), { code: '42501' });
        } finally { await db.exec('reset role'); }
      }
      await db.exec('set role service_role');
      try {
        assert.equal((await receipt(db)).import_key, plan.import_key);
        await assert.rejects(() => db.query('delete from public.elam_catalog_import_runs'), { code: '42501' });
      } finally { await db.exec('reset role'); }
    });

    await t.test('rerunning the import preserves later owner changes to price, capacity, preparation and publication', async () => {
      const mixed = products.find(item => item.handle === 'mixed-pickle')!;
      const chosen = packs.find(item => item.handle === 'mixed-pickle' && item.net_grams === 200)!;
      await db.query("update public.elam_products set name='Owner renamed pickle',ingredients='Owner revised recipe',preparation='ready',published=true,updated_at=now() where id=$1", [mixed.id]);
      await db.query('select public.elam_save_pack($1,$2,200,400,17700,true,$3)', [chosen.id, mixed.id, owner]);
      await db.query("select public.elam_upi_stock($1,3,'Owner confirmed cooking slots',$2,$3)", [chosen.id, owner, randomUUID()]);
      const before = await catalogueSnapshot(db), receiptBefore = await receipt(db);
      await db.exec(catalogueSql);
      assert.deepEqual(await catalogueSnapshot(db), before);
      assert.deepEqual(await receipt(db), receiptBefore);
      assert.equal((await db.query<{ n: number }>('select count(*)::integer as n from public.elam_catalog_import_runs')).rows[0].n, 1);
    });
  } finally { await db.close(); }
});

test('first import updates authorized live prices while preserving old orders and the provisional Dates exception', async (t) => {
  const db = await fixture();
  try {
    await db.exec("update public.elam_business set details='{\"open\":true}'::jsonb; update public.elam_delivery_regions set enabled=true,postage_paise=2500 where state_code='KL'");
    const mixed = await product(db, 'mixed-pickle', { published: true });
    const target = new Map<number, string>();
    for (const [grams, paise] of [[200, 9000], [500, 12000], [1000, 20000]]) target.set(grams, await pack(db, mixed, grams, paise));
    const legacy = await pack(db, mixed, 250, 8800);
    const dates = await product(db, 'dates-pickle', { published: true });
    const dates200 = await pack(db, dates, 200, 19900), dates500 = await pack(db, dates, 500, 49900, { active: false });
    const mango = await product(db, 'mango-pickle', { published: true });
    const deletedPack = await pack(db, mango, 500, 15000);
    const unrelated = await product(db, 'owner-special', { published: true });
    const unrelatedPack = await pack(db, unrelated, 200, 12300);
    await db.query("insert into public.elam_product_photos(product_id,path,alt,is_label_photo) values($1,'fixture/existing-label.webp','Existing real label photograph',true)", [mixed]);
    await db.query("select public.elam_upi_stock($1,2,'Existing owner stock record',$2,$3)", [target.get(200), owner, randomUUID()]);
    const oldOrder = await place(db, [{ pack: target.get(200)!, quantity: 2 }, { pack: legacy, quantity: 1 }], 29300);
    const deletedOrder = await place(db, [{ pack: deletedPack, quantity: 1 }], 17500);
    await db.query('select public.elam_delete_pack($1,$2,$3)', [deletedPack, mango, owner]);
    const beforeProducts = new Map<string, Row>();
    for (const id of [mixed, dates, mango, unrelated]) beforeProducts.set(id, await row(db, 'elam_products', id));
    const beforePacks = new Map<string, Row>();
    for (const id of [...target.values(), legacy, dates200, dates500, deletedPack, unrelatedPack]) beforePacks.set(id, await row(db, 'elam_packs', id));
    const operationsBefore = await operationalSnapshot(db);
    await db.exec(catalogueSql);

    await t.test('matching target sizes receive approved prices once without replacing their identity or inventory', async () => {
      for (const [grams, id] of target) assert.deepEqual(await row(db, 'elam_packs', id), {
        ...beforePacks.get(id), price_paise: price('mixed-pickle', grams),
      });
      const liveProduct = await row(db, 'elam_products', mixed), original = beforeProducts.get(mixed)!;
      assert.equal(liveProduct.preparation, 'to_order');
      assert.deepEqual({ ...liveProduct, preparation: original.preparation, updated_at: original.updated_at }, original);
      assert.deepEqual(await row(db, 'elam_packs', legacy), { ...beforePacks.get(legacy), active: false });
      assert.deepEqual(await row(db, 'elam_products', unrelated), beforeProducts.get(unrelated));
      assert.deepEqual(await row(db, 'elam_packs', unrelatedPack), beforePacks.get(unrelatedPack));
      assert.deepEqual(await operationalSnapshot(db), operationsBefore);
      assert.equal((await quote(db, target.get(200)!)).subtotal, price('mixed-pickle', 200));
    });

    await t.test('existing Dates prices and availability survive; only missing Dates sizes use draft provisional prices', async () => {
      assert.equal(plan.products.find(item => item.handle === 'dates-pickle')?.pricing_tentative, true);
      assert.deepEqual(await row(db, 'elam_packs', dates200), beforePacks.get(dates200));
      assert.deepEqual(await row(db, 'elam_packs', dates500), beforePacks.get(dates500));
      assert.equal((await row(db, 'elam_products', dates)).published, true);
      assert.equal((await quote(db, dates200)).subtotal, 19900);
      const newDateSize = (await db.query<Row>('select * from public.elam_packs where product_id=$1 and net_grams=1000 and deleted_at is null', [dates])).rows[0];
      assert.equal(newDateSize.price_paise, price('dates-pickle', 1000));
      assert.equal(newDateSize.active, false);
      assert.equal(newDateSize.shipping_grams, null);
      assert.equal(newDateSize.stock_on_hand, 0);
      const saved = await receipt(db);
      assert.equal(saved.details.packs.find((item: Row) => item.id === dates200).price_updated, false);
      assert.equal(saved.details.packs.find((item: Row) => item.id === target.get(200)).price_updated, true);
      assert.equal(saved.details.hidden_legacy_sizes.find((item: Row) => item.id === legacy).before.active, true);
    });

    await t.test('an archived size keeps its order identity; its new target size gets a distinct empty draft', async () => {
      assert.deepEqual(await row(db, 'elam_packs', deletedPack), beforePacks.get(deletedPack));
      const replacement = (await db.query<Row>('select * from public.elam_packs where product_id=$1 and net_grams=500 and deleted_at is null', [mango])).rows[0];
      assert.notEqual(replacement.id, deletedPack);
      assert.equal(replacement.price_paise, price('mango-pickle', 500));
      assert.equal(replacement.shipping_grams, null);
      assert.equal(replacement.active, false);
      assert.equal(replacement.stock_on_hand, 0);
      assert.equal(replacement.reserved, 0);
      assert.equal((await row(db, 'elam_products', mango)).published, beforeProducts.get(mango)!.published);
      assert.equal((await db.query<Row>('select pack_id,unit_paise,preparation from public.elam_upi_lines where order_id=$1', [deletedOrder.id])).rows[0].pack_id, deletedPack);
    });

    await t.test('reserved pre-import orders settle at their original prices despite changed and hidden catalog entries', async () => {
      const originalLines = (await db.query<Row>('select pack_id,quantity,unit_paise,preparation from public.elam_upi_lines where order_id=$1 order by pack_id', [oldOrder.id])).rows;
      assert.ok(originalLines.every(line => line.preparation === 'ready'));
      assert.equal(originalLines.find(line => line.pack_id === target.get(200))!.unit_paise, 9000);
      await db.query("select public.elam_upi_confirm($1,'IMPORT-OLD-PAID',$2,$3)", [oldOrder.id, owner, randomUUID()]);
      await db.query("select public.elam_upi_confirm($1,'IMPORT-DELETED-PAID',$2,$3)", [deletedOrder.id, owner, randomUUID()]);
      assert.deepEqual((await db.query<Row>('select pack_id,quantity,unit_paise,preparation from public.elam_upi_lines where order_id=$1 order by pack_id', [oldOrder.id])).rows, originalLines);
      assert.deepEqual((await db.query<Row>('select total_paise,payment_status from public.elam_upi_orders where id=$1', [oldOrder.id])).rows[0],
        { total_paise: 29300, payment_status: 'paid' });
      assert.equal((await row(db, 'elam_packs', target.get(200)!)).stock_on_hand, beforePacks.get(target.get(200)!)!.stock_on_hand - 2);
      assert.equal((await row(db, 'elam_packs', legacy)).reserved, 0);
      assert.equal((await row(db, 'elam_packs', deletedPack)).reserved, 0);
      const before = await catalogueSnapshot(db);
      await db.exec(catalogueSql);
      assert.deepEqual(await catalogueSnapshot(db), before);
    });
  } finally { await db.close(); }
});

test('catalogue collisions abort the entire import instead of reviving or merging existing records', async (t) => {
  for (const variant of ['archived-product', 'different-kind', 'duplicate-weight', 'conflicted-weight'] as const) {
    await t.test(variant, async () => {
      const legacy = variant === 'duplicate-weight' || variant === 'conflicted-weight';
      const db = await fixture(legacy ? 6 : 14);
      try {
        // Use the last input product so earlier creations must also roll back.
        const id = await product(db, 'dates-pickle', { kind: variant === 'different-kind' ? 'fish' : 'plant' });
        if (variant === 'archived-product') await db.query('update public.elam_products set deleted_at=now() where id=$1', [id]);
        if (legacy) {
          await pack(db, id, 500, 25000, { name: 'Legacy first 500 g' });
          const second = await pack(db, id, 500, 27000, { name: 'Legacy other 500 g' });
          await migrate(db, 7, 14);
          if (variant === 'conflicted-weight') await db.query('select public.elam_delete_pack($1,$2,$3)', [second, id, owner]);
        }
        const before = await catalogueSnapshot(db);
        await assert.rejects(() => db.exec(catalogueSql), legacy ? /duplicate|conflicting/ : /archived product or a different product type/);
        await db.exec('rollback');
        assert.deepEqual(await catalogueSnapshot(db), before);
        assert.equal((await db.query<{ absent: boolean }>("select to_regclass('public.elam_catalog_import_runs') is null as absent")).rows[0].absent, true);
      } finally { await db.close(); }
    });
  }
});

test('suggested delivery rates stay unreviewed until explicit activation and never overwrite an existing profile', async () => {
  const db = await fixture();
  const rates = async () => (await db.query<Row>('select * from public.elam_delivery_weight_rates order by max_weight_grams')).rows;
  const region = async () => (await db.query<Row>("select * from public.elam_delivery_regions where state_code='KL'")).rows[0];
  const charge = async (grams: number) => (await db.query<{ value: number }>("select public.elam_delivery_charge('676504','Kerala',$1) as value", [grams])).rows[0].value;
  try {
    const original = await region();
    await db.exec(deliverySql);
    const staged = await rates();
    assert.equal(staged.length, 7);
    assert.deepEqual(await region(), original);
    for (const expected of plan.delivery.bands) {
      const actual = staged.find(item => item.max_weight_grams === expected.max_weight_grams)!;
      assert.equal(actual.postage_paise, expected.postal_including_gst_paise);
      assert.equal(actual.postage_paise + actual.packing_paise, expected.customer_charge_paise);
      assert.equal(actual.reviewed_at, null);
    }
    await assert.rejects(() => charge(500), /currently closed/);
    await db.exec(deliverySql);
    assert.deepEqual(await rates(), staged);
    assert.deepEqual(await region(), original);

    await db.exec("update public.elam_delivery_regions set enabled=true,postage_paise=1234 where state_code='KL'");
    assert.equal(await charge(500), 1234, 'A current flat service remains in force while suggested rates are only staged.');
    const input = staged.map(({ max_weight_grams, postage_paise, packing_paise }) => ({ max_weight_grams, postage_paise, packing_paise }));
    await assert.rejects(() => db.query('select public.elam_save_delivery_weight_rates($1::jsonb,5000,false,$2)', [JSON.stringify(input), owner]), /Verify the postal/);
    assert.equal((await region()).rate_mode, 'flat');
    assert.ok((await rates()).every(rate => rate.reviewed_at === null));
    await db.query('select public.elam_save_delivery_weight_rates($1::jsonb,5000,true,$2)', [JSON.stringify(input), owner]);
    assert.equal((await region()).rate_mode, 'weight_tiers');
    assert.equal((await region()).enabled, true);
    assert.ok((await rates()).every(rate => rate.reviewed_at !== null));
    assert.equal(await charge(500), 10900);
    assert.equal(await charge(501), 14900);
    assert.equal(await charge(1000), 14900);
    assert.equal(await charge(1001), 18900);
    assert.equal(await charge(5000), 49900);
    input[0].packing_paise += 700;
    await db.query('select public.elam_save_delivery_weight_rates($1::jsonb,5000,true,$2)', [JSON.stringify(input), owner]);
    const reviewed = await rates(), selected = await region();
    await db.exec(deliverySql);
    assert.deepEqual(await rates(), reviewed);
    assert.deepEqual(await region(), selected);
    assert.equal(await charge(500), 11600);
  } finally { await db.close(); }
});
