-- ELAM catalogue and delivery extension. Apply after migrations 001-013.
-- Repeat-safe: existing flat rates, PIN exceptions, products, stock and orders are retained.
-- No sample tariff is installed or enabled. Weight rates require explicit owner verification.
begin;

do $$ begin
 if to_regclass('public.elam_checkout_retired') is null
  or to_regprocedure('public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)') is null then
  raise exception 'Apply ELAM migrations 001-013 before migration 014';
 end if;
end $$;

-- An unmeasured draft is represented by NULL, never by the pickle's net weight.
alter table public.elam_packs alter column shipping_grams drop not null;
do $$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.elam_packs'::regclass
  and conname='elam_packs_active_shipping_weight') then
  alter table public.elam_packs add constraint elam_packs_active_shipping_weight
   check(not active or shipping_grams is not null);
 end if;
end $$;

alter table public.elam_delivery_regions add column if not exists rate_mode text not null default 'flat'
 check(rate_mode in ('flat','weight_tiers'));
create table if not exists public.elam_delivery_weight_rates (
 state_code text not null default 'KL' references public.elam_delivery_regions(state_code) on delete restrict,
 max_weight_grams integer not null check(max_weight_grams between 1 and 10000),
 postage_paise integer not null check(postage_paise between 0 and 1000000),
 packing_paise integer not null check(packing_paise between 0 and 1000000),
 reviewed_at timestamptz,
 primary key(state_code,max_weight_grams),
 check(postage_paise+packing_paise<=1000000)
);
alter table public.elam_delivery_weight_rates enable row level security;
revoke all on public.elam_delivery_weight_rates from public,anon,authenticated,service_role;
grant select on public.elam_delivery_weight_rates to service_role;

-- Preserve the two-argument PIN/serviceability RPC. This additional helper is
-- used only after checkout has summed the measured packed weights of all units.
-- A legacy PIN exception is the complete delivery charge and overrides a band.
create or replace function public.elam_delivery_charge(p_pin text,p_state text,p_grams integer) returns integer
language plpgsql security definer set search_path='' as $$
declare region public.elam_delivery_regions%rowtype; zone public.elam_delivery_zones%rowtype;
 band public.elam_delivery_weight_rates%rowtype;
begin
 if p_grams is null or p_grams not between 1 and 10000 then raise exception 'Invalid packed parcel weight'; end if;
 if lower(trim(coalesce(p_state,'')))<>'kerala' or p_pin is null or p_pin !~ '^[1-9][0-9]{5}$' then
  raise exception 'This is not a listed Kerala postal PIN';
 end if;
 perform pin from public.elam_kerala_pins where pin=p_pin for share;
 if not found then raise exception 'This is not a listed Kerala postal PIN'; end if;
 select * into region from public.elam_delivery_regions where state_code='KL' for share;
 if not found or not region.enabled then raise exception 'Kerala delivery is currently closed'; end if;
 if p_grams>region.max_weight_grams then raise exception 'Parcel exceeds the configured weight limit'; end if;
 select * into zone from public.elam_delivery_zones where pin=p_pin for share;
 if found then
  if not zone.enabled then raise exception 'This PIN is temporarily closed'; end if;
  return zone.postage_paise;
 end if;
 if region.rate_mode='flat' then return region.postage_paise; end if;
 select * into band from public.elam_delivery_weight_rates
  where state_code='KL' and max_weight_grams>=p_grams order by max_weight_grams limit 1 for share;
 if not found or band.reviewed_at is null then raise exception 'Delivery weight rates need review'; end if;
 return band.postage_paise+band.packing_paise;
end $$;

