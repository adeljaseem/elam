-- ELAM 2.5.2: repeatable upgrade of the existing database to migrations 001-013.
-- Run this entire file in the EXISTING Supabase project's SQL Editor as its owner.
-- This is an upgrade helper, not a replacement for the numbered migrations.
-- Supported starting checkpoints: complete 001-008, 001-009, 001-010, 001-011, 001-012, 001-013.
-- Existing rows, private payment references and inventory are retained. Only
-- missing original 009-013 migration bodies are run. 009 retains its documented cancelled-payment repair.
-- A completed 001-013 database is checked but receives no schema or data rewrite.
-- Unknown/custom/partially applied ELAM schemas cause a clear error and no committed changes.
-- Ownership, extra platform ACLs, sequence positions and row contents are not fingerprinted.
-- NOT NULL is checked through pg_attribute.attnotnull rather than version-specific
-- standalone NOT NULL constraint entries (PostgreSQL 18+).
-- API execution privileges for payment RPCs are checked explicitly after the upgrade.
-- If this fails, do not reset data or remove checks: retain the error for review.

begin;
set local search_path=pg_catalog,public;
set local lock_timeout='10s';
-- Same transaction lock as checkout and inventory writes; avoid concurrent reservations.
select pg_advisory_xact_lock(6947321,2200);
create temporary table elam_252_upgrade_session (checkpoint integer) on commit drop;

