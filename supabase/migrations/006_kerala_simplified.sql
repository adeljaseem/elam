-- Upgrade for an existing 2.0.0 Supabase project. Apply once after 005.
-- PIN snapshot from India Post Kerala Circle office list (November 2020); excludes Mahe and Lakshadweep.
-- A later online office list contains obviously malformed PIN rows, so only the verified source is seeded.
-- This directory is an address plausibility check, not a live parcel-service guarantee.
begin;
-- The old per-product delivery_pins column is retained for compatibility but ignored by checkout.
alter table public.elam_product_photos add column is_label_photo boolean not null default false;
-- Existing photos cannot safely be assumed to show the complete current label.
-- Pause any previously published varieties until the owner adds one and republishes.
update public.elam_products set published=false where published;
do $$ declare c record; begin
 for c in select conname from pg_constraint
  where conrelid='public.elam_products'::regclass and contype='c'
   and pg_get_constraintdef(oid) like '%published%' loop
  execute format('alter table public.elam_products drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.elam_products add constraint elam_products_sale_information
 check(not published or length(trim(ingredients))>0);

create table public.elam_kerala_pins (
 pin text primary key check(pin ~ '^[1-9][0-9]{5}$'),
 source text not null default 'India Post Kerala Circle directory',
 added_at timestamptz not null default now()
);
insert into public.elam_kerala_pins(pin) select unnest(array[
  '670001','670002','670003','670004','670005','670006','670007','670008','670009','670010','670011','670012','670013','670014','670017','670018','670051','670101','670102','670103','670104','670105',
  '670106','670107','670141','670142','670143','670301','670302','670303','670304','670305','670306','670307','670308','670309','670310','670325','670327','670331','670334','670353','670358','670501',
  '670502','670503','670504','670511','670521','670561','670562','670563','670567','670571','670581','670582','670591','670592','670593','670594','670595','670601','670602','670604','670611','670612',
  '670613','670621','670622','670631','670632','670633','670641','670642','670643','670644','670645','670646','670649','670650','670651','670661','670662','670663','670671','670672','670673','670674',
  '670675','670676','670691','670692','670693','670694','670701','670702','670703','670704','670705','670706','670708','670721','670731','670741','671121','671122','671123','671124','671310','671311',
  '671312','671313','671314','671315','671316','671317','671318','671319','671320','671321','671322','671323','671324','671326','671348','671351','671531','671532','671533','671534','671541','671542',
  '671543','671551','671552','673001','673002','673003','673004','673005','673006','673007','673008','673009','673010','673011','673012','673014','673015','673016','673017','673018','673019','673020',
  '673021','673027','673028','673029','673032','673051','673101','673102','673103','673104','673105','673106','673121','673122','673123','673124','673301','673302','673303','673304','673305','673306',
  '673307','673308','673309','673311','673312','673313','673314','673315','673316','673317','673323','673328','673501','673502','673503','673504','673505','673506','673507','673508','673509','673513',
  '673517','673521','673522','673523','673524','673525','673526','673527','673528','673529','673541','673542','673570','673571','673572','673573','673574','673575','673576','673577','673579','673580',
  '673581','673582','673585','673586','673591','673592','673593','673595','673596','673601','673602','673603','673604','673611','673612','673613','673614','673615','673616','673620','673631','673632',
  '673633','673634','673635','673636','673637','673638','673639','673640','673641','673642','673645','673647','673655','673661','676101','676102','676103','676104','676105','676106','676107','676108',
  '676109','676121','676122','676123','676301','676302','676303','676304','676305','676306','676307','676309','676311','676312','676317','676319','676320','676501','676502','676503','676504','676505',
  '676506','676507','676508','676509','676510','676517','676519','676521','676522','676523','676525','676528','676541','676542','676551','676552','676553','676561','676562','678001','678002','678003',
  '678004','678005','678006','678007','678008','678009','678010','678011','678012','678013','678014','678051','678101','678102','678103','678104','678501','678502','678503','678504','678505','678506',
  '678507','678508','678510','678512','678531','678532','678533','678534','678541','678542','678543','678544','678545','678546','678551','678552','678553','678554','678555','678556','678557','678571',
  '678572','678573','678574','678581','678582','678583','678591','678592','678593','678594','678595','678596','678597','678598','678601','678611','678612','678613','678621','678622','678623','678624',
  '678631','678632','678633','678641','678642','678651','678661','678671','678681','678682','678683','678684','678685','678686','678687','678688','678701','678702','678703','678704','678705','678706',
  '678721','678722','678731','678732','678762','679101','679102','679103','679104','679105','679106','679121','679122','679123','679301','679302','679303','679304','679305','679306','679307','679308',
  '679309','679313','679321','679322','679323','679324','679325','679326','679327','679328','679329','679330','679331','679332','679333','679334','679335','679336','679337','679338','679339','679340',
  '679341','679357','679501','679502','679503','679504','679505','679506','679511','679512','679513','679514','679515','679516','679521','679522','679523','679531','679532','679533','679534','679535',
  '679536','679551','679552','679553','679554','679561','679562','679563','679564','679571','679572','679573','679574','679575','679576','679577','679578','679579','679580','679581','679582','679583',
  '679584','679585','679586','679587','679591','680001','680002','680003','680004','680005','680006','680007','680008','680009','680010','680011','680012','680013','680014','680020','680021','680022',
  '680026','680027','680028','680101','680102','680103','680104','680121','680122','680123','680125','680301','680302','680303','680304','680305','680306','680307','680308','680309','680310','680311',
  '680312','680317','680501','680502','680503','680504','680505','680506','680507','680508','680509','680510','680511','680512','680513','680514','680515','680516','680517','680518','680519','680520',
  '680521','680522','680523','680524','680541','680542','680543','680544','680545','680546','680551','680552','680553','680555','680561','680562','680563','680564','680565','680566','680567','680568',
  '680569','680570','680571','680581','680582','680583','680584','680585','680586','680587','680588','680589','680590','680591','680594','680596','680601','680602','680604','680611','680612','680613',
  '680614','680615','680616','680617','680618','680619','680620','680623','680631','680641','680642','680651','680652','680653','680654','680655','680656','680661','680662','680663','680664','680665',
  '680666','680667','680668','680669','680670','680671','680681','680682','680683','680684','680685','680686','680687','680688','680689','680691','680697','680699','680701','680702','680703','680711',
  '680712','680721','680722','680724','680731','680732','680733','680734','680741','680751','682001','682002','682003','682004','682005','682006','682007','682008','682009','682010','682011','682012',
  '682013','682015','682016','682017','682018','682019','682020','682021','682022','682023','682024','682025','682026','682027','682028','682029','682030','682031','682032','682033','682034','682035',
  '682036','682037','682038','682039','682040','682041','682042','682050','682051','682301','682302','682303','682304','682305','682306','682307','682308','682309','682310','682311','682312','682313',
  '682314','682315','682316','682317','682501','682502','682503','682504','682505','682506','682507','682508','682509','682511','683101','683102','683104','683105','683106','683108','683110','683111',
  '683112','683501','683502','683503','683511','683512','683513','683514','683515','683516','683517','683518','683519','683520','683521','683522','683541','683542','683543','683544','683545','683546',
  '683547','683548','683549','683550','683556','683561','683562','683563','683565','683571','683572','683573','683574','683575','683576','683577','683578','683579','683580','683581','683585','683587',
  '683589','683594','685501','685503','685505','685507','685508','685509','685511','685512','685514','685515','685531','685532','685533','685535','685551','685552','685553','685554','685561','685562',
  '685563','685565','685566','685571','685581','685582','685583','685584','685585','685586','685587','685588','685589','685590','685591','685595','685601','685602','685603','685604','685605','685606',
  '685607','685608','685609','685612','685613','685614','685615','685616','685618','685619','685620','686001','686002','686003','686004','686005','686006','686007','686008','686009','686010','686011',
  '686012','686013','686014','686015','686016','686017','686018','686019','686020','686021','686022','686041','686101','686102','686103','686104','686105','686106','686121','686122','686123','686141',
  '686143','686144','686146','686501','686502','686503','686504','686505','686506','686507','686508','686509','686510','686511','686512','686513','686514','686515','686516','686517','686518','686519',
  '686520','686521','686522','686531','686532','686533','686534','686535','686536','686537','686538','686539','686540','686541','686542','686543','686544','686545','686546','686547','686548','686555',
  '686560','686561','686562','686563','686564','686571','686572','686573','686574','686575','686576','686577','686578','686579','686580','686581','686582','686583','686584','686585','686586','686587',
  '686601','686602','686603','686604','686605','686606','686607','686608','686609','686610','686611','686612','686613','686616','686630','686631','686632','686633','686634','686635','686636','686637',
  '686651','686652','686653','686661','686662','686663','686664','686665','686666','686667','686668','686669','686670','686671','686672','686673','686681','686691','686692','686693','688001','688002',
  '688003','688004','688005','688006','688007','688008','688009','688011','688012','688013','688014','688501','688502','688503','688504','688505','688506','688521','688522','688523','688524','688525',
  '688526','688527','688528','688529','688530','688531','688532','688533','688534','688535','688536','688537','688538','688539','688540','688541','688555','688561','688562','688570','688582','689101',
  '689102','689103','689104','689105','689106','689107','689108','689109','689110','689111','689112','689113','689115','689121','689122','689123','689124','689126','689501','689502','689503','689504',
  '689505','689506','689507','689508','689509','689510','689511','689512','689513','689514','689515','689520','689521','689531','689532','689533','689541','689542','689543','689544','689545','689546',
  '689547','689548','689549','689550','689551','689571','689572','689573','689574','689581','689582','689583','689584','689585','689586','689587','689588','689589','689590','689591','689592','689594',
  '689595','689597','689602','689611','689612','689613','689614','689615','689621','689622','689623','689624','689625','689626','689627','689641','689642','689643','689644','689645','689646','689647',
  '689648','689649','689650','689652','689653','689654','689656','689661','689662','689663','689664','689666','689667','689668','689671','689672','689673','689674','689675','689676','689677','689678',
  '689691','689692','689693','689694','689695','689696','689698','689699','689711','689713','690101','690102','690103','690104','690105','690106','690107','690108','690110','690501','690502','690503',
  '690504','690505','690506','690507','690508','690509','690510','690511','690512','690513','690514','690515','690516','690517','690518','690519','690520','690521','690522','690523','690524','690525',
  '690526','690527','690528','690529','690530','690531','690532','690533','690534','690535','690536','690537','690538','690539','690540','690542','690544','690546','690547','690548','690558','690559',
  '690561','690571','690572','690573','690574','691001','691002','691003','691004','691005','691006','691007','691008','691009','691010','691011','691012','691013','691014','691015','691016','691019',
  '691020','691021','691301','691302','691303','691304','691305','691306','691307','691308','691309','691310','691311','691312','691319','691322','691331','691332','691333','691334','691500','691501',
  '691502','691503','691504','691505','691506','691507','691508','691509','691510','691511','691512','691515','691516','691520','691521','691522','691523','691524','691525','691526','691527','691530',
  '691531','691532','691533','691534','691535','691536','691537','691538','691540','691541','691543','691551','691552','691553','691554','691555','691556','691557','691559','691560','691566','691571',
  '691572','691573','691574','691576','691577','691578','691579','691581','691582','691583','691584','691585','691589','691590','691601','691602','695001','695002','695003','695004','695005','695006',
  '695007','695008','695009','695010','695011','695012','695013','695014','695015','695016','695017','695018','695019','695020','695021','695022','695023','695024','695025','695026','695027','695028',
  '695029','695030','695032','695033','695034','695035','695036','695038','695040','695042','695043','695051','695099','695101','695102','695103','695104','695121','695122','695123','695124','695125',
  '695126','695132','695133','695134','695141','695142','695143','695144','695145','695146','695301','695302','695303','695304','695305','695306','695307','695308','695309','695310','695311','695312',
  '695313','695316','695317','695318','695501','695502','695503','695504','695505','695506','695507','695508','695512','695513','695521','695522','695523','695524','695525','695526','695527','695528',
  '695541','695542','695543','695547','695551','695561','695562','695563','695564','695568','695570','695571','695572','695573','695574','695575','695581','695582','695583','695584','695585','695586',
  '695587','695588','695589','695601','695602','695603','695604','695605','695606','695607','695608','695609','695610','695611','695612','695614','695615'
]);
create table public.elam_delivery_regions (
 state_code text primary key check(state_code='KL'),
 postage_paise integer not null check(postage_paise between 0 and 1000000),
 enabled boolean not null default false,
 reviewed_at timestamptz
);
insert into public.elam_delivery_regions(state_code,postage_paise,enabled) values('KL',0,false);
alter table public.elam_kerala_pins enable row level security;
alter table public.elam_delivery_regions enable row level security;
revoke all on public.elam_kerala_pins,public.elam_delivery_regions from public,anon,authenticated;
grant select,insert,update,delete on public.elam_kerala_pins,public.elam_delivery_regions to service_role;

-- A verified Kerala postcode is still required; a state text field alone is not an address.
create function public.elam_upi_postage(p_pin text,p_state text) returns integer
language plpgsql security definer set search_path='' as $$
declare region public.elam_delivery_regions%rowtype; zone public.elam_delivery_zones%rowtype;
begin
 if lower(trim(coalesce(p_state,''))) <> 'kerala' or p_pin !~ '^[1-9][0-9]{5}$' or
  not exists(select 1 from public.elam_kerala_pins where pin=p_pin) then
  raise exception 'This is not a listed Kerala postal PIN';
 end if;
 select * into region from public.elam_delivery_regions where state_code='KL';
 if not found or not region.enabled then raise exception 'Kerala delivery is currently closed'; end if;
 select * into zone from public.elam_delivery_zones where pin=p_pin;
 if found then
  if not zone.enabled then raise exception 'This PIN is temporarily closed'; end if;
  return zone.postage_paise;
 end if;
 return region.postage_paise;
end $$;

create function public.elam_upi_quote(p_lines jsonb,p_pin text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype;
 postage integer; subtotal bigint:=0; jars integer:=0; grams integer:=0;
 count_lines integer; ids uuid[];
begin
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 20
  then raise exception 'Your bag is empty or invalid'; end if;
 postage:=public.elam_upi_postage(p_pin,'Kerala');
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
  if not found or not p.active or p.stock_on_hand-p.reserved<r.qty then raise exception 'A pack has sold out'; end if;
  select * into product from public.elam_products where id=p.product_id;
  if not found or not product.published
   then raise exception 'This variety is unavailable for this PIN'; end if;
  subtotal:=subtotal+p.price_paise::bigint*r.qty;
  jars:=jars+r.qty; grams:=grams+p.shipping_grams*r.qty;
  if jars>10 or grams>5000 or subtotal+postage>10000000 then raise exception 'Parcel limit exceeded'; end if;
 end loop;
 return jsonb_build_object('subtotal',subtotal,'postage',postage,'total',subtotal+postage);
end $$;

create or replace function public.elam_upi_place(p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,p_op uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r record; p public.elam_packs%rowtype; product public.elam_products%rowtype; postage integer;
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
 postage:=public.elam_upi_postage(p_pin,p_details->>'state');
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
  if not found or not product.published
   then raise exception 'A variety cannot be posted to that PIN'; end if;
  subtotal:=subtotal+(p.price_paise::bigint*qty);
  jar_count:=jar_count+qty; shipment_grams:=shipment_grams+p.shipping_grams*qty;
  if jar_count>10 or shipment_grams>5000 then raise exception 'Limit each parcel to 10 jars and 5 kg'; end if;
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
   values(o.id,p.id,product.name,p.name,product.preparation,r.quantity,p.price_paise);
 end loop;
 insert into public.elam_upi_events(order_id,event) values(o.id,'created');
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,6,'0'));
end $$;

revoke all on function public.elam_upi_postage(text,text),public.elam_upi_quote(jsonb,text) from public,anon,authenticated;
grant execute on function public.elam_upi_postage(text,text),public.elam_upi_quote(jsonb,text) to service_role;
commit;
