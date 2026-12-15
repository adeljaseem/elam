// Builds reviewable SQL files only. Does not connect to a database or execute SQL.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const data = JSON.parse(await readFile(new URL('docs/catalogue/launch-catalogue-data.json', root), 'utf8'));
if (data.products.length !== 12 || data.products.some(p => p.packs.map(v => v.net_grams).join(',') !== '200,500,1000'))
  throw Error('Expected the reviewed twelve-product, thirty-six-size catalogue.');
for (const p of data.products) {
  if (!/^[a-z0-9-]+$/.test(p.handle) || p.packs.some(v => !Number.isInteger(v.price_paise) || v.price_paise < 100))
    throw Error('Invalid catalogue handle or price.');
}
const publicRows = data.products.map(({ handle, name, category, kind, description, ingredients, allergens, species, pricing_tentative, packs }) =>
  ({ handle, name, category, kind, description, ingredients, allergens, species, pricing_tentative, packs }));
const rows = JSON.stringify(publicRows, null, 2);
if (rows.includes('$elam_catalogue_json$')) throw Error('Reserved SQL delimiter in catalogue.');
if (!/^[a-z0-9-]+$/.test(data.import_key)) throw Error('Invalid import key.');

const catalogue = `-- ELAM 2.6.6 starting catalogue. Generated from docs/catalogue/launch-catalogue-data.json.
-- Run the COMPLETE file in the Supabase SQL editor as the database owner, AFTER migration 014.
-- New: 12 draft products, each with 200 g, 500 g and 1 kg prices (36 sizes).
-- Matching existing sizes get approved prices ONCE; existing Dates prices remain unchanged while its cost is provisional.
-- IDs, photos, stock, reservations and orders stay intact.
-- Existing other sizes are hidden, not deleted. Existing food details are preserved unless empty on a draft.
-- All listed varieties become prepared-to-order. New sizes have no guessed packed weight or capacity.
-- Plain dates prices are provisional; both brine recipes still need their exact ingredient lists.
-- Rerunning this file is a no-op for catalogue data; it will NOT undo later admin edits.
begin;
select pg_advisory_xact_lock(6947321,2200);

do $elam_prerequisites$
begin
 if to_regclass('public.elam_delivery_weight_rates') is null
  or not exists(select 1 from pg_constraint where conrelid='public.elam_packs'::regclass
    and conname='elam_packs_active_shipping_weight') then
  raise exception 'Apply 014_catalog_delivery.sql before the launch catalogue';
 end if;
end $elam_prerequisites$;

-- Private receipt keeps this import one-time and retains the previous price/preparation metadata.
create table if not exists public.elam_catalog_import_runs (
 import_key text primary key,
 applied_at timestamptz not null default now(),
 details jsonb not null
);
alter table public.elam_catalog_import_runs enable row level security;
revoke all on public.elam_catalog_import_runs from public,anon,authenticated,service_role;
grant select on public.elam_catalog_import_runs to service_role;

do $elam_catalogue_import$
declare
 item jsonb; size jsonb; existing public.elam_products%rowtype; pack public.elam_packs%rowtype;
 target_product_id uuid; target_pack_id uuid; product_changes jsonb:='[]'; pack_changes jsonb:='[]';
 old_sizes jsonb:='[]'; matches integer;
begin
 if exists(select 1 from public.elam_catalog_import_runs where import_key='${data.import_key}') then
  raise notice 'Launch catalogue already imported. Existing prices, capacities and publication settings were not changed.';
  return;
 end if;
 for item in select value from jsonb_array_elements($elam_catalogue_json$
${rows}
$elam_catalogue_json$::jsonb) loop
  select * into existing from public.elam_products where handle=item->>'handle' for update;
  if found then
   if existing.deleted_at is not null or existing.kind<>item->>'kind' then
    raise exception 'Catalogue handle % belongs to an archived product or a different product type. No import was committed.',item->>'handle';
   end if;
   target_product_id:=existing.id;
   product_changes:=product_changes||jsonb_build_array(jsonb_build_object('id',target_product_id,'created',false,'before',to_jsonb(existing)));
   update public.elam_products set preparation='to_order',
    description=case when not published and trim(description)='' then item->>'description' else description end,
    ingredients=case when not published and trim(ingredients)='' then item->>'ingredients' else ingredients end,
    allergens=case when not published and trim(ingredients)='' and trim(allergens)='' then item->>'allergens' else allergens end,
    species=case when not published and trim(species)='' then item->>'species' else species end,
    updated_at=now()
   where id=target_product_id;
  else
   insert into public.elam_products(handle,name,category,kind,description,preparation,ingredients,allergens,species,published)
    values(item->>'handle',item->>'name',item->>'category',item->>'kind',item->>'description','to_order',
      item->>'ingredients',item->>'allergens',item->>'species',false) returning id into target_product_id;
   product_changes:=product_changes||jsonb_build_array(jsonb_build_object('id',target_product_id,'handle',item->>'handle','created',true));
  end if;
  for size in select value from jsonb_array_elements(item->'packs') loop
   select count(*) into matches from public.elam_packs
    where elam_packs.product_id=target_product_id and net_grams=(size->>'net_grams')::integer and deleted_at is null;
   if matches>1 then raise exception 'Resolve duplicate % g sizes for % before importing. No import was committed.',size->>'net_grams',item->>'handle'; end if;
   select * into pack from public.elam_packs
    where elam_packs.product_id=target_product_id and net_grams=(size->>'net_grams')::integer and deleted_at is null for update;
   if found then
    if pack.size_conflict then raise exception 'Resolve the conflicting % g size for % before importing.',size->>'net_grams',item->>'handle'; end if;
    pack_changes:=pack_changes||jsonb_build_array(jsonb_build_object('id',pack.id,'created',false,
      'price_updated',not coalesce((item->>'pricing_tentative')::boolean,false),'before',to_jsonb(pack)));
    if not coalesce((item->>'pricing_tentative')::boolean,false) then
     update public.elam_packs set price_paise=(size->>'price_paise')::integer where id=pack.id;
    end if;
   else
    -- A deleted historical size stays deleted. A newly created size gets its own UUID.
    insert into public.elam_packs(product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,reserved,active)
     values(target_product_id,public.elam_pack_weight((size->>'net_grams')::integer),(size->>'net_grams')::integer,
       null,(size->>'price_paise')::integer,0,0,false) returning id into target_pack_id;
    pack_changes:=pack_changes||jsonb_build_array(jsonb_build_object('id',target_pack_id,'product_id',target_product_id,'net_grams',size->'net_grams','created',true));
   end if;
  end loop;
  for pack in select * from public.elam_packs where elam_packs.product_id=target_product_id
    and deleted_at is null and net_grams not in (200,500,1000) and active for update loop
   old_sizes:=old_sizes||jsonb_build_array(jsonb_build_object('id',pack.id,'before',to_jsonb(pack)));
   update public.elam_packs set active=false where id=pack.id;
  end loop;
 end loop;
 insert into public.elam_catalog_import_runs(import_key,details) values('${data.import_key}',
  jsonb_build_object('products',product_changes,'packs',pack_changes,'hidden_legacy_sizes',old_sizes,
    'note','New sizes are drafts with zero capacity and no packed weight. Existing Dates prices were retained because its cost remains provisional. No delivery settings changed.'));
 raise notice 'Imported 12 varieties and their 36 target sizes. New sizes remain hidden until measured packed weights and kitchen capacity are entered.';
end $elam_catalogue_import$;
notify pgrst,'reload schema';
commit;

-- Read-only result: inspect the exact prices and readiness of all imported sizes.
select p.name,p.handle,p.preparation,p.published,v.net_grams,v.price_paise/100.0 as price_rupees,
 v.shipping_grams,v.stock_on_hand-v.reserved as available_capacity,v.active
from public.elam_products p join public.elam_packs v on v.product_id=p.id
where p.handle in (${data.products.map(p => "'" + p.handle + "'").join(',')})
 and p.deleted_at is null and v.deleted_at is null and v.net_grams in (200,500,1000)
order by p.name,v.net_grams;
`;

