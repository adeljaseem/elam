import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

test('admin draft and photo retries retain identity, bind the payload and enforce access/limits', async () => {
  const db = await PGlite.create();
  const owner = '11111111-1111-4111-8111-111111111111';
  const outsider = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      insert into auth.users values('${owner}'),('${outsider}');`);
    for (const name of ['001_elam.sql','005_direct_upi.sql','006_kerala_simplified.sql','007_weights_and_catalogue.sql','011_admin_operations.sql']) {
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url),'utf8'));
    }
    await db.query('insert into public.elam_admins(user_id) values($1)',[owner]);
    const draftOp = randomUUID();
    const create = async (op = draftOp, name = 'Mango Pickle', actor = owner) =>
      (await db.query<{id:string}>("select public.elam_create_product_draft($1,'plant','mango-pickle',$2,$3) as id",[name,actor,op])).rows[0].id;
    const product = await create();
    assert.equal(await create(),product, 'lost response retry returns the original draft');
    assert.equal((await db.query<{n:number}>('select count(*)::integer as n from public.elam_products')).rows[0].n,1);
    await assert.rejects(()=>create(draftOp,'Different product'),/different details/);
    await assert.rejects(()=>create(draftOp,'Mango Pickle',outsider),/Administrator required/);
    const distinct = await create(randomUUID());
    assert.notEqual(distinct,product);
    assert.equal((await db.query<{handle:string}>('select handle from public.elam_products where id=$1',[distinct])).rows[0].handle,'mango-pickle-2');

    type Prepared = {id:string;path:string;complete:boolean};
    const photoOp = randomUUID();
    const prepare = async (op = photoOp, hash = 'a'.repeat(64), actor = owner) =>
      (await db.query<{result:Prepared}>('select public.elam_prepare_product_photo($1,$2,$3,false,$4,$5) as result',[product,hash,'Actual mango pickle',actor,op])).rows[0].result;
    const prepared = await prepare();
    assert.equal(prepared.complete,false);
    assert.deepEqual(await prepare(),prepared);
    await assert.rejects(()=>prepare(photoOp,'b'.repeat(64)),/different details/);
    await assert.rejects(()=>db.query('select public.elam_finish_product_photo($1,$2)',[owner,photoOp]),/upload is not complete/);
    // Simulate Storage having committed the immutable object before a response was lost.
    await db.query("insert into storage.objects(bucket_id,name) values('elam-products',$1)",[prepared.path]);
    const finish = () => db.query<{id:string}>('select public.elam_finish_product_photo($1,$2) as id',[owner,photoOp]);
    assert.equal((await finish()).rows[0].id,prepared.id);
    assert.equal((await finish()).rows[0].id,prepared.id);
    assert.equal((await prepare()).complete,true);
    assert.equal((await db.query<{n:number}>('select count(*)::integer as n from public.elam_product_photos')).rows[0].n,1);
    // Slots are reserved atomically so parallel distinct uploads cannot exceed eight.
    for(let i=0;i<7;i++) await prepare(randomUUID());
    await assert.rejects(()=>prepare(randomUUID()),/eight photos/);
    await db.query('delete from public.elam_product_photos where id=$1',[prepared.id]);
    await assert.rejects(()=>prepare(),/already removed/);
    await assert.rejects(()=>finish(),/already removed/);

    for(const role of ['anon','authenticated']) {
      await db.exec('set role '+role);
      await assert.rejects(()=>create(randomUUID()),/permission denied/);
      await assert.rejects(()=>prepare(randomUUID()),/permission denied/);
      await assert.rejects(()=>db.query('select * from public.elam_admin_write_operations'),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal(await create(),product);
    await assert.rejects(()=>create(randomUUID(),'New product',outsider),/Administrator required/);
  } finally { await db.close(); }
});
