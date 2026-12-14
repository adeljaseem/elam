import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const outsider = '99999999-9999-4999-8999-999999999999';
const product = '33333333-3333-4333-8333-333333333333';
const oldPack = '22222222-2222-4222-8222-222222222222';
const duplicateProduct = '44444444-4444-4444-8444-444444444444';
const dup1 = '55555555-5555-4555-8555-555555555555';
const dup2 = '66666666-6666-4666-8666-666666666666';
const details = { name: 'Test Customer', phone: '9876543210', address1: '10 Test Street', city: 'Kodur', state: 'Kerala', email: '' };
const lines = (pack: string, quantity = 1) => JSON.stringify([{ pack, quantity }]);
const quote = (db: PGlite, pack: string, quantity = 1) => db.query<{ total: number }>(
  "select (public.elam_upi_quote($1::jsonb,'676504')->>'total')::int as total", [lines(pack, quantity)],
);
const place = (db: PGlite, pack: string, total: number, quantity = 1) => db.query<{ result: { ticket: string } }>(
  "select public.elam_upi_place($1::jsonb,$2::jsonb,'676504',$3,$4::uuid) as result",
  [lines(pack, quantity), JSON.stringify(details), total, randomUUID()],
);
const savePack = (db: PGlite, net: number, shipping: number, id: string | null = null, productId = product, actor = owner, active = true) =>
  db.query<{ id: string }>('select public.elam_save_pack($1,$2,$3,$4,8000,$5,$6) as id', [id, productId, net, shipping, active, actor]);

