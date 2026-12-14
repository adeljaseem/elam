import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('password session admits only allowlisted administrators after migration 004', async () => {
  const db = await PGlite.create();
  const owner = '11111111-1111-4111-8111-111111111111';
  const guest = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))
      $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
      insert into auth.users values('${owner}'),('${guest}');`);
    for (const migration of ['001_elam.sql', '004_password_admin.sql']) {
      await db.exec(await readFile(new URL('../supabase/migrations/' + migration, import.meta.url), 'utf8'));
    }
    await db.query('insert into public.elam_admins(user_id) values($1)', [owner]);
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.aal','aal1',false)");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    assert.equal((await db.query<{ ready: boolean }>('select public.elam_session_ready() as ready')).rows[0].ready, true);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [guest]);
    assert.equal((await db.query<{ ready: boolean }>('select public.elam_session_ready() as ready')).rows[0].ready, false);
    await db.exec('reset role');
    await db.query('delete from public.elam_admins where user_id=$1', [owner]);
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    assert.equal((await db.query<{ ready: boolean }>('select public.elam_session_ready() as ready')).rows[0].ready, false);
  } finally {
    await db.close();
  }
});
