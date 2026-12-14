-- Run once after 001-004. No Shopify tables are altered or deleted.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('elam-products','elam-products',false,5242880,array['image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy elam_product_object_private on storage.objects as restrictive for all to anon,authenticated
using (bucket_id <> 'elam-products') with check (bucket_id <> 'elam-products');

create table public.elam_products (
 id uuid primary key default gen_random_uuid(), handle text not null unique check(handle ~ '^[a-z0-9][a-z0-9-]{0,119}$'),
 name text not null check(length(trim(name)) between 2 and 140), category text not null default 'Pickles',
 kind text not null check(kind in ('plant','fish','beef','other')),
 description text not null default '', preparation text not null default 'ready' check(preparation in ('ready','to_order')),
 lead_time text not null default '', ingredients text not null default '', allergens text not null default '',
 storage text not null default '', storage_after text not null default '', shelf_life text not null default '',
 dietary text not null default '', species text not null default '', label_details text not null default '',
 label_version text not null default '', delivery_pins text[] not null default '{}',
 published boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(not published or (length(trim(ingredients))>0 and length(trim(storage))>0 and length(trim(shelf_life))>0 and length(trim(label_version))>0 and cardinality(delivery_pins)>0))
);
create table public.elam_packs (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.elam_products(id) on delete restrict,
 name text not null check(length(trim(name)) between 2 and 80), net_grams integer not null check(net_grams>0 and net_grams<=10000),
 shipping_grams integer not null check(shipping_grams>=net_grams and shipping_grams<=5000),
 price_paise integer not null check(price_paise between 100 and 10000000),
 stock_on_hand integer not null default 0 check(stock_on_hand>=0), reserved integer not null default 0 check(reserved>=0 and reserved<=stock_on_hand),
 active boolean not null default false, unique(product_id,name)
);
create table public.elam_product_photos (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.elam_products(id) on delete cascade,
 path text not null unique, alt text not null check(length(trim(alt)) between 3 and 200), sort_order integer not null default 0,
 created_at timestamptz not null default now()
);
create table public.elam_delivery_zones (
 pin text primary key check(pin ~ '^[1-9][0-9]{5}$'), postage_paise integer not null check(postage_paise between 0 and 1000000),
 enabled boolean not null default false, reviewed_at timestamptz not null default now()
);
create table public.elam_upi_orders (
 id uuid primary key default gen_random_uuid(), order_no bigint generated always as identity unique,
 client_operation uuid not null unique,
 ticket uuid not null unique default gen_random_uuid(), customer_name text not null, phone text not null,
 email text not null default '', address1 text not null, address2 text not null default '', city text not null, state text not null, pin text not null,
 subtotal_paise integer not null, postage_paise integer not null, total_paise integer not null,
 payment_status text not null default 'pending' check(payment_status in ('pending','expired','review','paid','refunded')),
 stage text not null default 'received' check(stage in ('received','confirmed','preparing','cooking','packing','on_hold','shipped','delivered','cancelled')),
 article text, payment_utr text unique, verified_by uuid, verified_at timestamptz,
 expires_at timestamptz not null default now()+interval '30 minutes', created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), revision integer not null default 0,
 check(total_paise=subtotal_paise+postage_paise),
 check(payment_status<>'paid' or (payment_utr is not null and verified_at is not null)),
 check(stage in ('received','cancelled') or payment_status in ('paid','refunded'))
);
create index elam_upi_pending_expiry on public.elam_upi_orders(expires_at) where payment_status='pending';
create table public.elam_upi_lines (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.elam_upi_orders(id) on delete restrict,
 pack_id uuid not null references public.elam_packs(id) on delete restrict, product_name text not null, pack_name text not null,
 preparation text not null, quantity integer not null check(quantity between 1 and 10), unit_paise integer not null,
 unique(order_id,pack_id)
);
create table public.elam_upi_events (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.elam_upi_orders(id) on delete restrict,
 event text not null, note text not null default '', actor uuid, operation uuid unique,
 created_at timestamptz not null default now()
);
create table public.elam_stock_moves (
 id uuid primary key default gen_random_uuid(), pack_id uuid not null references public.elam_packs(id) on delete restrict,
 delta integer not null check(delta<>0), reason text not null, actor uuid not null,
 operation uuid not null unique, created_at timestamptz not null default now()
);

alter table public.elam_products enable row level security;
alter table public.elam_packs enable row level security;
alter table public.elam_product_photos enable row level security;
alter table public.elam_delivery_zones enable row level security;
alter table public.elam_upi_orders enable row level security;
alter table public.elam_upi_lines enable row level security;
alter table public.elam_upi_events enable row level security;
alter table public.elam_stock_moves enable row level security;
revoke all on public.elam_products, public.elam_packs, public.elam_product_photos, public.elam_delivery_zones,
 public.elam_upi_orders, public.elam_upi_lines, public.elam_upi_events, public.elam_stock_moves from public,anon,authenticated;
grant select,insert,update,delete on public.elam_products, public.elam_packs, public.elam_product_photos,
 public.elam_delivery_zones, public.elam_upi_orders, public.elam_upi_lines, public.elam_upi_events,
 public.elam_stock_moves to service_role;
grant usage,select on sequence public.elam_upi_orders_order_no_seq to service_role;
-- Product photos and all order/contact fields remain inaccessible from browser Supabase clients.

create function public.elam_upi_release_expired() returns integer language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; n integer:=0;
begin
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

create function public.elam_upi_place(p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,p_op uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype; zone public.elam_delivery_zones%rowtype;
 o public.elam_upi_orders%rowtype; subtotal bigint:=0; count_lines integer; qty integer; ids uuid[];
 jar_count integer:=0; shipment_grams integer:=0;
begin
 if p_op is null or p_expected_total is null then raise exception 'An order reference and reviewed total are required'; end if;
 select * into o from public.elam_upi_orders where client_operation=p_op;
 if found then return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,6,'0')); end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
  or jsonb_typeof(p_details)<>'object' or p_pin !~ '^[1-9][0-9]{5}$' then raise exception 'Invalid order'; end if;
 if (select details->>'open' from public.elam_business where singleton=true) is distinct from 'true'
  then raise exception 'The pantry is closed for orders'; end if;
 select * into zone from public.elam_delivery_zones where pin=p_pin and enabled;
 if not found then raise exception 'Postage is unavailable for that PIN'; end if;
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
 -- Locks in a stable order serialize simultaneous buyers and stock edits.
 for r in select x->>'pack' as pack, (x->>'quantity')::integer as quantity
  from jsonb_array_elements(p_lines) x order by x->>'pack' loop
  qty:=r.quantity;
  if qty>10 then raise exception 'Too many jars in one order'; end if;
  select * into p from public.elam_packs where id=r.pack::uuid for update;
  if not found or not p.active or p.stock_on_hand-p.reserved<qty then raise exception 'A pack has sold out'; end if;
  select * into product from public.elam_products where id=p.product_id;
  if not found or not product.published or not p_pin=any(product.delivery_pins)
   then raise exception 'A variety cannot be posted to that PIN'; end if;
  subtotal:=subtotal+(p.price_paise::bigint*qty);
  jar_count:=jar_count+qty; shipment_grams:=shipment_grams+p.shipping_grams*qty;
  if jar_count>10 or shipment_grams>5000 then raise exception 'Limit each parcel to 10 jars and 5 kg'; end if;
  if subtotal+zone.postage_paise>10000000 then raise exception 'Order total too large'; end if;
 end loop;
 if subtotal+zone.postage_paise<>p_expected_total then raise exception 'The total changed; review your postage and jars again'; end if;
 insert into public.elam_upi_orders(client_operation,customer_name,phone,email,address1,address2,city,state,pin,subtotal_paise,postage_paise,total_paise)
 values(p_op,trim(p_details->>'name'),p_details->>'phone',coalesce(p_details->>'email',''),trim(p_details->>'address1'),
  trim(coalesce(p_details->>'address2','')),trim(p_details->>'city'),trim(p_details->>'state'),p_pin,subtotal::integer,zone.postage_paise,(subtotal+zone.postage_paise)::integer)
 returning * into o;
 for r in select x->>'pack' as pack,(x->>'quantity')::integer as quantity
  from jsonb_array_elements(p_lines) x order by x->>'pack' loop
  select * into p from public.elam_packs where id=r.pack::uuid;
  select * into product from public.elam_products where id=p.product_id;
  update public.elam_packs set reserved=reserved+r.quantity where id=p.id;
  insert into public.elam_upi_lines(order_id,pack_id,product_name,pack_name,preparation,quantity,unit_paise)
   values(o.id,p.id,product.name,p.name,product.preparation,r.quantity,p.price_paise);
 end loop;
 insert into public.elam_upi_events(order_id,event) values(o.id,'created');
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,6,'0'));
end $$;

