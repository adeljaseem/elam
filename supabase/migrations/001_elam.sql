begin;

create table public.elam_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table public.elam_admins enable row level security;
revoke all on public.elam_admins from public, anon, authenticated;
grant select on public.elam_admins to authenticated;
create policy read_own_membership on public.elam_admins for select to authenticated using (user_id=(select auth.uid()));

create function public.elam_session_ready() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->>'aal','')='aal2' and exists(select from public.elam_admins where user_id=auth.uid())
$$;
revoke all on function public.elam_session_ready() from public, anon, authenticated;
grant execute on function public.elam_session_ready() to authenticated;

create table public.elam_business (
  singleton boolean primary key default true check(singleton),
  details jsonb not null default '{}' check(jsonb_typeof(details)='object')
);
insert into public.elam_business default values;
alter table public.elam_business enable row level security;
revoke all on public.elam_business from public, anon, authenticated;
grant select on public.elam_business to anon, authenticated;
create policy public_store_details on public.elam_business for select to anon, authenticated using (true);

create table public.elam_operations (
  id uuid primary key, actor uuid not null, resource text not null, action text not null,
  details jsonb not null, status text not null default 'pending'
  check(status in ('pending','done','declined','uncertain','verified_applied','verified_not_applied')),
  created_at timestamptz not null default now(), finished_at timestamptz,
  resolved_by uuid, resolution text
);
create unique index elam_single_edit on public.elam_operations(resource) where status in ('pending','uncertain');
create index elam_history on public.elam_operations(created_at desc);
alter table public.elam_operations enable row level security;
revoke all on public.elam_operations from public, anon, authenticated;
grant select on public.elam_operations to authenticated;
create policy admin_operations on public.elam_operations for select to authenticated
using ((select public.elam_session_ready()));

create table public.elam_events (
  shop text not null, topic text not null, event_id text not null, resource_id text not null,
  received_at timestamptz not null default now(), primary key(shop,topic,event_id)
);
alter table public.elam_events enable row level security;
revoke all on public.elam_events from public, anon, authenticated;
grant select on public.elam_events to authenticated;
grant select, insert on public.elam_events to service_role;
create policy admin_events on public.elam_events for select to authenticated
using ((select public.elam_session_ready()));

create function public.elam_require_admin() returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid := auth.uid();
begin
 if u is null or not public.elam_session_ready() then
   raise exception 'Administrator access required' using errcode='42501';
 end if;
 return u;
end $$;

create function public.elam_begin(op uuid, target text, verb text, info jsonb) returns text language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin(); prior public.elam_operations%rowtype;
begin
 if length(target) not between 1 and 240 or length(verb) not between 1 and 50 or jsonb_typeof(info)<>'object' or octet_length(info::text)>48000 then raise exception 'Invalid change'; end if;
 insert into public.elam_operations(id,actor,resource,action,details) values(op,u,target,verb,info)
 on conflict(id) do nothing;
 if found then return 'started'; end if;
 select * into prior from public.elam_operations where id=op;
 if prior.actor<>u or prior.resource<>target or prior.action<>verb or prior.details<>info then raise exception 'Change reference already in use'; end if;
 return prior.status;
end $$;

create function public.elam_finish(op uuid, outcome text) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin();
begin
 if outcome not in ('done','declined','uncertain') then raise exception 'Invalid outcome'; end if;
 update public.elam_operations set status=outcome,finished_at=now() where id=op and actor=u and status='pending';
 if not found then raise exception 'Change already closed'; end if;
end $$;

create function public.elam_resolve(op uuid, applied boolean, note text) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin();
begin
 if length(trim(note)) not between 5 and 1000 then raise exception 'Supply a reconciliation note'; end if;
 update public.elam_operations set status=case when applied then 'verified_applied' else 'verified_not_applied' end,
 resolved_by=u,resolution=note,finished_at=now() where id=op and
 (status='uncertain' or (status='pending' and created_at<now()-interval '10 minutes'));
 if not found then raise exception 'This change is closed or still in progress'; end if;
end $$;

create function public.elam_save_business(op uuid, document jsonb) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin(); started text;
begin
 if jsonb_typeof(document)<>'object' or octet_length(document::text)>40000 then raise exception 'Invalid information'; end if;
 started:=public.elam_begin(op,'business','business',jsonb_build_object('open',document->'open','revision',md5(document::text)));
 if started='done' then return; elsif started<>'started' then raise exception 'Change in progress'; end if;
 update public.elam_business set details=document where singleton;
 perform public.elam_finish(op,'done');
end $$;

revoke all on function public.elam_require_admin(), public.elam_begin(uuid,text,text,jsonb), public.elam_finish(uuid,text), public.elam_resolve(uuid,boolean,text), public.elam_save_business(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.elam_begin(uuid,text,text,jsonb), public.elam_finish(uuid,text), public.elam_resolve(uuid,boolean,text), public.elam_save_business(uuid,jsonb) to authenticated;
commit;
