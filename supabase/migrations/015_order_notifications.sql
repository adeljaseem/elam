-- ELAM 2.6.7: private, transactional order notifications. Apply after 014.
-- Repeat-safe; no old order/event backfill, no payment or inventory RPC changes.
-- A provider acceptance is recorded as sent; this does not mean inbox delivery.
begin;

do $$ begin
 if to_regclass('public.elam_delivery_weight_rates') is null
  or to_regprocedure('public.elam_delivery_charge(text,text,integer)') is null
  or to_regprocedure('public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)') is null then
  raise exception 'Apply ELAM migrations 001-014 before migration 015';
 end if;
end $$;

create table if not exists public.elam_notification_installation (
 version integer primary key check(version=15),
 installed_at timestamptz not null default now()
);
alter table public.elam_notification_installation enable row level security;
revoke all on public.elam_notification_installation from public,anon,authenticated,service_role;
grant select on public.elam_notification_installation to service_role;

-- Existing orders retain version 0. Only orders created after installation opt
-- into the outbox. Re-running this script never opts old orders in.
alter table public.elam_upi_orders
 add column if not exists notification_version smallint not null default 0 check(notification_version in (0,1)),
 add column if not exists whatsapp_opt_in boolean not null default false,
 add column if not exists whatsapp_opt_in_at timestamptz,
 add column if not exists whatsapp_opt_in_version text;
alter table public.elam_upi_orders alter column notification_version set default 1;

create table if not exists public.elam_notification_events (
 id uuid primary key references public.elam_upi_events(id) on delete restrict,
 order_id uuid not null references public.elam_upi_orders(id) on delete restrict,
 sequence bigint generated always as identity unique,
 event text not null check(event in ('created','paid','payment_captured','confirmed',
  'preparing','cooking','packing','shipped','delivered','on_hold','cancelled','refunded','payment_review')),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 created_at timestamptz not null default now(),
 expanded_at timestamptz,
 expansion_reason text check(expansion_reason is null or expansion_reason in ('configured','test_mode_suppressed'))
);
create index if not exists elam_notification_events_unexpanded on public.elam_notification_events(sequence)
 where expanded_at is null;
create index if not exists elam_notification_events_order on public.elam_notification_events(order_id,sequence);

create table if not exists public.elam_notification_deliveries (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.elam_notification_events(id) on delete restrict,
 audience text not null check(audience in ('owner','customer')),
 channel text not null check(channel in ('email','telegram','whatsapp')),
 state text not null default 'pending' check(state in ('pending','processing','sent','skipped','failed','unknown')),
 attempts integer not null default 0 check(attempts between 0 and 6),
 next_attempt timestamptz not null default now(),
 first_attempt_at timestamptz,
 lease_id uuid,
 lease_until timestamptz,
 provider_id text check(provider_id is null or (length(provider_id) between 1 and 512 and provider_id ~ '^[A-Za-z0-9_.:/=+-]+$')),
 last_error text check(last_error is null or last_error ~ '^[a-z][a-z0-9_]{0,119}$'),
 created_at timestamptz not null default now(),
 completed_at timestamptz,
 retry_requested_at timestamptz,
 retry_requested_by uuid references auth.users(id) on delete restrict,
 unique(event_id,audience,channel),
 check(audience='owner' or channel in ('email','whatsapp')),
 constraint elam_notification_lease_state check(
  (state='processing' and lease_id is not null and lease_until is not null)
  or (state<>'processing' and lease_id is null and lease_until is null)),
 constraint elam_notification_completed_state check(
  (state in ('sent','skipped','failed','unknown') and completed_at is not null)
  or (state in ('pending','processing') and completed_at is null))
);
create index if not exists elam_notification_deliveries_due on public.elam_notification_deliveries(next_attempt,created_at)
 where state='pending';
create index if not exists elam_notification_deliveries_leases on public.elam_notification_deliveries(lease_until)
 where state='processing';