create function pg_temp.elam_252_schema_fingerprint() returns text
language sql stable set search_path=pg_catalog,public as $fingerprint$
select md5(jsonb_build_object(
 'tables',coalesce((select jsonb_agg(jsonb_build_object(
  'name',c.relname,'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
  'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
    'not_null',a.attnotnull,'identity',a.attidentity,'generated',a.attgenerated,
    'default',pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
   from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
   where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
  'constraints',(select jsonb_agg(jsonb_build_object('name',k.conname,'type',k.contype,
    'definition',pg_get_constraintdef(k.oid),'validated',k.convalidated) order by k.conname)
   from pg_constraint k where k.conrelid=c.oid and k.contype<>'n'),
  'indexes',(select jsonb_agg(jsonb_build_object('name',ic.relname,'definition',pg_get_indexdef(i.indexrelid)) order by ic.relname)
   from pg_index i join pg_class ic on ic.oid=i.indexrelid where i.indrelid=c.oid),
  'triggers',(select jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,
    'definition',pg_get_triggerdef(t.oid)) order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal),
  'policies',(select jsonb_agg(jsonb_build_object('name',p.polname,'permissive',p.polpermissive,'command',p.polcmd,
    'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid),
    'roles',(select jsonb_agg(coalesce(r.rolname,'PUBLIC') order by coalesce(r.rolname,'PUBLIC'))
     from unnest(p.polroles) as pr(id) left join pg_roles r on r.oid=pr.id)) order by p.polname)
   from pg_policy p where p.polrelid=c.oid)
 ) order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relname like 'elam\_%' escape '\' and c.relkind in ('r','p','v','m','f')),'[]'::jsonb),
 'functions',coalesce((select jsonb_agg(jsonb_build_object(
  'name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),'returns',pg_get_function_result(p.oid),
  'body_hash',md5(p.prosrc),'language',l.lanname,'definer',p.prosecdef,'strict',p.proisstrict,
  'volatility',p.provolatile,'parallel',p.proparallel,'config',p.proconfig,
  'defaults',pg_get_expr(p.proargdefaults,0)
 ) order by p.proname,pg_get_function_identity_arguments(p.oid))
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where n.nspname='public' and p.proname like 'elam\_%' escape '\'),'[]'::jsonb)
)::text)
$fingerprint$;

do $elam_upgrade$
declare
 current_fingerprint text;
 checkpoint integer;
 relation_name text;
 function_signature text;
begin
 -- Lock every existing ELAM table in stable order before inspecting or changing schema.
 for relation_name in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname like 'elam\_%' escape '\' and c.relkind in ('r','p')
  order by c.relname
 loop
  execute format('lock table public.%I in share row exclusive mode',relation_name);
 end loop;
 current_fingerprint:=pg_temp.elam_252_schema_fingerprint();
 checkpoint:=case current_fingerprint
  when '778343256042ecfe236745a7bda044a6' then 8
  when '17a5ee75a0f80eb353c6d2301137cd9a' then 9
  when 'e215eb28d8271a0245a33a18311b0cdf' then 10
  when '4393716c59f0a689b86e3ee9dd640932' then 11
  when '767044561a226a506c720c6a756fab8b' then 12
  when '852c6cb2136269f4e88ecf8c811890ab' then 13
  else null end;
 if checkpoint is null then
  raise exception 'ELAM upgrade stopped: the database is not a complete supported 001-008 through 001-013 checkpoint.'
   using detail='The ELAM schema is incomplete, older, customised, or differs from the published migrations. No upgrade changes were committed.',
    hint='Do not reset the database or rerun all migrations. Share this error and the existing migration history for review.';
 end if;
 -- Reject unsafe/custom API grants before replacing any existing RPC body.
 foreach function_signature in array array[
  'public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)',
  'public.elam_checkout_retire(uuid,text)',
  'public.elam_upi_place(jsonb,jsonb,text,integer,uuid)',
  'public.elam_upi_quote(jsonb,text)',
  'public.elam_upi_confirm(uuid,text,uuid,uuid)',
  'public.elam_upi_refund(uuid,text,uuid,uuid)',
  'public.elam_gateway_claim(uuid,text,uuid)',
  'public.elam_gateway_mark_uncertain(uuid,uuid,boolean)',
  'public.elam_gateway_bind(uuid,text,text,integer,text,text)',
  'public.elam_gateway_check_claim(uuid,text)',
  'public.elam_gateway_reset_creation(uuid,text,uuid)',
  'public.elam_gateway_apply(text,text,text,integer,text,text,integer,boolean,text,text)',
  'public.elam_gateway_resume(uuid,uuid,uuid)',
  'public.elam_gateway_enqueue(text,text,text,text,text)',
  'public.elam_gateway_inbox_claim(text,uuid)',
  'public.elam_gateway_inbox_finish(text,uuid,boolean,text)'
 ] loop
  if to_regprocedure(function_signature) is not null and
   (not has_function_privilege('service_role',function_signature,'EXECUTE')
    or has_function_privilege('anon',function_signature,'EXECUTE')
    or has_function_privilege('authenticated',function_signature,'EXECUTE')) then
   raise exception 'ELAM payment RPC privileges differ from the supported setup: %',function_signature
    using hint='No upgrade changes were committed. Review custom grants before using checkout.';
  end if;
 end loop;
 insert into pg_temp.elam_252_upgrade_session values(checkpoint);
 raise notice 'ELAM database checkpoint: migrations through %',lpad(checkpoint::text,3,'0');

 if checkpoint<9 then
  raise notice 'Applying original migration 009';
  execute $elam_m9$
-- ELAM 2.5.0. Apply after 008; do not modify already-applied migrations.
-- Late credits on cancelled orders require review, and expired holds cannot
-- permanently hide the last pack. Inventory remains server-owned and atomic.

alter table public.elam_upi_orders
 add column inventory_committed boolean not null default false;

-- A completed refund does not establish whether stock was ever consumed.
-- Older review-only refunds have no paid event and must not manufacture stock.
update public.elam_upi_orders o set inventory_committed=true
 where payment_status='paid' or (payment_status='refunded' and exists(
  select 1 from public.elam_upi_events e where e.order_id=o.id and e.event='paid'
 ));

-- Repair the known legacy state without rewriting stock or losing the credit.
with repaired as (
 update public.elam_upi_orders set payment_status='review',revision=revision+1,updated_at=now()
 where payment_status='paid' and stage='cancelled' returning id
)
insert into public.elam_upi_events(order_id,event,note)
 select id,'payment_review','Previously verified payment on a cancelled order; review and refund if appropriate. Existing consumed stock is retained.'
 from repaired;

alter table public.elam_upi_orders add constraint elam_upi_paid_inventory_check
 check(payment_status<>'paid' or (inventory_committed and stage<>'cancelled'));

create or replace function public.elam_upi_confirm(p_id uuid,p_utr text,p_actor uuid,p_op uuid) returns text
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; locked_pack record; unavailable boolean:=false;
 replay public.elam_upi_events%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null then raise exception 'An operation reference is required'; end if;
 if p_utr is null or p_utr !~ '^[A-Za-z0-9/-]{6,64}$' then raise exception 'Enter the bank transaction reference'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 select * into replay from public.elam_upi_events where operation=p_op;
 if found then
  if replay.order_id<>p_id or replay.actor is distinct from p_actor
   or replay.event not in ('paid','payment_review') or o.payment_utr is distinct from p_utr
   then raise exception 'This operation reference was used for another action'; end if;
  return o.payment_status;
 end if;
 if o.payment_status not in ('pending','expired','review') then raise exception 'Payment already resolved'; end if;
 if o.payment_utr is not null and o.payment_utr<>p_utr then raise exception 'Use the previously recorded bank transaction reference'; end if;
 if o.payment_status='pending' and o.expires_at<=clock_timestamp() then
  perform public.elam_upi_release_expired();
  select * into o from public.elam_upi_orders where id=p_id;
 end if;

 -- Cancellation is an explicit fulfilment decision. A bank credit must not
 -- silently reopen the order or consume stock that has already been released.
 if o.stage='cancelled' then
  update public.elam_upi_orders set payment_status='review',payment_utr=p_utr,verified_by=p_actor,
   verified_at=now(),updated_at=now(),revision=revision+1 where id=p_id;
  insert into public.elam_upi_events(order_id,event,note,actor,operation)
   values(p_id,'payment_review','Bank credit verified after cancellation; arrange a refund. The order has not been reopened.',p_actor,p_op);
  return 'review';
 end if;

 for locked_pack in select p.id from public.elam_packs p join public.elam_upi_lines x on x.pack_id=p.id
  where x.order_id=p_id order by p.id for update of p loop null; end loop;
 if not o.inventory_committed then
  if o.payment_status='pending' then
   update public.elam_packs p set reserved=p.reserved-l.quantity,stock_on_hand=p.stock_on_hand-l.quantity
    from public.elam_upi_lines l where l.order_id=p_id and l.pack_id=p.id;
  else
   select exists(select from public.elam_upi_lines x join public.elam_packs p on p.id=x.pack_id
    where x.order_id=p_id and p.stock_on_hand-p.reserved<x.quantity) into unavailable;
   if unavailable then
    update public.elam_upi_orders set payment_status='review',payment_utr=p_utr,verified_by=p_actor,
     verified_at=now(),updated_at=now(),revision=revision+1 where id=p_id;
    insert into public.elam_upi_events(order_id,event,note,actor,operation)
     values(p_id,'payment_review','Late bank credit verified; stock unavailable, arrange fulfilment or refund',p_actor,p_op);
    return 'review';
   end if;
   update public.elam_packs p set stock_on_hand=p.stock_on_hand-l.quantity
    from public.elam_upi_lines l where l.order_id=p_id and l.pack_id=p.id;
  end if;
 end if;
 update public.elam_upi_orders set payment_status='paid',payment_utr=p_utr,verified_by=p_actor,verified_at=now(),
  inventory_committed=true,updated_at=now(),revision=revision+1 where id=p_id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation) values(p_id,'paid','Bank credit checked',p_actor,p_op);
 return 'paid';
end $$;

create or replace function public.elam_upi_refund(p_id uuid,p_reference text,p_actor uuid,p_op uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; replay public.elam_upi_events%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null then raise exception 'An operation reference is required'; end if;
 if length(trim(coalesce(p_reference,''))) not between 6 and 100 then raise exception 'Enter the actual bank refund reference'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 select * into replay from public.elam_upi_events where operation=p_op;
 if found then
  if replay.order_id<>p_id or replay.actor is distinct from p_actor or replay.event<>'refunded'
   or replay.note<>'Actual bank refund reference: '||trim(p_reference)
   then raise exception 'This operation reference was used for another action'; end if;
  return;
 end if;
 if o.payment_status not in ('paid','review') or o.stage in ('shipped','delivered')
  then raise exception 'Only unshipped verified payments can be marked refunded'; end if;
 update public.elam_upi_orders set payment_status='refunded',stage='cancelled',updated_at=now(),revision=revision+1 where id=p_id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation)
  values(p_id,'refunded','Actual bank refund reference: '||trim(p_reference),p_actor,p_op);
 -- A financial refund never implies a physical return. The inventory_committed
 -- flag remains an audit record; inspect jars before a separate stock addition.
end $$;

create or replace function public.elam_upi_quote(p_lines jsonb,p_pin text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype;
 postage integer; subtotal bigint:=0; jars integer:=0; grams integer:=0;
 count_lines integer; ids uuid[]; max_grams integer;
begin
 -- Match all other inventory writes before touching rows. This lock is also
 -- safely reused by the nested expiry function in the same transaction.
 perform pg_advisory_xact_lock(6947321,2200);
 perform public.elam_upi_release_expired();
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
  then raise exception 'Your bag is empty or invalid'; end if;
 postage:=public.elam_upi_postage(p_pin,'Kerala');
 select max_weight_grams into strict max_grams from public.elam_delivery_regions where state_code='KL';
 select count(*),array_agg((x->>'pack')::uuid order by x->>'pack') into count_lines,ids
 from jsonb_array_elements(p_lines) x
 where jsonb_typeof(x)='object' and (x->>'pack') ~ '^[0-9a-f-]{36}$'
  and jsonb_typeof(x->'quantity')='number' and (x->>'quantity') ~ '^[1-9][0-9]?$';
 if count_lines<>jsonb_array_length(p_lines) or count_lines<>(select count(distinct i) from unnest(ids) i)
  then raise exception 'Invalid or repeated pack'; end if;
 for r in select (x->>'pack')::uuid as pack,(x->>'quantity')::integer as qty
  from jsonb_array_elements(p_lines) x loop
  if r.qty>10 then raise exception 'Limit each jar quantity to ten'; end if;
  select * into p from public.elam_packs where id=r.pack;
  if not found or p.deleted_at is not null or p.size_conflict or not p.active or p.stock_on_hand-p.reserved<r.qty then raise exception 'A pack has sold out'; end if;
  select * into product from public.elam_products where id=p.product_id;
  if not found or product.deleted_at is not null or not product.published
   then raise exception 'This variety is unavailable for this PIN'; end if;
  subtotal:=subtotal+p.price_paise::bigint*r.qty;
  jars:=jars+r.qty; grams:=grams+p.shipping_grams*r.qty;
  if jars>10 or grams>max_grams then raise exception 'Parcel exceeds the configured weight or quantity limit'; end if;
  if subtotal+postage>10000000 then raise exception 'Order total too large'; end if;
 end loop;
 return jsonb_build_object('subtotal',subtotal,'postage',postage,'total',subtotal+postage);
end $$;

revoke all on function public.elam_upi_confirm(uuid,text,uuid,uuid),
 public.elam_upi_refund(uuid,text,uuid,uuid),public.elam_upi_quote(jsonb,text),
 public.elam_upi_release_expired() from public,anon,authenticated;
grant execute on function public.elam_upi_confirm(uuid,text,uuid,uuid),
 public.elam_upi_refund(uuid,text,uuid,uuid),public.elam_upi_quote(jsonb,text),
 public.elam_upi_release_expired() to service_role;

-- pg_cron is optional. Do not require extension installation permissions just
-- to upgrade the shop. If available, keep one named every-minute cleanup job.
-- Availability reads/quotes also clean holds; the authenticated HTTP endpoint
-- is available for a host scheduler when pg_cron is not installed.
do $$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  begin
   execute $cron$select cron.schedule('elam-release-expired-reservations','* * * * *',
    'select public.elam_upi_release_expired();')$cron$;
  exception when insufficient_privilege or undefined_function or invalid_schema_name then
   raise notice 'Expiry job not installed. Configure the authenticated maintenance endpoint with your host scheduler.';
  end;
 end if;
end $$;
$elam_m9$;
 end if;

 if checkpoint<10 then
  raise notice 'Applying original migration 010';
  execute $elam_m10$
-- ELAM 2.5.0: authenticated checkout recovery and Razorpay reconciliation.
-- Apply after 009. Only server-side service_role clients may invoke these RPCs.
-- Provider HTTP/signature validation belongs to the server before applying an
-- observation here; amount, identity, mode and state are checked again below.

alter table public.elam_upi_orders
 add column payment_provider text not null default 'manual_upi' check(payment_provider in ('manual_upi','razorpay')),
 add column gateway_mode text check(gateway_mode in ('test','live')),
 add column checkout_proof_hash text check(checkout_proof_hash ~ '^[0-9a-f]{64}$'),
 add column gateway_order_id text unique check(gateway_order_id ~ '^order_[A-Za-z0-9]{6,80}$'),
 add column gateway_payment_id text unique check(gateway_payment_id ~ '^pay_[A-Za-z0-9]{6,80}$'),
 add column gateway_receipt text generated always as ('elam_'||replace(id::text,'-','')) stored unique,
 add column gateway_create_state text not null default 'idle' check(gateway_create_state in ('idle','creating','uncertain','ready')),
 add column gateway_lease uuid,
 add column gateway_lease_until timestamptz,
 add column gateway_refunded_paise integer not null default 0 check(gateway_refunded_paise between 0 and total_paise),
 add column gateway_refund_pending boolean not null default false,
 add column gateway_last_checked_at timestamptz,
 add column gateway_check_after timestamptz;

alter table public.elam_upi_orders add constraint elam_gateway_mode_check
 check((payment_provider='manual_upi' and gateway_mode is null)
  or (payment_provider='razorpay' and gateway_mode in ('test','live') and gateway_mode is not null));
alter table public.elam_upi_orders add constraint elam_gateway_identity_check
 check(payment_provider='razorpay' or (gateway_order_id is null and gateway_payment_id is null
  and gateway_refunded_paise=0 and not gateway_refund_pending));

-- Financial review can pause an unshipped order or preserve already-shipped
-- history. A partial/pending refund must not leave an order eligible to ship.
do $$ declare c record; replaced boolean:=false; begin
 for c in select conname from pg_constraint
  where conrelid='public.elam_upi_orders'::regclass and contype='c'
   and pg_get_constraintdef(oid)=$legacy$CHECK (((stage = ANY (ARRAY['received'::text, 'cancelled'::text])) OR (payment_status = ANY (ARRAY['paid'::text, 'refunded'::text]))))$legacy$ loop
  execute format('alter table public.elam_upi_orders drop constraint %I',c.conname);
  replaced:=true;
 end loop;
 if not replaced then raise exception 'Expected legacy fulfilment constraint was not found. Review the schema before applying migration 010'; end if;
end $$;
alter table public.elam_upi_orders add constraint elam_upi_fulfilment_payment_check
 check(stage in ('received','cancelled') or payment_status in ('paid','refunded')
  or (payment_status='review' and stage in ('on_hold','shipped','delivered')));

create table public.elam_gateway_events (
 event_key text primary key check(length(event_key) between 1 and 240),
 payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'),
 order_id uuid not null references public.elam_upi_orders(id) on delete restrict,
 event_type text not null check(event_type in ('captured','refunded','authorized','failed')),
 created_at timestamptz not null default now()
);
create index elam_gateway_events_order on public.elam_gateway_events(order_id,created_at);
alter table public.elam_gateway_events enable row level security;
revoke all on public.elam_gateway_events from public,anon,authenticated,service_role;
grant select on public.elam_gateway_events to service_role;

create function public.elam_checkout_place(p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,
 p_op uuid,p_proof_hash text,p_provider text,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; placed jsonb;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_op is null or p_proof_hash is null or p_proof_hash !~* '^[0-9a-f]{64}$'
  then raise exception 'A valid checkout recovery proof is required'; end if;
 if p_provider is null or p_provider not in ('manual_upi','razorpay')
  or (p_provider='manual_upi' and p_mode is not null)
  or (p_provider='razorpay' and (p_mode is null or p_mode not in ('test','live')))
  then raise exception 'Invalid payment provider or mode'; end if;
 select * into o from public.elam_upi_orders where client_operation=p_op for update;
 if found then
  if o.checkout_proof_hash is distinct from lower(p_proof_hash) then raise exception 'Checkout recovery proof did not match'; end if;
  return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'));
 end if;
 placed:=public.elam_upi_place(p_lines,p_details,p_pin,p_expected_total,p_op);
 update public.elam_upi_orders set payment_provider=p_provider,gateway_mode=p_mode,
  checkout_proof_hash=lower(p_proof_hash) where client_operation=p_op returning * into strict o;
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'));
end $$;

create function public.elam_gateway_claim(p_ticket uuid,p_mode text,p_lease uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_mode is null or p_mode not in ('test','live') or p_lease is null then raise exception 'Invalid gateway mode or lease'; end if;
 perform public.elam_upi_release_expired();
 select * into strict o from public.elam_upi_orders where ticket=p_ticket for update;
 if o.payment_provider<>'razorpay' or o.gateway_mode is distinct from p_mode then raise exception 'Payment provider or mode did not match'; end if;
 if o.payment_status in ('paid','review','refunded') then return jsonb_build_object('action','resolved','order',to_jsonb(o)); end if;
 if o.stage='cancelled' or o.payment_status='expired' or o.expires_at<=clock_timestamp()
  then return jsonb_build_object('action','expired','order',to_jsonb(o)); end if;
 if o.gateway_order_id is not null then return jsonb_build_object('action','ready','order',to_jsonb(o)); end if;
 if o.gateway_create_state='creating' and o.gateway_lease_until>clock_timestamp()
  then return jsonb_build_object('action','wait','order',to_jsonb(o)); end if;
 if o.gateway_create_state in ('uncertain','creating') then
  update public.elam_upi_orders set gateway_create_state='uncertain',updated_at=now() where id=o.id returning * into o;
  return jsonb_build_object('action','reconcile','order',to_jsonb(o));
 end if;
 update public.elam_upi_orders set gateway_create_state='creating',gateway_lease=p_lease,
  gateway_lease_until=clock_timestamp()+interval '60 seconds',updated_at=now() where id=o.id returning * into o;
 return jsonb_build_object('action','create','order',to_jsonb(o));
end $$;

create function public.elam_gateway_mark_uncertain(p_id uuid,p_lease uuid,p_retry_safe boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_lease is null or p_retry_safe is null then raise exception 'Invalid gateway lease result'; end if;
 update public.elam_upi_orders set gateway_create_state=case when p_retry_safe then 'idle' else 'uncertain' end,
  gateway_lease=case when p_retry_safe then null else gateway_lease end,
  gateway_lease_until=case when p_retry_safe then null else gateway_lease_until end,updated_at=now()
 where id=p_id and payment_provider='razorpay' and gateway_order_id is null
  and gateway_create_state='creating' and gateway_lease=p_lease;
 -- A stale worker must never undo a newer bound order or another worker's lease.
end $$;

create function public.elam_gateway_bind(p_id uuid,p_provider_order text,p_mode text,p_amount integer,
 p_currency text,p_receipt text) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_provider_order is null or p_provider_order !~ '^order_[A-Za-z0-9]{6,80}$' then raise exception 'Invalid Razorpay order'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 if o.payment_provider<>'razorpay' or o.gateway_mode is distinct from p_mode
  or p_amount is distinct from o.total_paise or p_currency is distinct from 'INR'
  or p_receipt is distinct from o.gateway_receipt then raise exception 'Gateway order details did not match'; end if;
 if o.gateway_order_id is not null and o.gateway_order_id<>p_provider_order then raise exception 'A different gateway order is already bound'; end if;
 update public.elam_upi_orders set gateway_order_id=p_provider_order,gateway_create_state='ready',
  gateway_lease=null,gateway_lease_until=null,updated_at=now() where id=o.id;
end $$;

create function public.elam_gateway_check_claim(p_ticket uuid,p_mode text) returns boolean
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 select * into strict o from public.elam_upi_orders where ticket=p_ticket for update;
 if o.payment_provider<>'razorpay' or o.gateway_mode is distinct from p_mode then raise exception 'Payment provider or mode did not match'; end if;
 if o.gateway_check_after is not null and o.gateway_check_after>clock_timestamp() then return false; end if;
 update public.elam_upi_orders set gateway_check_after=clock_timestamp()+interval '8 seconds' where id=o.id;
 return true;
end $$;

-- Only an explicit administrator action may reset an uncertain create after a
-- server-side provider search has confirmed no matching order exists. Regular
-- customer retries never invoke this function or create a second order blindly.
create function public.elam_gateway_reset_creation(p_ticket uuid,p_mode text,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 select * into strict o from public.elam_upi_orders where ticket=p_ticket for update;
 if o.payment_provider<>'razorpay' or o.gateway_mode is distinct from p_mode then raise exception 'Payment provider or mode did not match'; end if;
 if o.gateway_order_id is not null or o.gateway_create_state not in ('uncertain','creating')
  or o.gateway_lease_until is null or o.gateway_lease_until+interval '1 minute'>clock_timestamp()
  or o.payment_status<>'pending' or o.stage='cancelled' or o.expires_at<=clock_timestamp()
  then raise exception 'Gateway creation cannot be reset yet'; end if;
 update public.elam_upi_orders set gateway_create_state='idle',gateway_lease=null,gateway_lease_until=null,updated_at=now()
  where id=o.id;
 insert into public.elam_upi_events(order_id,event,note,actor)
  values(o.id,'payment_setup_reset','Payment setup reset after administrator checked the provider for an existing order',p_actor);
end $$;

create function public.elam_gateway_apply(p_provider_order text,p_payment text,p_mode text,p_amount integer,
 p_currency text,p_status text,p_refunded integer,p_refund_pending boolean,p_event_key text,p_payload_hash text)
returns text language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; previous public.elam_gateway_events%rowtype;
 locked_pack record; unavailable boolean:=false; next_refunded integer; next_pending boolean;
 next_status text; next_stage text; committed boolean; event_name text; event_note text;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_provider_order is null or p_provider_order !~ '^order_[A-Za-z0-9]{6,80}$'
  or p_payment is null or p_payment !~ '^pay_[A-Za-z0-9]{6,80}$'
  or p_mode is null or p_mode not in ('test','live')
  or p_status is null or p_status not in ('captured','refunded','authorized','failed')
  or p_event_key is null or length(p_event_key) not between 1 and 240
  or p_payload_hash is null or p_payload_hash !~* '^[0-9a-f]{64}$'
  or p_refunded is null or p_refunded<0 or p_refund_pending is null
  then raise exception 'Invalid gateway payment observation'; end if;
 perform public.elam_upi_release_expired();
 select * into strict o from public.elam_upi_orders where gateway_order_id=p_provider_order for update;
 if o.payment_provider<>'razorpay' or o.gateway_mode is distinct from p_mode
  or p_amount is distinct from o.total_paise or p_currency is distinct from 'INR'
  or p_refunded>o.total_paise then raise exception 'Gateway payment details did not match'; end if;
 if p_status in ('authorized','failed') and (p_refunded>0 or p_refund_pending)
  then raise exception 'An uncaptured payment cannot contain a refund'; end if;

 select * into previous from public.elam_gateway_events where event_key=p_event_key;
 if found then
  if previous.order_id<>o.id or previous.payload_hash<>lower(p_payload_hash)
   then raise exception 'Gateway event reference was reused with a different payload'; end if;
  update public.elam_upi_orders set gateway_last_checked_at=clock_timestamp() where id=o.id;
  return o.payment_status;
 end if;
 insert into public.elam_gateway_events(event_key,payload_hash,order_id,event_type)
  values(p_event_key,lower(p_payload_hash),o.id,p_status);

 -- Failed/authorized attempts neither bind a final payment ID nor mark paid.
 -- This allows a later successful attempt with a different provider payment ID.
 if p_status in ('authorized','failed') then
  update public.elam_upi_orders set gateway_last_checked_at=clock_timestamp() where id=o.id;
  if o.payment_status in ('pending','expired') and o.stage<>'cancelled' then
   insert into public.elam_upi_events(order_id,event,note) values(o.id,
    case when p_status='authorized' then 'payment_authorized' else 'payment_failed' end,
    case when p_status='authorized' then 'Payment authorized; awaiting confirmed capture'
     else 'A payment attempt failed. Check the payment page before trying again.' end);
  end if;
  return o.payment_status;
 end if;

 if o.gateway_payment_id is not null and o.gateway_payment_id<>p_payment
  then raise exception 'A different captured payment is already bound; review the provider account'; end if;
 next_refunded:=greatest(o.gateway_refunded_paise,p_refunded);
 -- Never let a stale snapshot reduce processed refunds or clear a pending
 -- refund when its processed total is older than the total already stored.
 next_pending:=case when next_refunded=o.total_paise then false
  when p_refunded<o.gateway_refunded_paise then o.gateway_refund_pending or p_refund_pending
  else p_refund_pending end;
 next_status:=o.payment_status; next_stage:=o.stage; committed:=o.inventory_committed;

 if o.payment_status='refunded' or next_refunded=o.total_paise then
  -- A refund may arrive before the capture webhook. Release held jars without
  -- first consuming them; physical stock already consumed is never auto-added.
  if o.payment_status='pending' and not committed then
   update public.elam_packs p set reserved=p.reserved-l.quantity from public.elam_upi_lines l
    where l.order_id=o.id and l.pack_id=p.id;
  end if;
  next_status:='refunded';
  next_stage:=case when o.stage in ('shipped','delivered') then o.stage else 'cancelled' end;
  next_refunded:=o.total_paise; next_pending:=false;
  event_name:='refunded'; event_note:='Full Razorpay refund confirmed';
 elsif next_refunded>0 or next_pending or p_status='refunded' then
  if o.payment_status='pending' and not committed then
   update public.elam_packs p set reserved=p.reserved-l.quantity from public.elam_upi_lines l
    where l.order_id=o.id and l.pack_id=p.id;
  end if;
  next_status:='review';
  next_stage:=case when o.stage in ('cancelled','shipped','delivered') then o.stage else 'on_hold' end;
  event_name:='payment_review'; event_note:=case when next_pending
   then 'Razorpay refund is processing; fulfilment requires review'
   else 'Razorpay reported a partial refund; fulfilment requires review' end;
 elsif o.payment_status in ('paid','review') then
  -- A duplicate capture must not reopen cancelled/stock/refund review states.
  null;
 elsif o.stage='cancelled' then
  next_status:='review';
  event_name:='payment_review'; event_note:='Payment captured after cancellation; arrange a refund. Fulfilment has not been reopened.';
 else
  for locked_pack in select p.id from public.elam_packs p join public.elam_upi_lines x on x.pack_id=p.id
   where x.order_id=o.id order by p.id for update of p loop null; end loop;
  if not committed then
   if o.payment_status='pending' then
    update public.elam_packs p set reserved=p.reserved-l.quantity,stock_on_hand=p.stock_on_hand-l.quantity
     from public.elam_upi_lines l where l.order_id=o.id and l.pack_id=p.id;
    committed:=true;
   else
    select exists(select from public.elam_upi_lines x join public.elam_packs p on p.id=x.pack_id
     where x.order_id=o.id and p.stock_on_hand-p.reserved<x.quantity) into unavailable;
    if unavailable then
     next_status:='review'; event_name:='payment_review';
     event_note:='Payment captured after the reservation ended; stock is unavailable. Arrange a refund.';
    else
     update public.elam_packs p set stock_on_hand=p.stock_on_hand-l.quantity
      from public.elam_upi_lines l where l.order_id=o.id and l.pack_id=p.id;
     committed:=true;
    end if;
   end if;
  end if;
  if committed then next_status:='paid'; event_name:='paid'; event_note:='Razorpay payment captured and verified'; end if;
 end if;

 update public.elam_upi_orders set payment_status=next_status,stage=next_stage,inventory_committed=committed,
  gateway_payment_id=p_payment,payment_utr=p_payment,verified_by=null,verified_at=coalesce(verified_at,now()),
  gateway_refunded_paise=next_refunded,gateway_refund_pending=next_pending,gateway_last_checked_at=clock_timestamp(),
  updated_at=now(),revision=revision+case when payment_status is distinct from next_status or stage is distinct from next_stage
   or inventory_committed is distinct from committed or gateway_payment_id is distinct from p_payment
   or gateway_refunded_paise<>next_refunded or gateway_refund_pending<>next_pending then 1 else 0 end
  where id=o.id;
 if event_name is not null and (o.payment_status is distinct from next_status or o.stage is distinct from next_stage
  or o.gateway_refunded_paise<>next_refunded or o.gateway_refund_pending<>next_pending) then
  insert into public.elam_upi_events(order_id,event,note) values(o.id,event_name,event_note);
 end if;
 return next_status;
end $$;

-- Reopening fulfilment is an explicit, audited administrator decision after the
-- application fetches the latest provider state and confirms customer agreement.
-- Observation retries alone never invoke this function or leave review.
create function public.elam_gateway_resume(p_id uuid,p_actor uuid,p_op uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; prior public.elam_operations%rowtype;
 locked_pack record; unavailable boolean;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null then raise exception 'An operation reference is required'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 select * into prior from public.elam_operations where id=p_op;
 if found then
  if prior.actor<>p_actor or prior.resource<>'order:'||p_id::text or prior.action<>'gateway_resume'
   or prior.status<>'done' or prior.details->>'payment_id' is distinct from o.gateway_payment_id
   then raise exception 'This operation reference was used for another action'; end if;
  return;
 end if;
 if o.payment_provider<>'razorpay' or o.payment_status<>'review'
  or o.gateway_payment_id is null or o.verified_at is null
  or o.gateway_refunded_paise<>0 or o.gateway_refund_pending
  or o.stage not in ('received','on_hold','cancelled')
  then raise exception 'Only an unrefunded verified payment in review can resume fulfilment'; end if;
 if not o.inventory_committed then
  for locked_pack in select p.id from public.elam_packs p join public.elam_upi_lines x on x.pack_id=p.id
   where x.order_id=o.id order by p.id for update of p loop null; end loop;
  select exists(select from public.elam_upi_lines x join public.elam_packs p on p.id=x.pack_id
   where x.order_id=o.id and p.stock_on_hand-p.reserved<x.quantity) into unavailable;
  if unavailable then raise exception 'Stock is unavailable; add verified stock or arrange a refund'; end if;
  update public.elam_packs p set stock_on_hand=p.stock_on_hand-l.quantity
   from public.elam_upi_lines l where l.order_id=o.id and l.pack_id=p.id;
 end if;
 insert into public.elam_operations(id,actor,resource,action,details,status,finished_at)
  values(p_op,p_actor,'order:'||p_id::text,'gateway_resume',jsonb_build_object(
   'payment_id',o.gateway_payment_id,'mode',o.gateway_mode,'total_paise',o.total_paise,
   'previous_stage',o.stage,'inventory_was_committed',o.inventory_committed), 'done',now());
 update public.elam_upi_orders set payment_status='paid',inventory_committed=true,stage='received',
  updated_at=now(),revision=revision+1 where id=o.id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation)
  values(o.id,'paid','Order reopened after payment review and customer agreement; stock confirmed',p_actor,p_op);
end $$;

-- Keep the existing manual APIs, but make a Razorpay payment impossible to
-- mark paid/refunded by entering a supposed bank reference in those APIs.
alter function public.elam_upi_confirm(uuid,text,uuid,uuid) rename to elam_upi_confirm_manual;
alter function public.elam_upi_refund(uuid,text,uuid,uuid) rename to elam_upi_refund_manual;
revoke all on function public.elam_upi_confirm_manual(uuid,text,uuid,uuid),
 public.elam_upi_refund_manual(uuid,text,uuid,uuid) from public,anon,authenticated,service_role;

create function public.elam_upi_confirm(p_id uuid,p_utr text,p_actor uuid,p_op uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_upi_orders where id=p_id and payment_provider='manual_upi')
  then raise exception 'Razorpay payments must be reconciled with the provider'; end if;
 return public.elam_upi_confirm_manual(p_id,p_utr,p_actor,p_op);
end $$;
create function public.elam_upi_refund(p_id uuid,p_reference text,p_actor uuid,p_op uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_upi_orders where id=p_id and payment_provider='manual_upi')
  then raise exception 'Razorpay refunds must be reconciled with the provider'; end if;
 perform public.elam_upi_refund_manual(p_id,p_reference,p_actor,p_op);
end $$;

revoke all on function public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text),
 public.elam_gateway_claim(uuid,text,uuid),public.elam_gateway_mark_uncertain(uuid,uuid,boolean),
 public.elam_gateway_bind(uuid,text,text,integer,text,text),public.elam_gateway_check_claim(uuid,text),
 public.elam_gateway_reset_creation(uuid,text,uuid),
 public.elam_gateway_apply(text,text,text,integer,text,text,integer,boolean,text,text),
 public.elam_gateway_resume(uuid,uuid,uuid),
 public.elam_upi_confirm(uuid,text,uuid,uuid),public.elam_upi_refund(uuid,text,uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text),
 public.elam_gateway_claim(uuid,text,uuid),public.elam_gateway_mark_uncertain(uuid,uuid,boolean),
 public.elam_gateway_bind(uuid,text,text,integer,text,text),public.elam_gateway_check_claim(uuid,text),
 public.elam_gateway_reset_creation(uuid,text,uuid),
 public.elam_gateway_apply(text,text,text,integer,text,text,integer,boolean,text,text),
 public.elam_gateway_resume(uuid,uuid,uuid),
 public.elam_upi_confirm(uuid,text,uuid,uuid),public.elam_upi_refund(uuid,text,uuid,uuid)
 to service_role;
$elam_m10$;
 end if;

 if checkpoint<11 then
  raise notice 'Applying original migration 011';
  execute $elam_m11$
-- ELAM 2.5.0: retry-safe product drafts and product photograph uploads.
-- Apply after 010. No existing products, photos, orders or audit records are deleted.

create table public.elam_admin_write_operations (
 operation uuid primary key,
 actor uuid not null,
 action text not null check(action in ('product_create','product_photo')),
 request jsonb not null,
 result jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.elam_admin_write_operations enable row level security;
revoke all on public.elam_admin_write_operations from public,anon,authenticated;
grant select on public.elam_admin_write_operations to service_role;
create index elam_admin_pending_photos on public.elam_admin_write_operations(created_at)
 where action='product_photo' and result->>'complete'='false';

create function public.elam_create_product_draft(p_name text,p_kind text,p_base text,p_actor uuid,p_op uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.elam_admin_write_operations%rowtype; payload jsonb; result_id uuid; candidate text; n integer;
begin
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null or p_name is null or length(trim(p_name)) not between 2 and 140
  or p_kind is null or p_kind not in ('plant','fish','beef','other')
  or p_base is null or p_base !~ '^[a-z0-9][a-z0-9-]{0,119}$' then raise exception 'Invalid product'; end if;
 perform pg_advisory_xact_lock(hashtextextended('elam-admin-write:'||p_op::text,0));
 payload:=jsonb_build_object('name',trim(p_name),'kind',p_kind,'base',p_base);
 select * into old from public.elam_admin_write_operations where operation=p_op;
 if found then
  if old.actor<>p_actor or old.action<>'product_create' or old.request<>payload then raise exception 'Operation was already used for different details'; end if;
  result_id:=(old.result->>'id')::uuid;
  if not exists(select 1 from public.elam_products where id=result_id and deleted_at is null) then raise exception 'This draft was already removed'; end if;
  return result_id;
 end if;
 for n in 1..100 loop
  candidate:=case when n=1 then p_base else left(p_base,120-length(n::text)-1)||'-'||n::text end;
  begin
   insert into public.elam_products(name,kind,handle) values(trim(p_name),p_kind,candidate) returning id into result_id;
   exit;
  exception when unique_violation then
   if n=100 then raise exception 'Too many products have the same name'; end if;
  end;
 end loop;
 insert into public.elam_admin_write_operations(operation,actor,action,request,result)
 values(p_op,p_actor,'product_create',payload,jsonb_build_object('id',result_id));
 return result_id;
end $$;

-- Reserve one immutable upload identity before touching Storage. An uncertain
-- upload/response can then be retried without overwriting a different file.
create function public.elam_prepare_product_photo(p_product uuid,p_hash text,p_alt text,p_label boolean,p_actor uuid,p_op uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.elam_admin_write_operations%rowtype; payload jsonb; photo uuid; result_value jsonb; used integer;
begin
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null or p_product is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
  or p_alt is null or length(trim(p_alt)) not between 3 and 200 or p_label is null then raise exception 'Invalid photograph'; end if;
 perform pg_advisory_xact_lock(hashtextextended('elam-admin-write:'||p_op::text,0));
 payload:=jsonb_build_object('product',p_product,'hash',p_hash,'alt',trim(p_alt),'label',p_label);
 select * into old from public.elam_admin_write_operations where operation=p_op;
 if found then
  if old.actor<>p_actor or old.action<>'product_photo' or old.request<>payload then raise exception 'Operation was already used for different details'; end if;
  if old.result->>'complete'='true' and not exists(select 1 from public.elam_product_photos where id=(old.result->>'id')::uuid) then
   raise exception 'This photograph was already removed';
  end if;
  if not exists(select 1 from public.elam_products where id=p_product and deleted_at is null) then raise exception 'Product unavailable'; end if;
  return old.result;
 end if;
 perform id from public.elam_products where id=p_product and deleted_at is null for update;
 if not found then raise exception 'Product unavailable'; end if;
 select count(*) into used from public.elam_product_photos where product_id=p_product;
 used:=used+(select count(*) from public.elam_admin_write_operations
  where action='product_photo' and request->>'product'=p_product::text and result->>'complete'='false'
    and created_at>now()-interval '30 minutes');
 if used>=8 then raise exception 'Keep up to eight photos per product; finish or retry pending uploads'; end if;
 photo:=gen_random_uuid();
 result_value:=jsonb_build_object('id',photo,'path',p_product::text||'/'||photo::text||'.webp','complete',false);
 insert into public.elam_admin_write_operations(operation,actor,action,request,result)
 values(p_op,p_actor,'product_photo',payload,result_value);
 return result_value;
end $$;

create function public.elam_finish_product_photo(p_actor uuid,p_op uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.elam_admin_write_operations%rowtype; product uuid; photo uuid; used integer;
begin
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('elam-admin-write:'||p_op::text,0));
 select * into old from public.elam_admin_write_operations where operation=p_op;
 if not found or old.actor<>p_actor or old.action<>'product_photo' then raise exception 'Upload operation unavailable'; end if;
 photo:=(old.result->>'id')::uuid; product:=(old.request->>'product')::uuid;
 if old.result->>'complete'='true' then
  if not exists(select 1 from public.elam_product_photos where id=photo) then raise exception 'This photograph was already removed'; end if;
  return photo;
 end if;
 perform id from public.elam_products where id=product and deleted_at is null for update;
 if not found then raise exception 'Product unavailable'; end if;
 if not exists(select 1 from storage.objects where bucket_id='elam-products' and name=old.result->>'path') then
  raise exception 'Photograph upload is not complete';
 end if;
 select count(*) into used from public.elam_product_photos where product_id=product;
 if used>=8 then raise exception 'Keep up to eight photos per product'; end if;
 insert into public.elam_product_photos(id,product_id,path,alt,sort_order,is_label_photo)
 values(photo,product,old.result->>'path',old.request->>'alt',used,(old.request->>'label')::boolean);
 update public.elam_admin_write_operations set result=result||jsonb_build_object('complete',true) where operation=p_op;
 return photo;
end $$;

revoke all on function public.elam_create_product_draft(text,text,text,uuid,uuid),
 public.elam_prepare_product_photo(uuid,text,text,boolean,uuid,uuid),public.elam_finish_product_photo(uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.elam_create_product_draft(text,text,text,uuid,uuid),
 public.elam_prepare_product_photo(uuid,text,text,boolean,uuid,uuid),public.elam_finish_product_photo(uuid,uuid)
 to service_role;
$elam_m11$;
 end if;

 if checkpoint<12 then
  raise notice 'Applying original migration 012';
  execute $elam_m12$
-- ELAM 2.5.0: durable Razorpay webhook inbox and retry leases.
-- Apply after 011. Enqueuing does not confirm a payment or change inventory.
-- Only the server service_role can use these functions or inspect the inbox.

create table public.elam_razorpay_inbox (
 event_key text primary key check(event_key ~ '^[A-Za-z0-9_:-]{1,240}$'),
 payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'),
 payment_id text not null check(payment_id ~ '^pay_[A-Za-z0-9]{6,80}$'),
 event_type text not null check(event_type in (
  'payment.captured','payment.authorized','payment.failed','order.paid',
  'refund.created','refund.processed','refund.failed')),
 mode text not null check(mode in ('test','live')),
 state text not null default 'pending' check(state in ('pending','processing','done')),
 attempts integer not null default 0 check(attempts>=0),
 next_attempt timestamptz not null default now(),
 lease_id uuid,
 lease_until timestamptz,
 received_at timestamptz not null default now(),
 last_error text check(last_error is null or length(last_error)<=120),
 processed_at timestamptz,
 constraint elam_inbox_lease_state check(
  (state='processing' and lease_id is not null and lease_until is not null)
  or (state<>'processing' and lease_id is null and lease_until is null)),
 constraint elam_inbox_processed_state check(
  (state='done' and processed_at is not null)
  or (state<>'done' and processed_at is null))
);
create index elam_razorpay_inbox_due on public.elam_razorpay_inbox(next_attempt,received_at)
 where state='pending';
create index elam_razorpay_inbox_leases on public.elam_razorpay_inbox(lease_until)
 where state='processing';
alter table public.elam_razorpay_inbox enable row level security;
revoke all on public.elam_razorpay_inbox from public,anon,authenticated,service_role;
grant select on public.elam_razorpay_inbox to service_role;

create function public.elam_gateway_enqueue(
 p_event_key text,p_payload_hash text,p_payment_id text,p_event_type text,p_mode text)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.elam_razorpay_inbox%rowtype;
begin
 if p_event_key is null or p_event_key !~ '^[A-Za-z0-9_:-]{1,240}$'
  or p_payload_hash is null or p_payload_hash !~ '^[0-9a-f]{64}$'
  or p_payment_id is null or p_payment_id !~ '^pay_[A-Za-z0-9]{6,80}$'
  or p_event_type is null or p_event_type not in (
   'payment.captured','payment.authorized','payment.failed','order.paid',
   'refund.created','refund.processed','refund.failed')
  or p_mode is null or p_mode not in ('test','live') then
  raise exception 'Invalid payment event';
 end if;
 insert into public.elam_razorpay_inbox(event_key,payload_hash,payment_id,event_type,mode)
 values(p_event_key,p_payload_hash,p_payment_id,p_event_type,p_mode)
 on conflict(event_key) do nothing;
 if not found then
  select * into strict previous from public.elam_razorpay_inbox where event_key=p_event_key for update;
  if previous.payload_hash is distinct from p_payload_hash or previous.payment_id is distinct from p_payment_id
   or previous.event_type is distinct from p_event_type or previous.mode is distinct from p_mode then
   raise exception 'Payment event was already used for different details';
  end if;
  -- Retransmission never resets a lease, retry delay or completed result.
 end if;
end $$;

create function public.elam_gateway_inbox_claim(p_event_key text,p_lease uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.elam_razorpay_inbox%rowtype; at_time timestamptz:=clock_timestamp();
begin
 if p_lease is null or (p_event_key is not null and p_event_key !~ '^[A-Za-z0-9_:-]{1,240}$') then
  raise exception 'Invalid payment event lease';
 end if;
 select * into job from public.elam_razorpay_inbox
 where (p_event_key is null or event_key=p_event_key)
  and ((state='pending' and next_attempt<=at_time)
   or (state='processing' and lease_until<=at_time))
 order by received_at,event_key
 limit 1 for update skip locked;
 if not found then return null; end if;
 update public.elam_razorpay_inbox set state='processing',lease_id=p_lease,
  lease_until=at_time+interval '90 seconds',
  attempts=case when attempts<2147483647 then attempts+1 else attempts end
 where event_key=job.event_key returning * into job;
 return to_jsonb(job);
end $$;

create function public.elam_gateway_inbox_finish(p_event_key text,p_lease uuid,p_success boolean,p_error text)
returns void language plpgsql security definer set search_path='' as $$
declare job public.elam_razorpay_inbox%rowtype; at_time timestamptz:=clock_timestamp();
 delay_minutes integer; safe_error text;
begin
 if p_event_key is null or p_event_key !~ '^[A-Za-z0-9_:-]{1,240}$' or p_lease is null or p_success is null then
  raise exception 'Invalid payment event lease result';
 end if;
 select * into job from public.elam_razorpay_inbox
 where event_key=p_event_key and state='processing' and lease_id=p_lease for update;
 if not found then return; end if;
 if p_success then
  update public.elam_razorpay_inbox set state='done',lease_id=null,lease_until=null,
   last_error=null,processed_at=at_time where event_key=p_event_key;
 else
  -- Do not persist raw provider/network exceptions, customer details or keys.
  safe_error:=case when p_error in ('configuration_unavailable','mode_mismatch',
   'provider_unavailable','database_unavailable') then p_error
   else 'payment_verification_unavailable' end;
  delay_minutes:=least(60,power(2,least(greatest(job.attempts-1,0),6))::integer);
  update public.elam_razorpay_inbox set state='pending',lease_id=null,lease_until=null,
   next_attempt=at_time+make_interval(mins=>delay_minutes),last_error=safe_error,processed_at=null
  where event_key=p_event_key;
 end if;
end $$;

revoke all on function public.elam_gateway_enqueue(text,text,text,text,text),
 public.elam_gateway_inbox_claim(text,uuid),public.elam_gateway_inbox_finish(text,uuid,boolean,text)
 from public,anon,authenticated;
grant execute on function public.elam_gateway_enqueue(text,text,text,text,text),
 public.elam_gateway_inbox_claim(text,uuid),public.elam_gateway_inbox_finish(text,uuid,boolean,text)
 to service_role;
$elam_m12$;
 end if;

 if checkpoint<13 then
  raise notice 'Applying original migration 013';
  execute $elam_m13$
-- ELAM 2.5.2. Apply after 012.
-- A customer may review an uncertain checkout again only after its original
-- operation has either been recovered or durably fenced from later creation.
-- No customer details or raw signed checkout tokens are stored in this ledger.

do $$ begin
 if to_regclass('public.elam_razorpay_inbox') is null
  or to_regprocedure('public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)') is null then
  raise exception 'Apply ELAM migrations 001-012 before migration 013';
 end if;
end $$;

create table public.elam_checkout_retired (
 client_operation uuid primary key,
 checkout_proof_hash text not null check(checkout_proof_hash ~ '^[0-9a-f]{64}$'),
 retired_at timestamptz not null default now()
);
alter table public.elam_checkout_retired enable row level security;
revoke all on public.elam_checkout_retired from public,anon,authenticated,service_role;
grant select on public.elam_checkout_retired to service_role;

create function public.elam_checkout_retire(p_op uuid,p_proof_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; previous_hash text;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_op is null or p_proof_hash is null or p_proof_hash !~* '^[0-9a-f]{64}$'
  then raise exception 'A valid checkout recovery proof is required'; end if;
 select * into o from public.elam_upi_orders where client_operation=p_op for update;
 if found then
  if o.checkout_proof_hash is distinct from lower(p_proof_hash)
   then raise exception 'Checkout recovery proof did not match'; end if;
  return jsonb_build_object('retired',false,'ticket',o.ticket);
 end if;
 select checkout_proof_hash into previous_hash from public.elam_checkout_retired
  where client_operation=p_op for update;
 if found then
  if previous_hash is distinct from lower(p_proof_hash)
   then raise exception 'Checkout recovery proof did not match'; end if;
 else
  insert into public.elam_checkout_retired(client_operation,checkout_proof_hash)
   values(p_op,lower(p_proof_hash));
 end if;
 return jsonb_build_object('retired',true);
end $$;

create or replace function public.elam_checkout_place(p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,
 p_op uuid,p_proof_hash text,p_provider text,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; placed jsonb; retired_hash text;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_op is null or p_proof_hash is null or p_proof_hash !~* '^[0-9a-f]{64}$'
  then raise exception 'A valid checkout recovery proof is required'; end if;
 if p_provider is null or p_provider not in ('manual_upi','razorpay')
  or (p_provider='manual_upi' and p_mode is not null)
  or (p_provider='razorpay' and (p_mode is null or p_mode not in ('test','live')))
  then raise exception 'Invalid payment provider or mode'; end if;
 select * into o from public.elam_upi_orders where client_operation=p_op for update;
 if found then
  if o.checkout_proof_hash is distinct from lower(p_proof_hash) then raise exception 'Checkout recovery proof did not match'; end if;
  return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'));
 end if;
 select checkout_proof_hash into retired_hash from public.elam_checkout_retired
  where client_operation=p_op for update;
 if found then
  if retired_hash is distinct from lower(p_proof_hash) then raise exception 'Checkout recovery proof did not match'; end if;
  raise exception 'This checkout was closed. Review your bag again.';
 end if;
 placed:=public.elam_upi_place(p_lines,p_details,p_pin,p_expected_total,p_op);
 update public.elam_upi_orders set payment_provider=p_provider,gateway_mode=p_mode,
  checkout_proof_hash=lower(p_proof_hash) where client_operation=p_op returning * into strict o;
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'));
end $$;

revoke all on function public.elam_checkout_retire(uuid,text),
 public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.elam_checkout_retire(uuid,text),
 public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) to service_role;

notify pgrst,'reload schema';
$elam_m13$;
 end if;

 if pg_temp.elam_252_schema_fingerprint()<>'852c6cb2136269f4e88ecf8c811890ab' then
  raise exception 'ELAM upgrade verification failed. The whole transaction will roll back.';
 end if;
 foreach function_signature in array array[
  'public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)',
  'public.elam_checkout_retire(uuid,text)',
  'public.elam_upi_place(jsonb,jsonb,text,integer,uuid)',
  'public.elam_upi_quote(jsonb,text)',
  'public.elam_upi_confirm(uuid,text,uuid,uuid)',
  'public.elam_upi_refund(uuid,text,uuid,uuid)',
  'public.elam_gateway_claim(uuid,text,uuid)',
  'public.elam_gateway_mark_uncertain(uuid,uuid,boolean)',
  'public.elam_gateway_bind(uuid,text,text,integer,text,text)',
  'public.elam_gateway_check_claim(uuid,text)',
  'public.elam_gateway_reset_creation(uuid,text,uuid)',
  'public.elam_gateway_apply(text,text,text,integer,text,text,integer,boolean,text,text)',
  'public.elam_gateway_resume(uuid,uuid,uuid)',
  'public.elam_gateway_enqueue(text,text,text,text,text)',
  'public.elam_gateway_inbox_claim(text,uuid)',
  'public.elam_gateway_inbox_finish(text,uuid,boolean,text)'
 ] loop
  if not has_function_privilege('service_role',function_signature,'EXECUTE')
   or has_function_privilege('anon',function_signature,'EXECUTE')
   or has_function_privilege('authenticated',function_signature,'EXECUTE') then
   raise exception 'ELAM payment RPC privileges differ from the supported setup: %',function_signature
    using hint='No upgrade changes were committed. Review custom grants before using checkout.';
  end if;
 end loop;
 if not has_table_privilege('service_role','public.elam_upi_orders','SELECT') then
  raise exception 'ELAM order recovery requires service_role SELECT on elam_upi_orders. No upgrade changes were committed.';
 end if;
 raise notice 'ELAM database is ready through migration 013. Restart ELAM and retry the same saved checkout.';
end $elam_upgrade$;

drop function pg_temp.elam_252_schema_fingerprint();
-- Refresh PostgREST's API schema after commit so the new RPCs/columns are visible.
notify pgrst,'reload schema';
commit;