-- Saving verified bands replaces the complete profile in one transaction.
-- Checkout and catalogue writes use the same lock, so no partial profile can be quoted.
create or replace function public.elam_save_delivery_weight_rates(p_rates jsonb,p_max_grams integer,p_verified boolean,p_actor uuid)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; ceiling integer; postal integer; packing integer; ceilings integer[]:='{}';
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_verified is distinct from true then raise exception 'Verify the postal service, tax and packing charges first'; end if;
 if p_max_grams is null or p_max_grams not between 1 and 10000 or p_rates is null
  or jsonb_typeof(p_rates)<>'array' or jsonb_array_length(p_rates) not between 1 and 20 then
  raise exception 'Add one to twenty valid delivery weight bands';
 end if;
 for item in select value from jsonb_array_elements(p_rates) loop
  if jsonb_typeof(item)<>'object'
   or jsonb_typeof(item->'max_weight_grams') is distinct from 'number'
   or jsonb_typeof(item->'postage_paise') is distinct from 'number'
   or jsonb_typeof(item->'packing_paise') is distinct from 'number'
   or (item->>'max_weight_grams') !~ '^[0-9]{1,5}$'
   or (item->>'postage_paise') !~ '^[0-9]{1,7}$'
   or (item->>'packing_paise') !~ '^[0-9]{1,7}$' then raise exception 'Invalid delivery weight band'; end if;
  ceiling:=(item->>'max_weight_grams')::integer;
  postal:=(item->>'postage_paise')::integer;
  packing:=(item->>'packing_paise')::integer;
  if ceiling not between 1 and 10000 or postal not between 0 and 1000000
   or packing not between 0 and 1000000 or postal+packing>1000000
   or ceiling=any(ceilings) then raise exception 'Invalid or repeated delivery weight band'; end if;
  ceilings:=array_append(ceilings,ceiling);
 end loop;
 if p_max_grams>(select max(v) from unnest(ceilings) v) then
  raise exception 'The weight bands must cover the whole parcel limit';
 end if;
 perform state_code from public.elam_delivery_regions where state_code='KL' for update;
 if not found then raise exception 'Kerala delivery configuration unavailable'; end if;
 delete from public.elam_delivery_weight_rates where state_code='KL';
 insert into public.elam_delivery_weight_rates(state_code,max_weight_grams,postage_paise,packing_paise,reviewed_at)
  select 'KL',(value->>'max_weight_grams')::integer,(value->>'postage_paise')::integer,
   (value->>'packing_paise')::integer,now() from jsonb_array_elements(p_rates);
 update public.elam_delivery_regions set rate_mode='weight_tiers',max_weight_grams=p_max_grams,
  enabled=true,reviewed_at=now() where state_code='KL';
end $$;

