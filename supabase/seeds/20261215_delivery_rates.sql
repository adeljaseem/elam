-- ELAM 2.6.6 suggested Kerala Speed Post Parcel RETAIL delivery + packing bands.
-- Official within-state tariff effective 01 August 2026, checked 15 December 2026.
-- Source: https://www.indiapost.gov.in/mail%26Parcel/mailproducts/domesticservices/speedpostparceldomestic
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
 ('KL',500,8968,1932,null),
 ('KL',1000,11918,2982,null),
 ('KL',1500,15340,3560,null),
 ('KL',2000,21004,3896,null),
 ('KL',3000,28674,5226,null),
 ('KL',4000,35164,6736,null),
 ('KL',5000,42598,7302,null);
  raise notice 'Suggested bands staged, but not activated. Review gross/volumetric weights, packing and PIN exceptions in Admin > Delivery rules.';
 end if;
end $elam_rate_suggestions$;
notify pgrst,'reload schema';
commit;
select max_weight_grams,postage_paise/100.0 as postal_including_tax_rupees,
 packing_paise/100.0 as packing_and_handling_rupees,(postage_paise+packing_paise)/100.0 as customer_charge_rupees,
 reviewed_at from public.elam_delivery_weight_rates where state_code='KL' order by max_weight_grams;
