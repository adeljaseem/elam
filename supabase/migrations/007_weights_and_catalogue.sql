-- ELAM 2.1.1 -> 2.2.0. Apply once after migration 006.
-- Catalogue deletion retains historical order lines, reservations, photos and stock movements.
-- Existing postage and the 5 kg parcel allowance are retained until the owner reviews them.
begin;

alter table public.elam_products add column deleted_at timestamptz;
alter table public.elam_packs add column deleted_at timestamptz;
alter table public.elam_packs add column size_conflict boolean not null default false;
alter table public.elam_delivery_regions add column max_weight_grams integer not null default 5000
 check(max_weight_grams between 1 and 10000);

-- Names are now derived from the contents, not independently entered by staff.
alter table public.elam_packs drop constraint elam_packs_product_id_name_key;
alter table public.elam_packs drop constraint elam_packs_net_grams_check;
alter table public.elam_packs add constraint elam_packs_net_grams_check check(net_grams between 1 and 5000);
do $$ declare c record; begin
 for c in select conname from pg_constraint
  where conrelid='public.elam_packs'::regclass and contype='c'
   and pg_get_constraintdef(oid) like '%shipping_grams%' loop
  execute format('alter table public.elam_packs drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.elam_packs add constraint elam_packs_shipping_grams_check
 check(shipping_grams>=net_grams and shipping_grams<=10000);

create function public.elam_pack_weight(p_grams integer) returns text
language sql immutable strict set search_path='' as $$
 select case when p_grams>=1000 then rtrim(rtrim((p_grams::numeric/1000)::text,'0'),'.')||' kg'
  else p_grams::text||' g' end
$$;
update public.elam_packs set name=public.elam_pack_weight(net_grams);

-- Preserve every legacy duplicate, its inventory and its order references. Do not merge quantities.
-- Pause all conflicting sizes so no ambiguous weight/price is sold. The editor explains how to resolve them.
update public.elam_packs p set size_conflict=true,active=false
where exists(select 1 from public.elam_packs other
 where other.product_id=p.product_id and other.net_grams=p.net_grams and other.id<>p.id);
alter table public.elam_packs add constraint elam_packs_conflict_hidden check(not size_conflict or not active);
create unique index elam_packs_unique_weight on public.elam_packs(product_id,net_grams)
 where deleted_at is null and not size_conflict;

create function public.elam_guard_product() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and old.deleted_at is not null and new is distinct from old then
  raise exception 'Deleted products cannot be edited or republished';
 end if;
 if new.deleted_at is not null then new.published:=false; end if;
 return new;
end $$;
create trigger elam_product_guard before insert or update on public.elam_products
 for each row execute function public.elam_guard_product();

create function public.elam_guard_pack() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.product_id is distinct from old.product_id then raise exception 'A pack cannot be moved to another product'; end if;
  if new.net_grams is distinct from old.net_grams and exists(select 1 from public.elam_upi_lines where pack_id=old.id) then
   raise exception 'This size has order history. Add a new size instead of changing its weight';
  end if;
  if old.deleted_at is not null then
   if new.deleted_at is distinct from old.deleted_at or new.name is distinct from old.name
    or new.net_grams is distinct from old.net_grams or new.shipping_grams is distinct from old.shipping_grams
    or new.price_paise is distinct from old.price_paise or new.active is distinct from old.active
    or new.size_conflict is distinct from old.size_conflict then
    raise exception 'Deleted packs cannot be edited or reactivated';
   end if;
   return new;
  end if;
 end if;
 if new.deleted_at is not null then
  new.active:=false;
  return new;
 end if;
 if not exists(select 1 from public.elam_products where id=new.product_id and deleted_at is null) then
  raise exception 'Product unavailable';
 end if;
 if exists(select 1 from public.elam_packs where product_id=new.product_id and net_grams=new.net_grams
  and id<>new.id and deleted_at is null) then
  raise exception 'This product already has that weight. Delete or change the duplicate size first';
 end if;
 new.name:=public.elam_pack_weight(new.net_grams);
 new.size_conflict:=false;
 return new;
end $$;
-- Stock/reservation updates deliberately do not rewrite catalogue metadata or block old orders.
create trigger elam_pack_guard before insert or update of product_id,name,net_grams,shipping_grams,price_paise,active,deleted_at,size_conflict
 on public.elam_packs for each row execute function public.elam_guard_pack();

create function public.elam_save_pack(p_id uuid,p_product uuid,p_net integer,p_shipping integer,p_price integer,p_active boolean,p_actor uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare existing public.elam_packs%rowtype; result uuid;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 -- Every catalogue write and checkout locks products first, then packs. This serializes deletion with checkout.
 perform id from public.elam_products where id=p_product and deleted_at is null for update;
 if not found then raise exception 'Product unavailable'; end if;
 if p_net is null or p_net not between 1 and 5000 or p_shipping is null or p_shipping<p_net or p_shipping>10000
  or p_price is null or p_price not between 100 and 10000000 or p_active is null then raise exception 'Invalid pack weight or price'; end if;
 if p_id is not null then
  select * into existing from public.elam_packs where id=p_id and product_id=p_product and deleted_at is null for update;
  if not found then raise exception 'Pack unavailable'; end if;
  -- Expired orders may still receive late payment. Preserve a size ID's meaning for all old orders.
  if existing.net_grams<>p_net and exists(select 1 from public.elam_upi_lines where pack_id=p_id) then
   raise exception 'This size has order history. Add a new size instead of changing its weight';
  end if;
  if existing.reserved>0 and (existing.net_grams<>p_net or existing.shipping_grams<>p_shipping) then
   raise exception 'This size has reserved orders. Finish or cancel those orders before changing its weight';
  end if;
 end if;
 if exists(select 1 from public.elam_packs where product_id=p_product and net_grams=p_net
  and deleted_at is null and (p_id is null or id<>p_id)) then
  raise exception 'This product already has that weight. Delete or change the duplicate size first';
 end if;
 if p_id is null then
  insert into public.elam_packs(product_id,name,net_grams,shipping_grams,price_paise,active)
   values(p_product,public.elam_pack_weight(p_net),p_net,p_shipping,p_price,p_active) returning id into result;
 else
  update public.elam_packs set name=public.elam_pack_weight(p_net),net_grams=p_net,shipping_grams=p_shipping,
   price_paise=p_price,active=p_active,size_conflict=false where id=p_id returning id into result;
 end if;
 return result;
end $$;

create function public.elam_delete_pack(p_id uuid,p_product uuid,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 perform id from public.elam_products where id=p_product for update;
 if not found then raise exception 'Product unavailable'; end if;
 perform id from public.elam_packs where id=p_id and product_id=p_product for update;
 if not found then raise exception 'Pack unavailable'; end if;
 update public.elam_packs set deleted_at=now(),active=false where id=p_id and deleted_at is null;
 if not exists(select 1 from public.elam_packs where product_id=p_product and deleted_at is null and active) then
  update public.elam_products set published=false,updated_at=now() where id=p_product and deleted_at is null;
 end if;
 -- Pending reservations are left intact: existing customers can pay and staff can fulfil/cancel normally.
end $$;

create function public.elam_delete_product(p_id uuid,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 perform id from public.elam_products where id=p_id for update;
 if not found then raise exception 'Product unavailable'; end if;
 perform id from public.elam_packs where product_id=p_id order by id for update;
 update public.elam_packs set deleted_at=now(),active=false where product_id=p_id and deleted_at is null;
 update public.elam_products set deleted_at=now(),published=false,updated_at=now() where id=p_id and deleted_at is null;
end $$;

create or replace function public.elam_upi_quote(p_lines jsonb,p_pin text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype;
 postage integer; subtotal bigint:=0; jars integer:=0; grams integer:=0;
 count_lines integer; ids uuid[]; max_grams integer;
begin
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

create or replace function public.elam_upi_place(p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,p_op uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype; postage integer;
 o public.elam_upi_orders%rowtype; subtotal bigint:=0; count_lines integer; qty integer; ids uuid[];
 jar_count integer:=0; shipment_grams integer:=0; max_grams integer;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_op is null or p_expected_total is null then raise exception 'An order reference and reviewed total are required'; end if;
 select * into o from public.elam_upi_orders where client_operation=p_op;
 if found then return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,6,'0')); end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
  or p_details is null or jsonb_typeof(p_details)<>'object' or p_pin is null or p_pin !~ '^[1-9][0-9]{5}$' then raise exception 'Invalid order'; end if;
 if (select details->>'open' from public.elam_business where singleton=true) is distinct from 'true'
  then raise exception 'The pantry is closed for orders'; end if;
 postage:=public.elam_upi_postage(p_pin,p_details->>'state');
 select max_weight_grams into strict max_grams from public.elam_delivery_regions where state_code='KL' for share;
 if length(trim(coalesce(p_details->>'name',''))) not between 2 and 100 or
  coalesce(p_details->>'phone','') !~ '^[6-9][0-9]{9}$' or length(trim(coalesce(p_details->>'address1',''))) not between 5 and 200 or
  length(trim(coalesce(p_details->>'city',''))) not between 2 and 80 or
  length(trim(coalesce(p_details->>'state',''))) not between 2 and 80 or length(coalesce(p_details->>'address2',''))>200 or
  length(coalesce(p_details->>'email',''))>254 then raise exception 'Check your address and contact details'; end if;
 select count(*), array_agg((x->>'pack')::uuid order by x->>'pack') into count_lines,ids
 from jsonb_array_elements(p_lines) x
 where jsonb_typeof(x)='object' and (x->>'pack') ~ '^[0-9a-f-]{36}$' and
       jsonb_typeof(x->'quantity')='number' and (x->>'quantity') ~ '^[1-9][0-9]?$';
 if count_lines<>jsonb_array_length(p_lines) or count_lines<>(select count(distinct i) from unnest(ids) i)
  then raise exception 'Invalid or repeated pack'; end if;
 perform public.elam_upi_release_expired();
 if (select count(*) from public.elam_upi_orders where phone=p_details->>'phone' and payment_status='pending')>=3
  then raise exception 'Please finish or wait for an earlier order before placing another'; end if;
 -- Protect the product publication/deletion state for the whole reservation transaction.
 perform pr.id from public.elam_products pr where exists(
  select 1 from public.elam_packs pa where pa.product_id=pr.id and pa.id=any(ids)
 ) order by pr.id for share;
 -- Packs are locked in stable order after products, matching catalogue writes.
 for r in select x->>'pack' as pack, (x->>'quantity')::integer as quantity
  from jsonb_array_elements(p_lines) x order by x->>'pack' loop
  qty:=r.quantity;
  if qty>10 then raise exception 'Too many jars in one order'; end if;
  select * into p from public.elam_packs where id=r.pack::uuid for update;
  if not found or p.deleted_at is not null or p.size_conflict or not p.active or p.stock_on_hand-p.reserved<qty then raise exception 'A pack has sold out'; end if;
  select * into product from public.elam_products where id=p.product_id;
  if not found or product.deleted_at is not null or not product.published
   then raise exception 'A variety cannot be posted to that PIN'; end if;
  subtotal:=subtotal+(p.price_paise::bigint*qty);
  jar_count:=jar_count+qty; shipment_grams:=shipment_grams+p.shipping_grams*qty;
  if jar_count>10 or shipment_grams>max_grams then raise exception 'Parcel exceeds the configured weight or quantity limit'; end if;
  if subtotal+postage>10000000 then raise exception 'Order total too large'; end if;
 end loop;
 if subtotal+postage<>p_expected_total then raise exception 'The total changed; review your postage and jars again'; end if;
 insert into public.elam_upi_orders(client_operation,customer_name,phone,email,address1,address2,city,state,pin,subtotal_paise,postage_paise,total_paise)
 values(p_op,trim(p_details->>'name'),p_details->>'phone',coalesce(p_details->>'email',''),trim(p_details->>'address1'),
  trim(coalesce(p_details->>'address2','')),trim(p_details->>'city'),trim(p_details->>'state'),p_pin,subtotal::integer,postage,(subtotal+postage)::integer)
 returning * into o;
 for r in select x->>'pack' as pack,(x->>'quantity')::integer as quantity
  from jsonb_array_elements(p_lines) x order by x->>'pack' loop
  select * into p from public.elam_packs where id=r.pack::uuid;
  select * into product from public.elam_products where id=p.product_id;
  update public.elam_packs set reserved=reserved+r.quantity where id=p.id;
  insert into public.elam_upi_lines(order_id,pack_id,product_name,pack_name,preparation,quantity,unit_paise)
   values(o.id,p.id,product.name,public.elam_pack_weight(p.net_grams),product.preparation,r.quantity,p.price_paise);
 end loop;
 insert into public.elam_upi_events(order_id,event) values(o.id,'created');
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,6,'0'));
end $$;

-- Inventory writes share one transaction-scoped lock. Checkout may release older reservations
-- before reserving the new basket, so row locks alone cannot guarantee a consistent product/pack
-- order. The common lock is taken BEFORE any order/product/pack row locks, including in manual
-- payment confirmation and stock edits. Nested expiry cleanup reuses the same transaction lock.
-- This deliberately serializes inventory writes for the small manually-operated shop.
create or replace function public.elam_upi_release_expired() returns integer language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; n integer:=0;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 for o in select * from public.elam_upi_orders where payment_status='pending' and expires_at<=clock_timestamp()
  order by id for update skip locked loop
  update public.elam_packs p set reserved=p.reserved-l.quantity from public.elam_upi_lines l
   where l.order_id=o.id and l.pack_id=p.id;
  update public.elam_upi_orders set payment_status='expired',updated_at=now(),revision=revision+1 where id=o.id;
  insert into public.elam_upi_events(order_id,event,note) values(o.id,'expired','Payment window ended; reservation released');
  n:=n+1;
 end loop;
 return n;
end $$;

create or replace function public.elam_upi_confirm(p_id uuid,p_utr text,p_actor uuid,p_op uuid) returns text
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; locked_pack record; unavailable boolean:=false;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_utr !~ '^[A-Za-z0-9/-]{6,64}$' then raise exception 'Enter the bank transaction reference'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 if exists(select from public.elam_upi_events where operation=p_op and order_id=p_id) then return o.payment_status; end if;
 if o.payment_status not in ('pending','expired','review') then raise exception 'Payment already resolved'; end if;
 if o.payment_utr is not null and o.payment_utr<>p_utr then raise exception 'Use the previously recorded bank transaction reference'; end if;
 if o.payment_status='pending' and o.expires_at<=clock_timestamp() then
  perform public.elam_upi_release_expired();
  select * into o from public.elam_upi_orders where id=p_id;
 end if;
 -- Lock all relevant packs in a consistent order before deciding whether a late order can be honoured.
 for locked_pack in select p.id from public.elam_packs p join public.elam_upi_lines x on x.pack_id=p.id
  where x.order_id=p_id order by p.id for update of p loop null; end loop;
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
 update public.elam_upi_orders set payment_status='paid',payment_utr=p_utr,verified_by=p_actor,verified_at=now(),
  updated_at=now(),revision=revision+1 where id=p_id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation) values(p_id,'paid','Bank credit checked',p_actor,p_op);
 return 'paid';
end $$;

create or replace function public.elam_upi_cancel(p_id uuid,p_actor uuid,p_op uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; locked_pack record;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 if exists(select from public.elam_upi_events where operation=p_op and order_id=p_id) then return; end if;
 if o.payment_status<>'pending' then raise exception 'Only unpaid pending orders can be cancelled'; end if;
 for locked_pack in select p.id from public.elam_packs p join public.elam_upi_lines x on x.pack_id=p.id
  where x.order_id=p_id order by p.id for update of p loop null; end loop;
 update public.elam_packs p set reserved=p.reserved-x.quantity from public.elam_upi_lines x
  where x.order_id=p_id and x.pack_id=p.id;
 update public.elam_upi_orders set payment_status='expired',stage='cancelled',updated_at=now(),revision=revision+1 where id=p_id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation)
 values(p_id,'cancelled','Unpaid order closed; reserved jars released',p_actor,p_op);
end $$;

create or replace function public.elam_upi_stock(p_pack uuid,p_delta integer,p_reason text,p_actor uuid,p_op uuid)
returns void language plpgsql security definer set search_path='' as $$
declare p public.elam_packs%rowtype;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if exists(select from public.elam_stock_moves where operation=p_op and pack_id=p_pack and actor=p_actor and delta=p_delta) then return; end if;
 if p_delta=0 or abs(p_delta)>10000 or length(trim(p_reason)) not between 3 and 120 then raise exception 'Invalid stock adjustment'; end if;
 select * into strict p from public.elam_packs where id=p_pack for update;
 if p.stock_on_hand+p_delta<p.reserved or p.stock_on_hand+p_delta<0 then raise exception 'Reserved stock cannot be removed'; end if;
 update public.elam_packs set stock_on_hand=stock_on_hand+p_delta where id=p_pack;
 insert into public.elam_stock_moves(pack_id,delta,reason,actor,operation) values(p_pack,p_delta,p_reason,p_actor,p_op);
end $$;

-- Function permissions are deliberately restricted to server-side service_role calls.
revoke all on function public.elam_pack_weight(integer),public.elam_guard_product(),public.elam_guard_pack(),
 public.elam_save_pack(uuid,uuid,integer,integer,integer,boolean,uuid),
 public.elam_delete_pack(uuid,uuid,uuid),public.elam_delete_product(uuid,uuid),
 public.elam_upi_quote(jsonb,text),public.elam_upi_place(jsonb,jsonb,text,integer,uuid)
 from public,anon,authenticated;
grant execute on function public.elam_pack_weight(integer),
 public.elam_save_pack(uuid,uuid,integer,integer,integer,boolean,uuid),
 public.elam_delete_pack(uuid,uuid,uuid),public.elam_delete_product(uuid,uuid),
 public.elam_upi_quote(jsonb,text),public.elam_upi_place(jsonb,jsonb,text,integer,uuid) to service_role;
commit;
