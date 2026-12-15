-- ELAM 2.6.6: apply the revised product prices once, after the original launch import.
-- Run this COMPLETE file in Supabase SQL Editor as the database owner.
-- Prerequisites: migrations 001-014 and 20261215_launch_catalogue.sql.
-- This changes only current pack prices and writes a private audit receipt.
-- It does not publish products, activate packs, add stock, change postage,
-- recalculate existing orders, or implement a separate platform-fee charge.
-- Dates prices remain provisional. Existing/configured Dates packs are preserved.

begin;
set local lock_timeout = '10s';
select pg_advisory_xact_lock(6947321,2200);

do $elam_revised_prices$
declare
 revision_key constant text := 'elam-revised-prices-20261216-v1';
 original_key constant text := 'elam-launch-catalogue-20261215-v1';
 original_details jsonb;
 item record;
 product_row record;
 pack_row record;
 pack_after jsonb;
 pack_count integer;
 checked_count integer := 0;
 changed_count integer := 0;
 dates_changed integer := 0;
 reason text;
 changes jsonb := '[]'::jsonb;
 skipped jsonb := '[]'::jsonb;
begin
 if to_regclass('public.elam_delivery_weight_rates') is null
  or to_regclass('public.elam_packs') is null
  or not exists(select 1 from pg_constraint
   where conrelid=to_regclass('public.elam_packs')
    and conname='elam_packs_active_shipping_weight') then
  raise exception 'Apply 014_catalog_delivery.sql before the revised prices. No revised prices were committed.';
 end if;
 if to_regclass('public.elam_catalog_import_runs') is null then
  raise exception 'Run 20261215_launch_catalogue.sql before the revised prices. Its original import receipt is missing.';
 end if;
 select details into original_details from public.elam_catalog_import_runs
  where import_key=original_key;
 if not found or jsonb_typeof(original_details->'packs') is distinct from 'array' then
  raise exception 'The original launch-catalogue receipt is missing or invalid. Run 20261215_launch_catalogue.sql first; do not create a receipt manually.';
 end if;
 if exists(select 1 from public.elam_catalog_import_runs where import_key=revision_key) then
  raise notice 'Revised prices were already applied. Nothing changed; later administrator edits have been preserved.';
  return;
 end if;

 -- Also exclude direct SQL catalogue edits while the rows are checked and updated.
 lock table public.elam_products,public.elam_packs in share row exclusive mode;

 for item in
  select plan.handle,plan.kind,weights.grams,
   plan.previous_rupees[weights.position]*100 as previous_paise,
   plan.revised_rupees[weights.position]*100 as revised_paise,
   plan.handle='dates-pickle' as tentative
  from (values
   ('mixed-pickle','plant',array[89,179,329],array[89,189,349]),
   ('lemon-pickle','plant',array[109,219,399],array[109,219,419]),
   ('mango-pickle','plant',array[109,219,399],array[109,219,419]),
   ('garlic-pickle','plant',array[129,279,519],array[129,289,549]),
   ('lemon-dates-pickle','plant',array[119,249,449],array[119,259,479]),
   ('pineapple-pickle','plant',array[119,249,449],array[119,259,479]),
   ('bitter-gourd-pickle','plant',array[119,249,449],array[119,259,479]),
   ('kanthari-nellikka-brine','plant',array[109,219,399],array[109,219,419]),
   ('mango-brine','plant',array[109,219,399],array[109,219,419]),
   ('beef-pickle','beef',array[279,649,1249],array[319,749,1449]),
   ('fish-pickle','fish',array[239,549,1049],array[259,599,1179]),
   ('dates-pickle','plant',array[139,309,569],array[149,319,619])
  ) as plan(handle,kind,previous_rupees,revised_rupees)
  cross join (values (1,200),(2,500),(3,1000)) as weights(position,grams)
  order by plan.handle,weights.grams
 loop
  select * into product_row from public.elam_products where handle=item.handle for update;
  if not found then
   raise exception 'Missing product %. Revised prices were not committed. Run the original catalogue import first.',item.handle;
  end if;
  if product_row.deleted_at is not null or product_row.kind<>item.kind then
   raise exception 'Archived product or different product type for %. No revised prices were committed.',item.handle;
  end if;
  select count(*) into pack_count from public.elam_packs
   where product_id=product_row.id and net_grams=item.grams and deleted_at is null;
  if pack_count<>1 then
   raise exception 'Expected one non-archived % g pack for %, found %. No revised prices were committed.',item.grams,item.handle,pack_count;
  end if;
  select * into pack_row from public.elam_packs
   where product_id=product_row.id and net_grams=item.grams and deleted_at is null for update;
  if pack_row.size_conflict then
   raise exception 'Conflicting % g pack for %. No revised prices were committed.',item.grams,item.handle;
  end if;

  reason := null;
  if item.tentative then
   if not exists(select 1 from jsonb_array_elements(original_details->'packs') as entry
    where entry->>'id'=pack_row.id::text and entry->>'created'='true'
     and entry->>'product_id'=product_row.id::text and entry->>'net_grams'=item.grams::text) then
    reason := 'Existing Dates pack: its price is preserved';
   elsif product_row.published then
    reason := 'Dates product is published: its prices are preserved';
   elsif pack_row.active or pack_row.shipping_grams is not null
    or pack_row.stock_on_hand<>0 or pack_row.reserved<>0 then
    reason := 'Dates pack has been configured: its price is preserved';
   elsif exists(select 1 from public.elam_upi_lines where pack_id=pack_row.id)
    or exists(select 1 from public.elam_stock_moves where pack_id=pack_row.id) then
    reason := 'Dates pack has order or capacity history: its price is preserved';
   elsif pack_row.price_paise not in (item.previous_paise,item.revised_paise) then
    reason := 'Dates price was edited: the administrator price is preserved';
   end if;
   if reason is not null then
    skipped := skipped || jsonb_build_array(jsonb_build_object(
     'id',pack_row.id,'handle',item.handle,'net_grams',item.grams,
     'price_paise',pack_row.price_paise,'proposed_paise',item.revised_paise,'reason',reason));
    raise notice '% g: %.',item.grams,reason;
    continue;
   end if;
  elsif pack_row.price_paise not in (item.previous_paise,item.revised_paise) then
   raise exception 'Custom price for % % g: current % paise; expected original % or revised %. No revised prices were committed. Review this pack instead of overwriting its price.',
    item.handle,item.grams,pack_row.price_paise,item.previous_paise,item.revised_paise;
  end if;

  if not item.tentative then checked_count := checked_count+1; end if;
  if pack_row.price_paise<>item.revised_paise then
   update public.elam_packs set price_paise=item.revised_paise where id=pack_row.id
    returning to_jsonb(elam_packs) into pack_after;
   if (pack_after->>'price_paise')::integer is distinct from item.revised_paise then
    raise exception 'Price verification failed for % % g. No revised prices were committed.',item.handle,item.grams;
   end if;
   -- A custom trigger must not silently alter a name, weight or any other field.
   if pack_after-'price_paise' is distinct from to_jsonb(pack_row)-'price_paise' then
    raise exception 'Updating % % g also changed another pack field. No revised prices were committed. Review its pack metadata or custom triggers.',item.handle,item.grams;
   end if;
   changed_count := changed_count+1;
   if item.tentative then dates_changed := dates_changed+1; end if;
  end if;
  changes := changes || jsonb_build_array(jsonb_build_object(
   'id',pack_row.id,'handle',item.handle,'net_grams',item.grams,
   'before_price_paise',pack_row.price_paise,'after_price_paise',item.revised_paise,
   'provisional',item.tentative));
 end loop;
 if checked_count<>33 then
  raise exception 'Expected 33 non-Dates sizes, checked %. No revised prices were committed.',checked_count;
 end if;
 insert into public.elam_catalog_import_runs(import_key,details)
 values(revision_key,jsonb_build_object(
  'original_import_key',original_key,'checked_non_dates_sizes',checked_count,
  'changed_sizes',changed_count,'changed_provisional_dates_sizes',dates_changed,
  'prices',changes,'preserved_dates',skipped,
  'note','Current pack prices only. Existing orders and all other catalogue fields are unchanged. Dates prices are provisional. This receipt prevents later reruns from overwriting administrator edits.'));
 raise notice 'Revised prices applied: % prices changed, including % provisional draft Dates prices. Products, capacity, shipping weights, delivery charges and existing orders were not changed.',changed_count,dates_changed;
