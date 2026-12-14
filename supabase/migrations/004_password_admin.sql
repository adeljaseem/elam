-- Existing projects: run this after migrations 001-003 in the Supabase SQL Editor.
-- An authenticated, allowlisted operator can use a password session (aal1).
-- Every existing policy and management function uses this same database gate.
begin;

create or replace function public.elam_session_ready()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and coalesce(auth.jwt()->>'aal', '') in ('aal1', 'aal2')
    and exists (
      select 1 from public.elam_admins where user_id = auth.uid()
    )
$$;

revoke all on function public.elam_session_ready() from public, anon, authenticated;
grant execute on function public.elam_session_ready() to authenticated;

commit;
