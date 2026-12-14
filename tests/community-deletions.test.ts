import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('community deletion preserves audit and consent links, rejects stale edits and revokes public access', async () => {
  const db = await PGlite.create();
  const admin = randomUUID(), ordinary = randomUUID(), photo = randomUUID();
  const hash = 'b'.repeat(64), photoDelete = randomUUID();
  const token = () => randomBytes(32).toString('base64url');
  const digest = (code: string) => createHash('sha256').update(code).digest('hex');
  const use = async (role: 'anon' | 'authenticated', id = ordinary) => {
    await db.exec('reset role; set role ' + role);
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.aal','aal1',false)", [id]);
  };
  const remove = (section: string, id: string, revision: number | null, operation = randomUUID()) =>
    db.query('select public.elam_community_delete($1,$2,$3,$4)', [operation, section, id, revision]);
  const issue = (id: string, code: string) =>
    db.query("select public.elam_review_invite($1,$2,'Pineapple Pickle')", [id, digest(code)]);
  const submit = (code: string) =>
    db.query<{ accepted: boolean }>("select public.elam_submit_review($1,'Customer','A real review from a customer.',5,true) as accepted", [code]);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
      grant usage on schema auth to anon,authenticated;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema storage to anon,authenticated,service_role;
      grant all on storage.objects to anon,authenticated,service_role;
    `);
    for (const name of ['001_elam.sql', '003_community.sql', '004_password_admin.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'));
    await db.query('insert into auth.users values($1),($2)', [admin, ordinary]);
    await db.query('insert into public.elam_admins(user_id) values($1)', [admin]);
    // Existing visible content must survive the additive migration unchanged.
    await db.query(`insert into public.elam_gallery(id,content_hash,caption,alt,width,height,created_by,ready,published)
      values($1,$2,'Our kitchen','Kitchen photograph',640,480,$3,true,true)`, [photo, hash, admin]);
    await db.query("insert into storage.objects values('elam-community',$1),('elam-community',$2)", [
      `${photo}/${hash}/small.webp`, `${photo}/${hash}/large.webp`,
    ]);
    await db.exec(await readFile(new URL('../supabase/migrations/008_community_deletions.sql', import.meta.url), 'utf8'));

    await use('anon');
    assert.equal((await db.query('select * from public.elam_public_gallery()')).rows.length, 1);
    await assert.rejects(() => remove('gallery', photo, 1), /permission denied/);
    await use('authenticated', ordinary);
    await assert.rejects(() => remove('gallery', photo, 1), /Administrator access required/);
    await use('authenticated', admin);
    await assert.rejects(() => remove('gallery', photo, 2), /changed/);
    await remove('gallery', photo, 1, photoDelete);
    await remove('gallery', photo, 1, photoDelete); // Safe replay after a lost HTTP response.
    assert.deepEqual((await db.query('select id from public.elam_gallery')).rows, []);
    const audit = (await db.query<{ actor: string; status: string }>(
      'select actor,status from public.elam_operations where id=$1', [photoDelete],
    )).rows[0];
    assert.deepEqual(audit, { actor: admin, status: 'done' });
    await assert.rejects(() => db.query(
      "select public.elam_gallery_edit($1,$2,2,'Republish','Stale photo',true)", [randomUUID(), photo],
    ), /deleted/);
    await assert.rejects(() => db.query(
      "select public.elam_gallery_prepare($1,$2,'Retry','Retry image',640,480,true)", [photo, hash],
    ), /deleted/);
    await assert.rejects(() => db.query('select public.elam_gallery_complete($1,$2)', [photo, hash]), /deleted/);
    await use('anon');
    assert.deepEqual((await db.query('select * from public.elam_public_gallery()')).rows, []);
    assert.equal((await db.query<{ hash: string | null }>('select public.elam_public_photo($1) as hash', [photo])).rows[0].hash, null);
    assert.deepEqual((await db.query("select * from storage.objects where bucket_id='elam-community'")).rows, []);

    // Deleting an unused invitation invalidates its original secret link.
    const unusedInvite = randomUUID(), unusedCode = token();
    await use('authenticated', admin);
    await issue(unusedInvite, unusedCode);
    await remove('invite', unusedInvite, null);
    await use('anon');
    assert.equal((await submit(unusedCode)).rows[0].accepted, false);

    // A used invitation remains linked to its review when removed from the admin list.
    const usedInvite = randomUUID(), usedCode = token();
    await use('authenticated', admin);
    await issue(usedInvite, usedCode);
    await use('anon');
    assert.equal((await submit(usedCode)).rows[0].accepted, true);
    await use('authenticated', admin);
    const review = (await db.query<{ id: string }>('select id from public.elam_reviews where invite_id=$1', [usedInvite])).rows[0].id;
    await db.query("select public.elam_moderate_review($1,$2,1,'published')", [randomUUID(), review]);
    await remove('invite', usedInvite, null);
    assert.deepEqual((await db.query('select id from public.elam_review_invites')).rows, []);
    assert.equal((await db.query('select id from public.elam_reviews where invite_id=$1', [usedInvite])).rows.length, 1);
    await use('anon');
    assert.equal((await db.query('select * from public.elam_public_reviews()')).rows.length, 1);
    assert.equal((await submit(usedCode)).rows[0].accepted, false);

    await use('authenticated', admin);
    await assert.rejects(() => remove('review', review, 1), /changed/);
    const reviewDelete = randomUUID();
    await remove('review', review, 2, reviewDelete);
    await remove('review', review, 2, reviewDelete);
    await assert.rejects(() => db.query("select public.elam_moderate_review($1,$2,3,'published')", [randomUUID(), review]), /deleted/);
    assert.deepEqual((await db.query('select id from public.elam_reviews')).rows, []);
    await use('anon');
    assert.deepEqual((await db.query('select * from public.elam_public_reviews()')).rows, []);

    // Tombstones keep consent provenance and block accidental restoration.
    await db.exec('reset role');
    assert.equal((await db.query<{ invite_id: string }>('select invite_id from public.elam_reviews where id=$1', [review])).rows[0].invite_id, usedInvite);
    assert.equal((await db.query<{ n: number }>('select count(*)::int as n from public.elam_operations where action=\'community-delete\' and status=\'done\'')).rows[0].n, 4);
    await assert.rejects(() => db.query('update public.elam_gallery set deleted_at=null,published=true where id=$1', [photo]), /deleted/);
  } finally {
    await db.close();
  }
});