const rateRows = data.delivery.bands.map(b =>
  ` ('KL',${b.max_weight_grams},${b.postal_including_gst_paise},${b.customer_charge_paise - b.postal_including_gst_paise},null)`);
const delivery = `-- ELAM 2.6.6 suggested Kerala Speed Post Parcel RETAIL delivery + packing bands.
-- Official within-state tariff effective 01 August 2026, checked 15 December 2026.
-- Source: ${data.delivery.source}
-- Includes 18% GST on the carrier charge. Customer prices are ELAM's combined charges, not postal tariff claims.
-- The remainder covers outer packaging, the gateway fee on delivery and rounding/handling allowance.
-- Run AFTER migration 014. This file stages UNREVIEWED rows only; it does not open delivery or change the current mode.
-- An existing weight profile is left entirely alone. In Admin > Delivery rules, review and click Save and use weight bands.
begin;
select pg_advisory_xact_lock(6947321,2200);
do $elam_rate_suggestions$
begin
 if to_regclass('public.elam_delivery_weight_rates') is null then raise exception 'Apply migration 014 first'; end if;
 if exists(select 1 from public.elam_delivery_weight_rates where state_code='KL')
  or exists(select 1 from public.elam_delivery_regions where state_code='KL' and rate_mode<>'flat') then
  raise notice 'Existing delivery profile kept. Review suggested rates in the launch guide; no rates were changed.';
 else
  insert into public.elam_delivery_weight_rates(state_code,max_weight_grams,postage_paise,packing_paise,reviewed_at) values
${rateRows.join(',\n')};
  raise notice 'Suggested bands staged, but not activated. Review gross/volumetric weights, packing and PIN exceptions in Admin > Delivery rules.';
 end if;
end $elam_rate_suggestions$;
notify pgrst,'reload schema';
commit;
select max_weight_grams,postage_paise/100.0 as postal_including_tax_rupees,
 packing_paise/100.0 as packing_and_handling_rupees,(postage_paise+packing_paise)/100.0 as customer_charge_rupees,
 reviewed_at from public.elam_delivery_weight_rates where state_code='KL' order by max_weight_grams;
`;

const target = new URL('supabase/seeds/', root);
await mkdir(target, { recursive: true });
await writeFile(new URL('20261215_launch_catalogue.sql', target), catalogue);
await writeFile(new URL('20261215_delivery_rates.sql', target), delivery);
console.log('Generated catalogue and suggested delivery SQL at ' + fileURLToPath(target) + '. No database connection was made.');
