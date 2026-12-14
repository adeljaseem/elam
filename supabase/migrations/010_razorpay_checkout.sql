-- ELAM 2.5.0: authenticated checkout recovery and Razorpay reconciliation.
-- Apply after 009. Only server-side service_role clients may invoke these RPCs.
-- Provider HTTP/signature validation belongs to the server before applying an
-- observation here; amount, identity, mode and state are checked again below.
begin;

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

commit;
