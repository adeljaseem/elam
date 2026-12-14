-- ELAM 2.5.0. Apply after 008; do not modify already-applied migrations.
-- Late credits on cancelled orders require review, and expired holds cannot
-- permanently hide the last pack. Inventory remains server-owned and atomic.
begin;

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

commit;