end $elam_revised_prices$;
commit;

-- Read-only result: 36 proposed sizes. Readiness is separate from their prices.
-- Re-running this complete file never re-applies prices after the receipt exists.
with proposed(handle,revised_rupees) as (values
 ('mixed-pickle',array[89,189,349]),
 ('lemon-pickle',array[109,219,419]),
 ('mango-pickle',array[109,219,419]),
 ('garlic-pickle',array[129,289,549]),
 ('lemon-dates-pickle',array[119,259,479]),
 ('pineapple-pickle',array[119,259,479]),
 ('bitter-gourd-pickle',array[119,259,479]),
 ('kanthari-nellikka-brine',array[109,219,419]),
 ('mango-brine',array[109,219,419]),
 ('beef-pickle',array[319,749,1449]),
 ('fish-pickle',array[259,599,1179]),
 ('dates-pickle',array[149,319,619])
), saved as (
 select details from public.elam_catalog_import_runs
 where import_key='elam-revised-prices-20261216-v1'
)
select proposed.handle,weights.grams as net_grams,
 proposed.revised_rupees[weights.position] as proposed_price_rupees,
 (pack.price_paise/100.0)::numeric(12,2) as current_price_rupees,
 case
  when pack.id is null or product.deleted_at is not null then 'Missing or archived; review'
  when preserved.reason is not null then preserved.reason
  when pack.price_paise<>proposed.revised_rupees[weights.position]*100
   then 'Changed after revision; administrator price preserved'
  when proposed.handle='dates-pickle' then 'Provisional Dates price; confirm supplier payout before sale'
  else 'Revised price saved'
 end as price_status,
 product.published,pack.active,pack.shipping_grams,
 pack.stock_on_hand-pack.reserved as unreserved_capacity,
 coalesce(nullif(concat_ws('; ',
  case when product.deleted_at is not null or pack.id is null then 'Missing or archived' end,
  case when not product.published then 'Product unpublished' end,
  case when not pack.active then 'Pack inactive' end,
  case when pack.shipping_grams is null then 'Packed shipping weight needed' end,
  case when pack.stock_on_hand-pack.reserved<=0 then 'Cooking capacity needed' end,
  case when proposed.handle='dates-pickle' then 'Dates pricing still provisional' end
 ),''),'Catalogue flags ready; delivery and checkout settings still apply') as readiness
from proposed
cross join (values (1,200),(2,500),(3,1000)) as weights(position,grams)
left join public.elam_products product on product.handle=proposed.handle
left join public.elam_packs pack on pack.product_id=product.id
 and pack.net_grams=weights.grams and pack.deleted_at is null
left join lateral (
 select entry->>'reason' as reason
 from saved,jsonb_array_elements(saved.details->'preserved_dates') entry
 where entry->>'id'=pack.id::text limit 1
) preserved on true
order by proposed.handle,weights.grams;