test('catalogue upgrade preserves records, enforces weights/deletion, and respects the reviewed parcel limit', async (t) => {
  const db = await PGlite.create();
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
    for (const migration of ['001_elam.sql', '005_direct_upi.sql', '006_kerala_simplified.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/' + migration, import.meta.url), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec(`update public.elam_business set details='{"open":true}'::jsonb;
      update public.elam_delivery_regions set enabled=true,postage_paise=500 where state_code='KL';`);
    for (const [id, handle] of [[product, 'pineapple'], [duplicateProduct, 'mango']])
      await db.query("insert into public.elam_products(id,handle,name,kind,ingredients,published) values($1,$2,$2,'plant','Fruit, spice',true)", [id, handle]);
    await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,'pine',200,350,8000,6,true)", [oldPack, product]);
    await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,'family',1000,1200,20000,2,true),($3,$2,'large',1000,1250,22000,3,true)", [dup1, duplicateProduct, dup2]);
    await db.query("insert into public.elam_product_photos(product_id,path,alt) values($1,'test/photo.webp','Actual test product')", [product]);
    await db.query("select public.elam_upi_stock($1,2,'New batch',$2,$3)", [oldPack, owner, randomUUID()]);
    const pending = (await place(db, oldPack, 8500)).rows[0].result;
    const oldOrder = (await db.query<{ id: string }>('select id from public.elam_upi_orders where ticket=$1', [pending.ticket])).rows[0].id;
    await db.exec(await readFile(new URL('../supabase/migrations/007_weights_and_catalogue.sql', import.meta.url), 'utf8'));

    await t.test('legacy sizes are relabelled without rewriting orders; conflicts are retained and visibly paused', async () => {
      assert.deepEqual((await db.query('select name,net_grams,stock_on_hand,reserved from public.elam_packs where id=$1', [oldPack])).rows[0],
        { name: '200 g', net_grams: 200, stock_on_hand: 8, reserved: 1 });
      assert.equal((await db.query<{ pack_name: string }>('select pack_name from public.elam_upi_lines where order_id=$1', [oldOrder])).rows[0].pack_name, 'pine');
      assert.deepEqual((await db.query('select stock_on_hand,active,size_conflict from public.elam_packs where product_id=$1 order by id', [duplicateProduct])).rows,
        [{ stock_on_hand: 2, active: false, size_conflict: true }, { stock_on_hand: 3, active: false, size_conflict: true }]);
      assert.deepEqual((await db.query('select max_weight_grams,postage_paise,enabled from public.elam_delivery_regions')).rows[0],
        { max_weight_grams: 5000, postage_paise: 500, enabled: true });
      assert.equal((await db.query<{ open: string }>("select details->>'open' as open from public.elam_business")).rows[0].open, 'true');
      await assert.rejects(() => quote(db, dup1), /sold out/);
      await assert.rejects(() => savePack(db, 1000, 1200, dup1, duplicateProduct), /already has that weight/);
    });

    await t.test('only the server role may call management RPCs and it must supply an allowlisted administrator', async () => {
      for (const role of ['anon', 'authenticated']) {
        await db.exec('set role ' + role);
        await assert.rejects(() => db.query('select public.elam_delete_product($1,$2)', [product, owner]), /permission denied/);
        await assert.rejects(() => db.query('select public.elam_delete_pack($1,$2,$3)', [oldPack, product, owner]), /permission denied/);
        await assert.rejects(() => savePack(db, 500, 700), /permission denied/);
        await assert.rejects(() => db.query('select * from public.elam_packs'), /permission denied/);
        await db.exec('reset role');
      }
      await db.exec('set role service_role');
      await assert.rejects(() => db.query('select public.elam_delete_product($1,$2)', [product, outsider]), /Administrator required/);
      await assert.rejects(() => db.query('select public.elam_delete_pack($1,$2,$3)', [oldPack, product, outsider]), /Administrator required/);
      await assert.rejects(() => savePack(db, 500, 700, null, product, outsider), /Administrator required/);
      await db.exec('reset role');
    });

    await t.test('canonical sizes are unique and a 5 kg pickle size can carry its real packaging weight', async () => {
      await db.exec('set role service_role');
      const large = (await savePack(db, 5000, 5600)).rows[0].id;
      assert.equal((await db.query<{ name: string }>('select name from public.elam_packs where id=$1', [large])).rows[0].name, '5 kg');
      await db.query("select public.elam_upi_stock($1,3,'New batch',$2,$3)", [large, owner, randomUUID()]);
      await assert.rejects(() => quote(db, large), /configured weight/);
      await assert.rejects(() => place(db, large, 8500), /configured weight/);
      await db.query("update public.elam_delivery_regions set max_weight_grams=6000 where state_code='KL'");
      assert.equal((await quote(db, large)).rows[0].total, 8500);
      await assert.rejects(() => quote(db, large, 2), /configured weight/);
      await assert.rejects(() => place(db, large, 16500, 2), /configured weight/);
      await assert.rejects(() => savePack(db, 5000, 5600), /already has that weight/);
      await assert.rejects(() => savePack(db, 5001, 5600), /Invalid pack/);
      await assert.rejects(() => savePack(db, 1000, 10001), /Invalid pack/);
      await assert.rejects(() => savePack(db, 1000, 900), /Invalid pack/);
      await assert.rejects(() => db.query("update public.elam_delivery_regions set max_weight_grams=10001 where state_code='KL'"), /check constraint/);
      const order = (await place(db, large, 8500)).rows[0].result;
      const newLine = (await db.query<{ pack_name: string }>('select l.pack_name from public.elam_upi_lines l join public.elam_upi_orders o on o.id=l.order_id where o.ticket=$1', [order.ticket])).rows[0];
      assert.equal(newLine.pack_name, '5 kg');
      await assert.rejects(() => savePack(db, 4000, 4600, large), /order history/);
      await assert.rejects(() => savePack(db, 5000, 5700, large), /reserved orders/);
      await db.exec('reset role');
    });

    await t.test('deleting a conflicted size frees its weight without losing stock or allowing stale checkout', async () => {
      await db.query('select public.elam_delete_pack($1,$2,$3)', [dup2, duplicateProduct, owner]);
      assert.equal((await db.query<{ stock_on_hand: number }>('select stock_on_hand from public.elam_packs where id=$1', [dup2])).rows[0].stock_on_hand, 3);
      assert.ok((await db.query<{ deleted_at: Date }>('select deleted_at from public.elam_packs where id=$1', [dup2])).rows[0].deleted_at);
      await savePack(db, 1000, 1200, dup1, duplicateProduct);
      await db.query('update public.elam_products set published=true where id=$1', [duplicateProduct]);
      assert.deepEqual((await db.query('select name,active,size_conflict from public.elam_packs where id=$1', [dup1])).rows[0],
        { name: '1 kg', active: true, size_conflict: false });
      await assert.rejects(() => quote(db, dup2), /sold out/);
      await assert.rejects(() => place(db, dup2, 22500), /sold out/);
      await assert.rejects(() => savePack(db, 1100, 1300, dup2, duplicateProduct), /Pack unavailable/);
      await assert.rejects(() => db.query('update public.elam_packs set active=true,deleted_at=null where id=$1', [dup2]), /cannot be edited or reactivated/);
      await assert.rejects(() => db.query('select public.elam_delete_pack($1,$2,$3)', [dup1, product, owner]), /Pack unavailable/);
    });

    await t.test('expired orders retain their original size and deleted packs still release/cancel reservations', async () => {
      const placeOther = () => db.query<{ result: { ticket: string } }>(
        "select public.elam_upi_place($1::jsonb,$2::jsonb,'676504',8500,$3::uuid) as result",
        [lines(dup1), JSON.stringify({ ...details, phone: '9876543211' }), randomUUID()],
      );
      const cancellable = (await placeOther()).rows[0].result;
      const expired = (await placeOther()).rows[0].result;
      const byTicket = async (ticket: string) => (await db.query<{ id: string }>('select id from public.elam_upi_orders where ticket=$1', [ticket])).rows[0].id;
      const expiredId = await byTicket(expired.ticket);
      const cancelId = await byTicket(cancellable.ticket);
      await db.query("update public.elam_upi_orders set expires_at=now()-interval '1 minute' where id=$1", [expiredId]);
      await db.query('select public.elam_upi_release_expired()');
      await assert.rejects(() => savePack(db, 1200, 1400, dup1, duplicateProduct), /order history/);
      await assert.rejects(() => db.query('update public.elam_packs set net_grams=1100 where id=$1', [dup1]), /order history/);
      await db.query('select public.elam_delete_pack($1,$2,$3)', [dup1, duplicateProduct, owner]);
      await db.query('select public.elam_upi_cancel($1,$2,$3)', [cancelId, owner, randomUUID()]);
      assert.equal((await db.query<{ reserved: number }>('select reserved from public.elam_packs where id=$1', [dup1])).rows[0].reserved, 0);
      await db.query("select public.elam_upi_confirm($1,'LATEBANK999',$2,$3)", [expiredId, owner, randomUUID()]);
      assert.equal((await db.query<{ payment_status: string }>('select payment_status from public.elam_upi_orders where id=$1', [expiredId])).rows[0].payment_status, 'paid');
      assert.equal((await db.query<{ stock_on_hand: number }>('select stock_on_hand from public.elam_packs where id=$1', [dup1])).rows[0].stock_on_hand, 1);
    });

    await t.test('product deletion blocks new purchases while existing payment and stock history remain valid', async () => {
      await db.query('select public.elam_delete_product($1,$2)', [product, owner]);
      await db.query('select public.elam_delete_product($1,$2)', [product, owner]); // repeat is safe
      assert.deepEqual((await db.query('select published,deleted_at is not null as deleted from public.elam_products where id=$1', [product])).rows[0],
        { published: false, deleted: true });
      assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_packs where product_id=$1 and (active or deleted_at is null)', [product])).rows[0].n, 0);
      await assert.rejects(() => quote(db, oldPack), /sold out/);
      await assert.rejects(() => place(db, oldPack, 8500), /sold out/);
      await assert.rejects(() => savePack(db, 300, 500), /Product unavailable/);
      await assert.rejects(() => db.query('update public.elam_products set published=true,deleted_at=null where id=$1', [product]), /cannot be edited or republished/);
      assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_product_photos where product_id=$1', [product])).rows[0].n, 1);
      assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_stock_moves where pack_id=$1', [oldPack])).rows[0].n, 1);
      assert.equal((await db.query<{ reserved: number }>('select reserved from public.elam_packs where id=$1', [oldPack])).rows[0].reserved, 1);
      await db.query("select public.elam_upi_confirm($1,'BANK00123',$2,$3)", [oldOrder, owner, randomUUID()]);
      assert.deepEqual((await db.query('select stock_on_hand,reserved from public.elam_packs where id=$1', [oldPack])).rows[0],
        { stock_on_hand: 7, reserved: 0 });
      assert.equal((await db.query<{ payment_status: string }>('select payment_status from public.elam_upi_orders where id=$1', [oldOrder])).rows[0].payment_status, 'paid');
      assert.equal((await db.query<{ pack_name: string }>('select pack_name from public.elam_upi_lines where order_id=$1', [oldOrder])).rows[0].pack_name, 'pine');
    });
  } finally { await db.close(); }
});