create function public.elam_upi_confirm(p_id uuid,p_utr text,p_actor uuid,p_op uuid) returns text
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; locked_pack record; unavailable boolean:=false;
begin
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

create function public.elam_upi_cancel(p_id uuid,p_actor uuid,p_op uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; locked_pack record;
begin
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

create function public.elam_upi_refund(p_id uuid,p_reference text,p_actor uuid,p_op uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if length(trim(coalesce(p_reference,''))) not between 6 and 100 then raise exception 'Enter the actual bank refund reference'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 if exists(select from public.elam_upi_events where operation=p_op and order_id=p_id) then return; end if;
 if o.payment_status not in ('paid','review') or o.stage in ('shipped','delivered')
  then raise exception 'Only unshipped verified payments can be marked refunded'; end if;
 update public.elam_upi_orders set payment_status='refunded',stage='cancelled',updated_at=now(),revision=revision+1 where id=p_id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation)
  values(p_id,'refunded','Actual bank refund reference: '||trim(p_reference),p_actor,p_op);
 -- Paid stock was consumed; a physical return is a separate stock adjustment after inspection.
end $$;

create function public.elam_upi_set_stage(p_id uuid,p_expected integer,p_stage text,p_note text,p_article text,p_actor uuid,p_op uuid)
returns void language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype;
begin
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 select * into strict o from public.elam_upi_orders where id=p_id for update;
 if exists(select from public.elam_upi_events where operation=p_op and order_id=p_id) then return; end if;
 if o.payment_status<>'paid' or o.revision<>p_expected then raise exception 'Refresh this paid order'; end if;
 if p_stage not in ('confirmed','preparing','cooking','packing','on_hold','shipped','delivered')
  or length(coalesce(p_note,''))>360 then raise exception 'Invalid update'; end if;
 if p_stage='shipped' and (p_article is null or p_article !~ '^[A-Z0-9]{6,35}$')
  then raise exception 'Enter the India Post receipt number'; end if;
 if p_stage='delivered' and o.stage<>'shipped' then raise exception 'Mark the parcel shipped first'; end if;
 if o.stage in ('delivered','cancelled') then raise exception 'This order is closed'; end if;
 update public.elam_upi_orders set stage=p_stage,article=case when p_stage='shipped' then p_article else article end,
  revision=revision+1,updated_at=now() where id=p_id;
 insert into public.elam_upi_events(order_id,event,note,actor,operation)
  values(p_id,p_stage,coalesce(p_note,''),p_actor,p_op);
end $$;

create function public.elam_upi_stock(p_pack uuid,p_delta integer,p_reason text,p_actor uuid,p_op uuid)
returns void language plpgsql security definer set search_path='' as $$
declare p public.elam_packs%rowtype;
begin
 if not exists(select from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if exists(select from public.elam_stock_moves where operation=p_op and pack_id=p_pack and actor=p_actor and delta=p_delta) then return; end if;
 if p_delta=0 or abs(p_delta)>10000 or length(trim(p_reason)) not between 3 and 120 then raise exception 'Invalid stock adjustment'; end if;
 select * into strict p from public.elam_packs where id=p_pack for update;
 if p.stock_on_hand+p_delta<p.reserved or p.stock_on_hand+p_delta<0 then raise exception 'Reserved stock cannot be removed'; end if;
 update public.elam_packs set stock_on_hand=stock_on_hand+p_delta where id=p_pack;
 insert into public.elam_stock_moves(pack_id,delta,reason,actor,operation) values(p_pack,p_delta,p_reason,p_actor,p_op);
end $$;

revoke all on function public.elam_upi_place(jsonb,jsonb,text,integer,uuid), public.elam_upi_release_expired(),
 public.elam_upi_confirm(uuid,text,uuid,uuid),public.elam_upi_set_stage(uuid,integer,text,text,text,uuid,uuid),
 public.elam_upi_stock(uuid,integer,text,uuid,uuid),public.elam_upi_cancel(uuid,uuid,uuid),
 public.elam_upi_refund(uuid,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.elam_upi_place(jsonb,jsonb,text,integer,uuid),public.elam_upi_release_expired(),
 public.elam_upi_confirm(uuid,text,uuid,uuid),public.elam_upi_set_stage(uuid,integer,text,text,text,uuid,uuid),
 public.elam_upi_stock(uuid,integer,text,uuid,uuid),public.elam_upi_cancel(uuid,uuid,uuid),
 public.elam_upi_refund(uuid,text,uuid,uuid) to service_role;
commit;