alter table public.elam_notification_events enable row level security;
alter table public.elam_notification_deliveries enable row level security;
revoke all on public.elam_notification_events,public.elam_notification_deliveries
 from public,anon,authenticated,service_role;
grant select on public.elam_notification_events,public.elam_notification_deliveries to service_role;
revoke all on sequence public.elam_notification_events_sequence_seq from public,anon,authenticated,service_role;

create or replace function public.elam_notification_snapshot() returns trigger
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; products jsonb;
begin
 if new.event not in ('created','paid','payment_captured','confirmed','preparing','cooking','packing',
  'shipped','delivered','on_hold','cancelled','refunded','payment_review') then return null; end if;
 select * into o from public.elam_upi_orders where id=new.order_id;
 if not found or o.notification_version<>1 then return null; end if;
 select coalesce(jsonb_agg(jsonb_build_object('product_name',l.product_name,'pack_name',l.pack_name,
  'quantity',l.quantity,'unit_paise',l.unit_paise) order by l.product_name,l.pack_name,l.id),'[]'::jsonb)
 into products from public.elam_upi_lines l where l.order_id=o.id;
 insert into public.elam_notification_events(id,order_id,event,created_at,snapshot)
 values(new.id,o.id,new.event,new.created_at,jsonb_build_object(
  'order_id',o.id,'order_no',o.order_no,
  'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'),
  'ticket',o.ticket,'customer_name',o.customer_name,'email',o.email,'phone',o.phone,
  'payment_status',o.payment_status,'stage',o.stage,'article',o.article,
  'subtotal_paise',o.subtotal_paise,'postage_paise',o.postage_paise,'total_paise',o.total_paise,
  'payment_provider',o.payment_provider,'gateway_mode',o.gateway_mode,
  'gateway_refunded_paise',o.gateway_refunded_paise,'gateway_refund_pending',o.gateway_refund_pending,
  'event_type',new.event,'event_at',new.created_at,'lines',products,'revision',o.revision,
  'whatsapp_opt_in',o.whatsapp_opt_in)) on conflict(id) do nothing;
 return null;
end $$;

-- Checkout inserts its created event BEFORE setting Razorpay mode/proof. A
-- deferred trigger sees final metadata and lines at commit, including test mode.
drop trigger if exists elam_notification_event_snapshot on public.elam_upi_events;
create constraint trigger elam_notification_event_snapshot after insert on public.elam_upi_events
 deferrable initially deferred for each row execute function public.elam_notification_snapshot();

create or replace function public.elam_notification_set_preferences(
 p_ticket uuid,p_proof_hash text,p_whatsapp boolean) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 if p_ticket is null or p_proof_hash is null or p_proof_hash !~ '^[0-9a-f]{64}$' or p_whatsapp is null then
  raise exception 'Invalid order notification preferences';
 end if;
 select * into o from public.elam_upi_orders where ticket=p_ticket for update;
 if not found or o.checkout_proof_hash is distinct from p_proof_hash then
  raise exception 'Order verification required';
 end if;
 update public.elam_upi_orders set whatsapp_opt_in=p_whatsapp,
  whatsapp_opt_in_at=case when p_whatsapp then coalesce(whatsapp_opt_in_at,clock_timestamp()) else null end,
  whatsapp_opt_in_version=case when p_whatsapp then 'order-updates-v1' else null end where id=o.id;
end $$;

