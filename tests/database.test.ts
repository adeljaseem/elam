import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('migration enforces membership, private audit and replay-safe operations in PostgreSQL', async () => {
  const db = await PGlite.create();
  const owner = '11111111-1111-4111-8111-111111111111',
    guest = '22222222-2222-4222-8222-222222222222';
  const op = '33333333-3333-4333-8333-333333333333',
    op2 = '44444444-4444-4444-8444-444444444444';
  try {
    // Local stand-ins for roles and auth.uid() supplied by hosted Supabase.
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
    insert into auth.users values('${owner}'),('${guest}');`);
    await db.exec(await readFile(new URL('../supabase/migrations/001_elam.sql', import.meta.url), 'utf8'));
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec('set role anon');
    assert.equal((await db.query('select * from elam_business')).rows.length, 1);
    await assert.rejects(() => db.query('select * from elam_operations'), /permission denied/);
    await assert.rejects(() => db.query('select * from elam_admins'), /permission denied/);
    await db.exec('reset role;set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [guest]);
    assert.equal((await db.query('select * from elam_admins')).rows.length, 0);
    await assert.rejects(
      () => db.query('insert into elam_admins(user_id) values($1)', [guest]),
      /permission denied/,
    );
    await assert.rejects(
      () => db.query("select elam_begin($1,'p','stock','{}')", [op]),
      /Administrator access required/,
    );
    await assert.rejects(
      () => db.query("select elam_save_business($1,'{}')", [op]),
      /Administrator access required/,
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    assert.equal((await db.query('select * from elam_admins')).rows.length, 1);
    await assert.rejects(
      () => db.query("select elam_begin($1,'p','stock','{}')", [op]),
      /Administrator access required/,
    );
    await db.exec("select set_config('request.jwt.claim.aal','aal2',false)");
    const begin = (id: string) =>
      db.query<{ s: string }>(
        'select elam_begin($1,\'product-1\',\'stock\',\'{"delta":3,"reason":"batch"}\') as s',
        [id],
      );
    assert.equal((await begin(op)).rows[0].s, 'started');
    assert.equal((await begin(op)).rows[0].s, 'pending');
    await assert.rejects(() => begin(op2), /duplicate key/);
    await assert.rejects(
      () => db.query("select elam_resolve($1,true,'checked change')", [op]),
      /still in progress/,
    );
    await db.query("select elam_finish($1,'uncertain')", [op]);
    await db.query("select elam_resolve($1,true,'Matched inventory history')", [op]);
    assert.equal((await begin(op)).rows[0].s, 'verified_applied');
    assert.equal((await begin(op2)).rows[0].s, 'started');
    await db.query("select elam_finish($1,'done')", [op2]);
    const row = (
      await db.query<{ actor: string; status: string; created_at: Date; details: { delta: number } }>(
        'select * from elam_operations where id=$1',
        [op2],
      )
    ).rows[0];
    assert.equal(row.actor, owner);
    assert.equal(row.status, 'done');
    assert.equal(row.details.delta, 3);
    assert.ok(row.created_at);
    await db.query(
      'select elam_save_business(\'55555555-5555-4555-8555-555555555555\',\'{"open":false,"legalName":"Fixture"}\')',
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [guest]);
    assert.equal((await db.query('select * from elam_operations')).rows.length, 0);
    assert.equal((await db.query('select * from elam_events')).rows.length, 0);
    await assert.rejects(() => db.query("update elam_business set details='{}'"), /permission denied/);
    await db.exec('reset role;set role service_role');
    await db.exec(
      "insert into elam_events(shop,topic,event_id,resource_id) values('test','orders/paid','event','gid') on conflict do nothing;",
    );
    await db.exec(
      "insert into elam_events(shop,topic,event_id,resource_id) values('test','orders/paid','event','gid') on conflict do nothing;",
    );
    assert.equal((await db.query('select * from elam_events')).rows.length, 1);
  } finally {
    await db.close();
  }
});