create or replace function public.elam_save_pack(p_id uuid,p_product uuid,p_net integer,p_shipping integer,p_price integer,p_active boolean,p_actor uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare existing public.elam_packs%rowtype; result uuid;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 perform id from public.elam_products where id=p_product and deleted_at is null for update;
 if not found then raise exception 'Product unavailable'; end if;
 if p_net is null or p_net not between 1 and 5000
  or (p_shipping is not null and (p_shipping<p_net or p_shipping>10000))
  or (p_active and p_shipping is null)
  or p_price is null or p_price not between 100 and 10000000 or p_active is null then
  raise exception 'Invalid pack weight or price; an active size needs a measured packed weight';
 end if;
 if p_id is not null then
  select * into existing from public.elam_packs where id=p_id and product_id=p_product and deleted_at is null for update;
  if not found then raise exception 'Pack unavailable'; end if;
  if existing.net_grams<>p_net and exists(select 1 from public.elam_upi_lines where pack_id=p_id) then
   raise exception 'This size has order history. Add a new size instead of changing its weight';
  end if;
  if existing.reserved>0 and (existing.net_grams<>p_net or existing.shipping_grams is distinct from p_shipping) then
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

create or replace function public.elam_upi_quote(p_lines jsonb,p_pin text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype;
 postage integer; subtotal bigint:=0; jars integer:=0; grams integer:=0;
 count_lines integer; ids uuid[]; max_grams integer;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 perform public.elam_upi_release_expired();
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
  then raise exception 'Your bag is empty or invalid'; end if;
 perform public.elam_upi_postage(p_pin,'Kerala');
 select max_weight_grams into strict max_grams from public.elam_delivery_regions where state_code='KL' for share;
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
  if not found or p.deleted_at is not null or p.size_conflict or not p.active
   or p.shipping_grams is null or p.stock_on_hand-p.reserved<r.qty then raise exception 'A pack has sold out'; end if;
  select * into product from public.elam_products where id=p.product_id;
  if not found or product.deleted_at is not null or not product.published
   then raise exception 'This variety is unavailable for this PIN'; end if;
  subtotal:=subtotal+p.price_paise::bigint*r.qty;
  jars:=jars+r.qty; grams:=grams+p.shipping_grams*r.qty;
  if jars>10 or grams>max_grams then raise exception 'Parcel exceeds the configured weight or quantity limit'; end if;
 end loop;
 postage:=public.elam_delivery_charge(p_pin,'Kerala',grams);
 if subtotal+postage>10000000 then raise exception 'Order total too large'; end if;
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
 if found then return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0')); end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
  or p_details is null or jsonb_typeof(p_details)<>'object' or p_pin is null or p_pin !~ '^[1-9][0-9]{5}$' then raise exception 'Invalid order'; end if;
 if (select details->>'open' from public.elam_business where singleton=true) is distinct from 'true'
  then raise exception 'The pantry is closed for orders'; end if;
 perform public.elam_upi_postage(p_pin,p_details->>'state');
 select max_weight_grams into strict max_grams from public.elam_delivery_regions where state_code='KL' for share;
 if length(trim(coalesce(p_details->>'name',''))) not between 2 and 100 or
  coalesce(p_details->>'phone','') !~ '^[6-9][0-9]{9}$' or length(trim(coalesce(p_details->>'address1',''))) not between 5 and 200 or
  length(trim(coalesce(p_details->>'city',''))) not between 2 and 80 or
  length(trim(coalesce(p_details->>'state',''))) not between 2 and 80 or length(coalesce(p_details->>'address2',''))>200 or
  length(coalesce(p_details->>'email',''))>254 then raise exception 'Check your address and contact details'; end if;
 select count(*),array_agg((x->>'pack')::uuid order by x->>'pack') into count_lines,ids
 from jsonb_array_elements(p_lines) x
 where jsonb_typeof(x)='object' and (x->>'pack') ~ '^[0-9a-f-]{36}$' and
  jsonb_typeof(x->'quantity')='number' and (x->>'quantity') ~ '^[1-9][0-9]?$';
 if count_lines<>jsonb_array_length(p_lines) or count_lines<>(select count(distinct i) from unnest(ids) i)
  then raise exception 'Invalid or repeated pack'; end if;
 perform public.elam_upi_release_expired();
 if (select count(*) from public.elam_upi_orders where phone=p_details->>'phone' and payment_status='pending')>=3
  then raise exception 'Please finish or wait for an earlier order before placing another'; end if;
 perform pr.id from public.elam_products pr where exists(
  select 1 from public.elam_packs pa where pa.product_id=pr.id and pa.id=any(ids)
 ) order by pr.id for share;
 for r in select x->>'pack' as pack,(x->>'quantity')::integer as quantity
  from jsonb_array_elements(p_lines) x order by x->>'pack' loop
  qty:=r.quantity;
  if qty>10 then raise exception 'Too many jars in one order'; end if;
  select * into p from public.elam_packs where id=r.pack::uuid for update;
  if not found or p.deleted_at is not null or p.size_conflict or not p.active
   or p.shipping_grams is null or p.stock_on_hand-p.reserved<qty then raise exception 'A pack has sold out'; end if;
  select * into product from public.elam_products where id=p.product_id;
  if not found or product.deleted_at is not null or not product.published
   then raise exception 'A variety cannot be posted to that PIN'; end if;
  subtotal:=subtotal+p.price_paise::bigint*qty;
  jar_count:=jar_count+qty; shipment_grams:=shipment_grams+p.shipping_grams*qty;
  if jar_count>10 or shipment_grams>max_grams then raise exception 'Parcel exceeds the configured weight or quantity limit'; end if;
 end loop;
 postage:=public.elam_delivery_charge(p_pin,p_details->>'state',shipment_grams);
 if subtotal+postage>10000000 then raise exception 'Order total too large'; end if;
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
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'));
end $$;

revoke all on function public.elam_delivery_charge(text,text,integer),
 public.elam_save_delivery_weight_rates(jsonb,integer,boolean,uuid),
 public.elam_save_pack(uuid,uuid,integer,integer,integer,boolean,uuid),
 public.elam_upi_quote(jsonb,text),public.elam_upi_place(jsonb,jsonb,text,integer,uuid)
 from public,anon,authenticated;
grant execute on function public.elam_delivery_charge(text,text,integer),
 public.elam_save_delivery_weight_rates(jsonb,integer,boolean,uuid),
 public.elam_save_pack(uuid,uuid,integer,integer,integer,boolean,uuid),
 public.elam_upi_quote(jsonb,text),public.elam_upi_place(jsonb,jsonb,text,integer,uuid) to service_role;

notify pgrst,'reload schema';
commit;
