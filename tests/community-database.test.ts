import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('community publication, strong authentication, private Storage, invitation redemption and moderation in PostgreSQL', async () => {
  const db = await PGlite.create();
  const admin = randomUUID(),
    ordinary = randomUUID(),
    photo = randomUUID();
  const hash = 'a'.repeat(64),
    base = photo + '/' + hash + '/';
  const token = () => randomBytes(32).toString('base64url');
  const digest = (code: string) => createHash('sha256').update(code).digest('hex');
  const use = async (role: 'anon' | 'authenticated' | 'service_role', id = ordinary, aal = 'aal1') => {
    await db.exec('reset role; set role ' + role);
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.aal',$2,false)",
      [id, aal],
    );
  };
  const call = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
  const issue = (id: string, code: string) =>
    call("select elam_review_invite($1,$2,'Test product')", [id, digest(code)]);
  const submit = (code: string, consent = true, body = 'A real review fixture.') =>
    call("select elam_submit_review($1,'Reader',$2,4,$3) as accepted", [code, body, consent]);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
      grant usage on schema auth to anon,authenticated;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text,primary key(bucket_id,name)); alter table storage.objects enable row level security;
      grant usage on schema storage to anon,authenticated,service_role; grant all on storage.objects to anon,authenticated,service_role;
      create policy fixture_broad_read on storage.objects for all to anon,authenticated using(true) with check(true);
    `);
    for (const name of ['001_elam.sql', '003_community.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'));
    await call('insert into auth.users values($1),($2)', [admin, ordinary]);
    await call('insert into elam_admins(user_id) values($1)', [admin]);
    const prepare = () =>
      call("select elam_gallery_prepare($1,$2,'A photo caption','Image description',640,480,true) as ready", [
        photo,
        hash,
      ]);
    const complete = () => call('select elam_gallery_complete($1,$2)', [photo, hash]);
    await use('anon');
    await assert.rejects(prepare, /permission denied/);
    await assert.rejects(() => call('select * from elam_reviews'), /permission denied/);
    assert.deepEqual(await call('select * from elam_public_gallery()'), []);
    await use('authenticated', ordinary, 'aal2');
    await assert.rejects(prepare, /Administrator access required/);
    await use('authenticated', admin, 'aal1');
    await assert.rejects(prepare, /Administrator access required/);
    await use('authenticated', admin, 'aal2');
    assert.deepEqual(await prepare(), [{ ready: false }]);
    await assert.rejects(complete, /incomplete/);
    await assert.rejects(
      () => call("select elam_gallery_edit($1,$2,1,'A caption','An image',true)", [randomUUID(), photo]),
      /incomplete/,
    );
    await use('service_role');
    await call("insert into storage.objects values('elam-community',$1),('elam-community',$2)", [
      base + 'large.webp',
      base + 'small.webp',
    ]);
    await use('authenticated', admin, 'aal2');
    await complete();
    assert.deepEqual(await prepare(), [{ ready: true }]);
    assert.deepEqual(await call("select * from storage.objects where bucket_id='elam-community'"), []);
    await use('anon');
    assert.deepEqual(await call('select elam_public_photo($1) as object', [photo]), [{ object: null }]);
    await assert.rejects(
      () => call("insert into storage.objects values('elam-community','unauthorised.webp')"),
      /row-level security/,
    );
    await use('authenticated', admin, 'aal2');
    const op = randomUUID();
    const publish = () =>
      call("select elam_gallery_edit($1,$2,1,'Published caption','Alt text',true)", [op, photo]);
    await publish();
    await publish();
    await assert.rejects(
      () => call("select elam_gallery_edit($1,$2,1,'Stale','Stale alt',false)", [randomUUID(), photo]),
      /changed/,
    );
    await use('anon');
    assert.deepEqual(await call('select caption,alt from elam_public_gallery()'), [
      { caption: 'Published caption', alt: 'Alt text' },
    ]);
    assert.deepEqual(await call('select elam_public_photo($1) as object', [photo]), [{ object: hash }]);
    await use('authenticated', admin, 'aal2');
    await call("select elam_gallery_edit($1,$2,2,'Hidden','Still private',false)", [randomUUID(), photo]);
    const code = token(),
      revoked = token(),
      expired = token(),
      revokeId = randomUUID(),
      expireId = randomUUID();
    await issue(randomUUID(), code);
    await issue(revokeId, revoked);
    await issue(expireId, expired);
    await call('select elam_review_revoke($1)', [revokeId]);
    await db.exec('reset role');
    await call("update elam_review_invites set expires_at=now()-interval '1 day' where id=$1", [expireId]);
    await use('anon');
    assert.deepEqual(await call('select elam_public_photo($1) as object', [photo]), [{ object: null }]);
    for (const rejected of [revoked, expired, token(), digest(code)])
      assert.deepEqual(await submit(rejected), [{ accepted: false }]);
    assert.deepEqual(await submit(code, false), [{ accepted: false }]);
    await assert.rejects(() => submit(code, true, 'short'), /check constraint/);
    assert.deepEqual(await submit(code), [{ accepted: true }]);
    assert.deepEqual(await submit(code), [{ accepted: false }]);
    assert.deepEqual(await call('select * from elam_public_reviews()'), []);
    await use('authenticated', ordinary, 'aal2');
    assert.deepEqual(await call('select id from elam_reviews'), []);
    await assert.rejects(() => call('select token_digest from elam_review_invites'), /permission denied/);
    await use('authenticated', admin, 'aal2');
    const submitted = (await call("select id from elam_reviews where origin='invitation'"))[0] as {
      id: string;
    };
    await call("select elam_moderate_review($1,$2,1,'published')", [randomUUID(), submitted.id]);
    const manual = randomUUID();
    await assert.rejects(
      () =>
        call(
          "select elam_record_review($1,'Name','Test','Customer note here',5,current_date,'Permission ref',false)",
          [manual],
        ),
      /consent/,
    );
    await call(
      "select elam_record_review($1,'Name','Test','Customer note here',5,current_date,'Private permission ref',true)",
      [manual],
    );
    await use('anon');
    const visible = await call('select * from elam_public_reviews()');
    assert.equal(visible.length, 1);
    assert.deepEqual(
      Object.keys(visible[0] as object).sort(),
      ['body', 'display_name', 'id', 'product', 'stars'].sort(),
    );
    await use('authenticated', admin, 'aal2');
    await call("select elam_moderate_review($1,$2,2,'hidden')", [randomUUID(), submitted.id]);
    await use('anon');
    assert.deepEqual(await call('select * from elam_public_reviews()'), []);
  } finally {
    await db.close();
  }
});
