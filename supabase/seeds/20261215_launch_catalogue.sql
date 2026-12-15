-- ELAM 2.6.6 starting catalogue. Generated from docs/catalogue/launch-catalogue-data.json.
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
 if exists(select 1 from public.elam_catalog_import_runs where import_key='elam-launch-catalogue-20261215-v1') then
  raise notice 'Launch catalogue already imported. Existing prices, capacities and publication settings were not changed.';
  return;
 end if;
 for item in select value from jsonb_array_elements($elam_catalogue_json$
[
  {
    "handle": "mixed-pickle",
    "name": "Mixed Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Mango, carrot and lemon pickle from our family kitchen. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Mango, carrot, lemon, salt, vinegar, red chilli, mustard, fenugreek, gingelly oil (sesame oil), curry leaves.",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 8900
      },
      {
        "net_grams": 500,
        "price_paise": 17900
      },
      {
        "net_grams": 1000,
        "price_paise": 32900
      }
    ]
  },
  {
    "handle": "lemon-pickle",
    "name": "Lemon Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Lemon pickle with jaggery and our family’s spice mix. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Lemon, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil), Jaggery (sharkara).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 10900
      },
      {
        "net_grams": 500,
        "price_paise": 21900
      },
      {
        "net_grams": 1000,
        "price_paise": 39900
      }
    ]
  },
  {
    "handle": "mango-pickle",
    "name": "Mango Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Mango pickle with chilli, ginger, garlic and gingelly oil. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Mango, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 10900
      },
      {
        "net_grams": 500,
        "price_paise": 21900
      },
      {
        "net_grams": 1000,
        "price_paise": 39900
      }
    ]
  },
  {
    "handle": "garlic-pickle",
    "name": "Garlic Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Garlic pickle with chilli, spices and gingelly oil. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Garlic, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Vinegar, Green chilli, Gingelly oil (sesame oil).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 12900
      },
      {
        "net_grams": 500,
        "price_paise": 27900
      },
      {
        "net_grams": 1000,
        "price_paise": 51900
      }
    ]
  },
  {
    "handle": "lemon-dates-pickle",
    "name": "Lemon & Dates Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Lemon and dates brought together with jaggery and spices. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Lemon, dates, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil), Jaggery (sharkara).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 11900
      },
      {
        "net_grams": 500,
        "price_paise": 24900
      },
      {
        "net_grams": 1000,
        "price_paise": 44900
      }
    ]
  },
  {
    "handle": "pineapple-pickle",
    "name": "Pineapple Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Pineapple pickle with jaggery, chilli and our family’s spice mix. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Pineapple, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil), Jaggery (sharkara).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 11900
      },
      {
        "net_grams": 500,
        "price_paise": 24900
      },
      {
        "net_grams": 1000,
        "price_paise": 44900
      }
    ]
  },
  {
    "handle": "bitter-gourd-pickle",
    "name": "Bitter Gourd Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Pavakka pickle with chilli, spices and gingelly oil. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Bitter gourd (pavakka), Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 11900
      },
      {
        "net_grams": 500,
        "price_paise": 24900
      },
      {
        "net_grams": 1000,
        "price_paise": 44900
      }
    ]
  },
  {
    "handle": "kanthari-nellikka-brine",
    "name": "Kanthari & Nellikka in Brine",
    "category": "In Brine",
    "kind": "plant",
    "description": "Gooseberry and kanthari chillies together in brine. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "",
    "allergens": "",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 10900
      },
      {
        "net_grams": 500,
        "price_paise": 21900
      },
      {
        "net_grams": 1000,
        "price_paise": 39900
      }
    ]
  },
  {
    "handle": "mango-brine",
    "name": "Mango in Brine",
    "category": "In Brine",
    "kind": "plant",
    "description": "Mango uppilittath from our family kitchen. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "",
    "allergens": "",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 10900
      },
      {
        "net_grams": 500,
        "price_paise": 21900
      },
      {
        "net_grams": 1000,
        "price_paise": 39900
      }
    ]
  },
  {
    "handle": "beef-pickle",
    "name": "Beef Pickle",
    "category": "Pickles",
    "kind": "beef",
    "description": "Beef pickle with red and Kashmiri chilli, ginger, garlic and gingelly oil. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Cooked beef, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 27900
      },
      {
        "net_grams": 500,
        "price_paise": 64900
      },
      {
        "net_grams": 1000,
        "price_paise": 124900
      }
    ]
  },
  {
    "handle": "fish-pickle",
    "name": "Choora Fish Pickle",
    "category": "Pickles",
    "kind": "fish",
    "description": "Choora fish pickle with red and Kashmiri chilli, ginger, garlic and gingelly oil. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Choora fish (ചൂര), Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil).",
    "allergens": "Contains fish, mustard and sesame.",
    "species": "Choora (ചൂര)",
    "pricing_tentative": false,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 23900
      },
      {
        "net_grams": 500,
        "price_paise": 54900
      },
      {
        "net_grams": 1000,
        "price_paise": 104900
      }
    ]
  },
  {
    "handle": "dates-pickle",
    "name": "Dates Pickle",
    "category": "Pickles",
    "kind": "plant",
    "description": "Dates pickle with jaggery and our family’s spice mix. Prepared after ordering. Available in 200 g, 500 g and 1 kg.",
    "ingredients": "Dates, Red chilli powder, Kashmiri chilli powder, Fenugreek powder, Mustard powder, Turmeric, Ginger, Garlic, Vinegar, Green chilli, Gingelly oil (sesame oil), Jaggery (sharkara).",
    "allergens": "Contains mustard and sesame.",
    "species": "",
    "pricing_tentative": true,
    "packs": [
      {
        "net_grams": 200,
        "price_paise": 13900
      },
      {
        "net_grams": 500,
        "price_paise": 30900
      },
      {
        "net_grams": 1000,
        "price_paise": 56900
      }
    ]
  }
]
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
 insert into public.elam_catalog_import_runs(import_key,details) values('elam-launch-catalogue-20261215-v1',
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
where p.handle in ('mixed-pickle','lemon-pickle','mango-pickle','garlic-pickle','lemon-dates-pickle','pineapple-pickle','bitter-gourd-pickle','kanthari-nellikka-brine','mango-brine','beef-pickle','fish-pickle','dates-pickle')
 and p.deleted_at is null and v.deleted_at is null and v.net_grams in (200,500,1000)
order by p.name,v.net_grams;
