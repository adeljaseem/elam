import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const owner = '11111111-1111-4111-8111-111111111111';
const pack = '22222222-2222-4222-8222-222222222222';
const product = '33333333-3333-4333-8333-333333333333';
const op = (digit: number) => `${digit}`.repeat(8) + '-4444-4444-8444-' + `${digit}`.repeat(12);
const details = JSON.stringify({ name: 'Test Customer', phone: '9876543210', address1: '10 Test Street', city: 'Kodur', state: 'Kerala', email: '' });
const lines = JSON.stringify([{ pack, quantity: 2 }]);
const place = (db: PGlite, operation: string, total = 25900) =>
  db.query<{ result: { ticket: string; reference: string } }>(
    'select public.elam_upi_place($1::jsonb,$2::jsonb,\'676504\',$3,$4::uuid) as result',
    [lines, details, total, operation],
  );

test('direct UPI migration: private data, reviewed total, atomic reservation, bank verification and refund', async () => {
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
      insert into auth.users values('${owner}');`);
    await db.exec(await readFile(new URL('../supabase/migrations/001_elam.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/005_direct_upi.sql', import.meta.url), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.query("update public.elam_business set details='{" + '"open":true' + "}'::jsonb where singleton=true");
    await db.query('insert into public.elam_delivery_zones(pin,postage_paise,enabled) values($1,$2,true)', ['676504', 500]);
    await db.query(`insert into public.elam_products(id,handle,name,kind,ingredients,storage,shelf_life,label_version,delivery_pins,published)
      values($1,'test-pickle','Test Pickle','plant','Mango, spice','Store cool','6 months','v1',array['676504'],true)`, [product]);
    await db.query('insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,\'250 g\',250,400,12700,3,true)', [pack, product]);
    await db.exec(await readFile(new URL('../supabase/migrations/006_kerala_simplified.sql', import.meta.url), 'utf8'));
    assert.equal((await db.query<{ published: boolean }>('select published from public.elam_products')).rows[0].published, false);
    assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_kerala_pins')).rows[0].n, 1425);
    await assert.rejects(() => db.query("select public.elam_upi_postage('676504','Kerala')"), /currently closed/);
    await db.query("update public.elam_delivery_regions set enabled=true,postage_paise=500 where state_code='KL'");
    await db.query("update public.elam_products set published=true where id=$1", [product]);
    assert.equal((await db.query<{ total: number }>("select (public.elam_upi_quote($1::jsonb,'676504')->>'total')::int as total", [lines])).rows[0].total, 25900);
    await assert.rejects(() => db.query("select public.elam_upi_postage('673310','Kerala')"), /listed Kerala/);
    await assert.rejects(() => db.query("select public.elam_upi_postage('682551','Kerala')"), /listed Kerala/);
    await assert.rejects(() => db.query("select public.elam_upi_postage('676504','Karnataka')"), /listed Kerala/);
    await db.query("insert into public.elam_delivery_zones(pin,postage_paise,enabled) values('695001',0,false)");
    await assert.rejects(() => db.query("select public.elam_upi_postage('695001','Kerala')"), /temporarily closed/);
    assert.equal((await db.query<{ rate: number }>("select public.elam_upi_postage('670001','Kerala') as rate")).rows[0].rate, 500);
    await db.query("update public.elam_delivery_zones set postage_paise=700 where pin='676504'");
    assert.equal((await db.query<{ total: number }>("select (public.elam_upi_quote($1::jsonb,'676504')->>'total')::int as total", [lines])).rows[0].total, 26100);
    await assert.rejects(() => place(db, op(4), 25900), /total changed/);
    await db.query("update public.elam_delivery_zones set postage_paise=500 where pin='676504'");

    await db.exec('set role anon');
    await assert.rejects(() => db.query('select * from public.elam_upi_orders'), /permission denied/);
    await assert.rejects(() => db.query('select * from public.elam_kerala_pins'), /permission denied/);
    await assert.rejects(() => db.query("select public.elam_upi_place('[]','{}','676504',1,'44444444-4444-4444-8444-444444444444')"), /permission denied/);
    await assert.rejects(() => db.query("select public.elam_upi_quote('[]','676504')"), /permission denied/);
    await db.exec('reset role');

    await assert.rejects(() => place(db, op(4), 1), /total changed/);
    const first = (await place(db, op(4))).rows[0].result;
    assert.equal(first.reference, 'EL-000001');
    assert.equal((await place(db, op(4))).rows[0].result.ticket, first.ticket);
    await assert.rejects(() => place(db, op(5)), /sold out/);
    const order = (await db.query<{ id: string }>('select id from public.elam_upi_orders where ticket=$1', [first.ticket])).rows[0];
    assert.deepEqual((await db.query<{ reserved: number; stock_on_hand: number }>('select reserved,stock_on_hand from public.elam_packs')).rows[0], { reserved: 2, stock_on_hand: 3 });
    await assert.rejects(() => db.query('select public.elam_upi_confirm($1,\'BANK12345\',$2,$3)', [order.id, op(7), op(8)]), /Administrator required/);
    assert.equal((await db.query<{ result: string }>('select public.elam_upi_confirm($1,\'BANK12345\',$2,$3) as result', [order.id, owner, op(8)])).rows[0].result, 'paid');
    assert.equal((await db.query<{ result: string }>('select public.elam_upi_confirm($1,\'BANK12345\',$2,$3) as result', [order.id, owner, op(8)])).rows[0].result, 'paid');
    assert.deepEqual((await db.query<{ reserved: number; stock_on_hand: number }>('select reserved,stock_on_hand from public.elam_packs')).rows[0], { reserved: 0, stock_on_hand: 1 });
    await db.query('select public.elam_upi_set_stage($1,1,\'cooking\',\'In the kitchen\',null,$2,$3)', [order.id, owner, op(9)]);
    assert.equal((await db.query<{ stage: string }>('select stage from public.elam_upi_orders where id=$1', [order.id])).rows[0].stage, 'cooking');
    await db.query('select public.elam_upi_refund($1,\'REFUND123\',$2,$3)', [order.id, owner, op(6)]);
    assert.equal((await db.query<{ payment_status: string }>('select payment_status from public.elam_upi_orders where id=$1', [order.id])).rows[0].payment_status, 'refunded');
    await db.query('select public.elam_upi_stock($1,2,\'new batch\',$2,$3)', [pack, owner, op(2)]);
    const second=(await place(db,op(5))).rows[0].result;
    const secondId=(await db.query<{ id:string }>('select id from public.elam_upi_orders where ticket=$1',[second.ticket])).rows[0].id;
    await db.query("update public.elam_upi_orders set expires_at=now()-interval '1 minute' where id=$1",[secondId]);
    assert.equal((await db.query<{n:number}>('select public.elam_upi_release_expired() as n')).rows[0].n,1);
    assert.equal((await db.query<{reserved:number}>('select reserved from public.elam_packs')).rows[0].reserved,0);
    await db.query('select public.elam_upi_stock($1,-2,\'market sale\',$2,$3)',[pack,owner,op(3)]);
    assert.equal((await db.query<{result:string}>("select public.elam_upi_confirm($1,'BANK67890',$2,$3) as result",[secondId,owner,op(1)])).rows[0].result,'review');
    assert.equal((await db.query<{payment_status:string}>('select payment_status from public.elam_upi_orders where id=$1',[secondId])).rows[0].payment_status,'review');
    await db.query('select public.elam_upi_stock($1,2,\'replacement batch\',$2,$3)',[pack,owner,op(0)]);
    assert.equal((await db.query<{result:string}>("select public.elam_upi_confirm($1,'BANK67890',$2,$3) as result",[secondId,owner,'aaaaaaaa-4444-4444-8444-aaaaaaaaaaaa'])).rows[0].result,'paid');
    assert.equal((await db.query<{stock_on_hand:number}>('select stock_on_hand from public.elam_packs')).rows[0].stock_on_hand,1);
    await db.query('select public.elam_upi_stock($1,1,\'new small batch\',$2,$3)',[pack,owner,'bbbbbbbb-4444-4444-8444-bbbbbbbbbbbb']);
    const third=(await place(db,'cccccccc-4444-4444-8444-cccccccccccc')).rows[0].result;
    const thirdId=(await db.query<{id:string}>('select id from public.elam_upi_orders where ticket=$1',[third.ticket])).rows[0].id;
    await db.query("update public.elam_upi_orders set expires_at=now()-interval '1 minute' where id=$1",[thirdId]);
    assert.equal((await db.query<{result:string}>("select public.elam_upi_confirm($1,'BANK33333',$2,$3) as result",[thirdId,owner,'dddddddd-4444-4444-8444-dddddddddddd'])).rows[0].result,'paid');
    assert.deepEqual((await db.query<{reserved:number;stock_on_hand:number}>('select reserved,stock_on_hand from public.elam_packs')).rows[0],{reserved:0,stock_on_hand:0});
    await db.query('select public.elam_upi_stock($1,2,\'next batch\',$2,$3)',[pack,owner,'eeeeeeee-4444-4444-8444-eeeeeeeeeeee']);
    const fourth=(await place(db,'ffffffff-4444-4444-8444-ffffffffffff')).rows[0].result;
    const fourthId=(await db.query<{id:string}>('select id from public.elam_upi_orders where ticket=$1',[fourth.ticket])).rows[0].id;
    await db.query('select public.elam_upi_cancel($1,$2,$3)',[fourthId,owner,'aaaa1111-4444-4444-8444-1111aaaaaaaa']);
    assert.equal((await db.query<{reserved:number}>('select reserved from public.elam_packs')).rows[0].reserved,0);
  } finally { await db.close(); }
});