-- Preserve the original checkout's recovery, retirement, payment and inventory
-- semantics while recording a new order's explicit consent in its transaction.
-- A recovered checkout never opts a customer back in after withdrawal.
create or replace function public.elam_checkout_place_with_notifications(
 p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,
 p_op uuid,p_proof_hash text,p_provider text,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare placed jsonb; recovered boolean; consent boolean; placed_order_id uuid;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 recovered:=exists(select from public.elam_upi_orders where client_operation=p_op);
 placed:=public.elam_checkout_place(p_lines,p_details,p_pin,p_expected_total,p_op,p_proof_hash,p_provider,p_mode);
 if not recovered then
  if p_details ? 'whatsapp_opt_in' and jsonb_typeof(p_details->'whatsapp_opt_in')<>'boolean' then
   raise exception 'Invalid order notification consent';
  end if;
  consent:=coalesce((p_details->>'whatsapp_opt_in')::boolean,false);
  perform public.elam_notification_set_preferences((placed->>'ticket')::uuid,lower(p_proof_hash),consent);
 end if;
 select id into strict placed_order_id from public.elam_upi_orders where client_operation=p_op;
 return placed||jsonb_build_object('order_id',placed_order_id);
end $$;

-- Remove the pre-release four-argument overload, if present, so PostgREST
-- resolves the new optional order filter unambiguously on repeat installation.
drop function if exists public.elam_notification_expand(text[],text[],boolean,integer);
create or replace function public.elam_notification_expand(
 p_owner_channels text[],p_customer_channels text[],p_allow_test boolean,p_limit integer default 50,
 p_order_id uuid default null)
returns integer language plpgsql security definer set search_path='' as $$
declare e public.elam_notification_events%rowtype; o public.elam_upi_orders%rowtype;
 target record; target_state text; reason text; expanded integer:=0; at_time timestamptz:=clock_timestamp();
begin
 if p_owner_channels is null or p_customer_channels is null or p_allow_test is null
  or p_limit is null or p_limit not between 1 and 200
  or exists(select from unnest(p_owner_channels) c where c is null or c not in ('email','telegram','whatsapp'))
  or exists(select from unnest(p_customer_channels) c where c is null or c not in ('email','whatsapp')) then
  raise exception 'Invalid notification channels';
 end if;
 for e in select * from public.elam_notification_events where expanded_at is null
  and (p_order_id is null or order_id=p_order_id)
  order by sequence limit p_limit for update skip locked loop
  if e.snapshot->>'gateway_mode'='test' and not p_allow_test then
   update public.elam_notification_events set expanded_at=at_time,expansion_reason='test_mode_suppressed' where id=e.id;
   expanded:=expanded+1; continue;
  end if;
  select * into strict o from public.elam_upi_orders where id=e.order_id;
  for target in select distinct 'owner'::text as audience,c as channel from unnest(p_owner_channels) c
   union select distinct 'customer'::text,c from unnest(p_customer_channels) c loop
   target_state:='pending'; reason:=null;
   if target.audience='customer' and target.channel='whatsapp' and not o.whatsapp_opt_in then
    target_state:='skipped'; reason:='consent_not_given';
   elsif target.audience='customer' and target.channel='email'
    and coalesce(e.snapshot->>'email','') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    target_state:='skipped'; reason:='recipient_unavailable';
   elsif target.audience='customer' and target.channel='whatsapp'
    and coalesce(e.snapshot->>'phone','') !~ '^[6-9][0-9]{9}$' then
    target_state:='skipped'; reason:='recipient_unavailable';
   end if;
   insert into public.elam_notification_deliveries(event_id,audience,channel,state,last_error,completed_at)
    values(e.id,target.audience,target.channel,target_state,reason,case when target_state='skipped' then at_time else null end)
    on conflict(event_id,audience,channel) do nothing;
  end loop;
  update public.elam_notification_events set expanded_at=at_time,expansion_reason='configured' where id=e.id;
  expanded:=expanded+1;
 end loop;
 return expanded;
end $$;

create or replace function public.elam_notification_claim(p_lease uuid,p_order_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.elam_notification_deliveries%rowtype; e public.elam_notification_events%rowtype;
 o public.elam_upi_orders%rowtype; at_time timestamptz:=clock_timestamp(); reason text; i integer;
begin
 if p_lease is null then raise exception 'Invalid notification lease'; end if;
 -- Obsolete pending retries must not hold a newer paid/shipped update behind a
 -- backoff timer. Active leases remain untouched; an in-flight send is not
 -- falsely reported as skipped.
 with obsolete as (
  select d.id,case when d.audience='customer' and d.channel='whatsapp' and not oo.whatsapp_opt_in
   then 'consent_withdrawn' else 'superseded_status' end as reason
  from public.elam_notification_deliveries d join public.elam_notification_events oe on oe.id=d.event_id
   join public.elam_upi_orders oo on oo.id=oe.order_id
  where d.state='pending' and (p_order_id is null or oe.order_id=p_order_id) and (
   (d.audience='customer' and d.channel='whatsapp' and not oo.whatsapp_opt_in)
   or (oe.event='created' and (oo.payment_status<>'pending' or oo.stage='cancelled' or oo.expires_at<=at_time))
   or (oe.event in ('paid','payment_captured') and (oo.payment_status<>'paid' or oo.stage='cancelled'
    or oo.gateway_refunded_paise>0 or oo.gateway_refund_pending))
   or (oe.event in ('confirmed','preparing','cooking','packing','shipped','delivered','on_hold')
    and (oo.stage<>oe.event or oo.payment_status<>'paid' or oo.gateway_refunded_paise>0 or oo.gateway_refund_pending
     or (oe.event='shipped' and oo.article is distinct from oe.snapshot->>'article')))
   or (oe.event='cancelled' and oo.stage<>'cancelled')
   or (oe.event='refunded' and oo.payment_status<>'refunded')
   or (oe.event='payment_review' and oo.payment_status<>'review'))
  order by oe.sequence,d.id limit 500 for update of d skip locked
 ) update public.elam_notification_deliveries d set state='skipped',last_error=obsolete.reason,
   lease_id=null,lease_until=null,completed_at=at_time from obsolete where d.id=obsolete.id;
 -- At most 100 obsolete/expired jobs are tidied in one call. Each claim remains
 -- short, and workers may immediately call again for a subsequent batch.
 for i in 1..100 loop
  select d.* into job from public.elam_notification_deliveries d
   join public.elam_notification_events ev on ev.id=d.event_id
   where (p_order_id is null or ev.order_id=p_order_id)
    and ((d.state='pending' and d.next_attempt<=at_time) or (d.state='processing' and d.lease_until<=at_time))
    and not exists(select from public.elam_notification_deliveries earlier
     join public.elam_notification_events previous on previous.id=earlier.event_id
     where previous.order_id=ev.order_id and previous.sequence<ev.sequence
      and earlier.audience=d.audience and earlier.channel=d.channel and earlier.state in ('pending','processing'))
   -- Keep event chronology, then prioritize the owner's immediate phone alert
   -- before email/customer copies when a short post-response drain is bounded.
   order by ev.sequence,case when d.audience='owner' then 0 else 1 end,
    case when d.audience='owner' then case d.channel when 'telegram' then 0 when 'whatsapp' then 1 else 2 end
     else case d.channel when 'email' then 0 else 1 end end,
    d.id limit 1 for update of d skip locked;
  if not found then return null; end if;
  select * into strict e from public.elam_notification_events where id=job.event_id;
  select * into strict o from public.elam_upi_orders where id=e.order_id;
  if job.state='processing' and (job.channel<>'email' or job.first_attempt_at<=at_time-interval '23 hours 59 minutes' or job.attempts>=6) then
   update public.elam_notification_deliveries set state='unknown',last_error='lease_expired_acceptance_unknown',
    lease_id=null,lease_until=null,completed_at=at_time where id=job.id;
   continue;
  end if;
  if job.channel='email' and job.first_attempt_at is not null and job.first_attempt_at<=at_time-interval '23 hours 59 minutes' then
   update public.elam_notification_deliveries set state='unknown',last_error='idempotency_window_expired',
    lease_id=null,lease_until=null,completed_at=at_time where id=job.id;
   continue;
  end if;
  reason:=null;
  if job.audience='customer' and job.channel='whatsapp' and not o.whatsapp_opt_in then
   reason:='consent_withdrawn';
  elsif e.event='created' and (o.payment_status<>'pending' or o.stage='cancelled' or o.expires_at<=at_time) then
   reason:='superseded_status';
  elsif e.event in ('paid','payment_captured') and (o.payment_status<>'paid' or o.stage='cancelled'
   or o.gateway_refunded_paise>0 or o.gateway_refund_pending) then
   reason:='superseded_status';
  elsif e.event in ('confirmed','preparing','cooking','packing','shipped','delivered','on_hold')
   and (o.stage<>e.event or o.payment_status<>'paid' or o.gateway_refunded_paise>0 or o.gateway_refund_pending
    or (e.event='shipped' and o.article is distinct from e.snapshot->>'article')) then
   reason:='superseded_status';
  elsif e.event='cancelled' and o.stage<>'cancelled' then reason:='superseded_status';
  elsif e.event='refunded' and o.payment_status<>'refunded' then reason:='superseded_status';
  elsif e.event='payment_review' and o.payment_status<>'review' then reason:='superseded_status';
  end if;
  if reason is not null then
   update public.elam_notification_deliveries set
    state=case when job.state='processing' then 'unknown' else 'skipped' end,
    last_error=case when job.state='processing' then 'lease_expired_acceptance_unknown' else reason end,
    lease_id=null,lease_until=null,completed_at=at_time where id=job.id;
   continue;
  end if;
  if job.attempts>=6 then
   update public.elam_notification_deliveries set state='failed',last_error='retry_limit_reached',
    lease_id=null,lease_until=null,completed_at=at_time where id=job.id;
   continue;
  end if;
  update public.elam_notification_deliveries set state='processing',lease_id=p_lease,
   lease_until=at_time+interval '90 seconds',attempts=attempts+1,
   first_attempt_at=coalesce(first_attempt_at,at_time),completed_at=null where id=job.id returning * into job;
  return to_jsonb(job)||jsonb_build_object('order_id',e.order_id,'event',e.event,'snapshot',e.snapshot,
   'idempotency_key','elam-notification-'||job.id::text,
   'whatsapp_opt_in',o.whatsapp_opt_in,'whatsapp_opt_in_at',o.whatsapp_opt_in_at);
 end loop;
 return null;
end $$;

create or replace function public.elam_notification_finish(
 p_id uuid,p_lease uuid,p_outcome text,p_provider_id text default null,p_error text default null,
 p_retry_after_seconds integer default null)
returns void language plpgsql security definer set search_path='' as $$
declare job public.elam_notification_deliveries%rowtype; at_time timestamptz:=clock_timestamp();
 outcome text; safe_error text; delay_minutes integer; retry_at timestamptz;
begin
 if p_id is null or p_lease is null or p_outcome is null or p_outcome not in ('sent','skipped','failed','unknown','retry') then
  raise exception 'Invalid notification lease result';
 end if;
 select * into job from public.elam_notification_deliveries
  where id=p_id and state='processing' and lease_id=p_lease and lease_until>at_time for update;
 if not found then return; end if;
 -- Persist codes only, never network exception text, customer data or tokens.
 safe_error:=case when p_error is null then null
  when p_error ~ '^[a-z][a-z0-9_]{0,119}$' then p_error else 'notification_provider_error' end;
 outcome:=p_outcome;
 if outcome='retry' and job.attempts>=6 then outcome:='failed'; safe_error:='retry_limit_reached'; end if;
 delay_minutes:=least(60,power(2,least(greatest(job.attempts-1,0),6))::integer);
 retry_at:=at_time+make_interval(secs=>greatest(delay_minutes*60,least(86400,greatest(0,coalesce(p_retry_after_seconds,0)))));
 -- Do not shorten a provider's embargo. A longer-than-supported wait needs
 -- manual review rather than an automatic send before the provider allows it.
 if outcome='retry' and p_retry_after_seconds>86400 then
  outcome:='failed'; safe_error:='provider_wait_requires_review';
 end if;
 -- Stop immediately if another attempt cannot fit inside Resend's 24-hour
 -- key retention (one minute reserved for clock/transmission skew). Leaving
 -- this pending until a long timer fires would block newer updates needlessly.
 if outcome='retry' and job.channel='email'
  and retry_at>=job.first_attempt_at+interval '23 hours 59 minutes' then
  outcome:='unknown'; safe_error:='idempotency_window_expired';
 end if;
 update public.elam_notification_deliveries set
  state=case when outcome='retry' then 'pending' else outcome end,
  lease_id=null,lease_until=null,
  next_attempt=case when outcome='retry' then retry_at else next_attempt end,
  provider_id=case when outcome='sent' and length(p_provider_id) between 1 and 512
   and p_provider_id ~ '^[A-Za-z0-9_.:/=+-]+$' then p_provider_id else provider_id end,
  last_error=case when outcome='sent' then null else safe_error end,
  completed_at=case when outcome='retry' then null else at_time end where id=job.id;
end $$;

create or replace function public.elam_notification_retry(
 p_id uuid,p_actor uuid,p_confirm_duplicate_risk boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare job public.elam_notification_deliveries%rowtype;
begin
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 select * into strict job from public.elam_notification_deliveries where id=p_id for update;
 if job.state not in ('failed','unknown') then raise exception 'Only failed or uncertain notifications can be retried'; end if;
 if (job.state='unknown' or job.first_attempt_at<=clock_timestamp()-interval '24 hours')
  and p_confirm_duplicate_risk is distinct from true then
  raise exception 'Confirm that another message may be sent';
 end if;
 update public.elam_notification_deliveries set state='pending',attempts=0,next_attempt=clock_timestamp(),
  first_attempt_at=null,lease_id=null,lease_until=null,provider_id=null,last_error='manual_retry_requested',
  completed_at=null,retry_requested_at=clock_timestamp(),retry_requested_by=p_actor where id=p_id;
end $$;

revoke all on function public.elam_notification_snapshot(),
 public.elam_notification_set_preferences(uuid,text,boolean),
 public.elam_checkout_place_with_notifications(jsonb,jsonb,text,integer,uuid,text,text,text),
 public.elam_notification_expand(text[],text[],boolean,integer,uuid),
 public.elam_notification_claim(uuid,uuid),public.elam_notification_finish(uuid,uuid,text,text,text,integer),
 public.elam_notification_retry(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.elam_notification_set_preferences(uuid,text,boolean),
 public.elam_checkout_place_with_notifications(jsonb,jsonb,text,integer,uuid,text,text,text),
 public.elam_notification_expand(text[],text[],boolean,integer,uuid),
 public.elam_notification_claim(uuid,uuid),public.elam_notification_finish(uuid,uuid,text,text,text,integer),
 public.elam_notification_retry(uuid,uuid,boolean) to service_role;

-- The owner explicitly supplied these public support contacts. Seed blank
-- values ONCE; retain existing contacts, and do not restore a later cleared one.
do $$ begin
 insert into public.elam_notification_installation(version) values(15) on conflict do nothing;
 if found then
  update public.elam_business set details=details
   ||case when nullif(btrim(details->>'supportPhone'),'') is null
    then jsonb_build_object('supportPhone','+91 62389 33779') else '{}'::jsonb end
   ||case when nullif(btrim(details->>'supportWhatsApp'),'') is null
    then jsonb_build_object('supportWhatsApp','916238933779') else '{}'::jsonb end;
 end if;
end $$;

notify pgrst,'reload schema';
commit;
