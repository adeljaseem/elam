-- ELAM 2.5.2. Apply after 012.
-- A customer may review an uncertain checkout again only after its original
-- operation has either been recovered or durably fenced from later creation.
-- No customer details or raw signed checkout tokens are stored in this ledger.
begin;

do $$ begin
 if to_regclass('public.elam_razorpay_inbox') is null
  or to_regprocedure('public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text)') is null then
  raise exception 'Apply ELAM migrations 001-012 before migration 013';
 end if;
end $$;

create table public.elam_checkout_retired (
 client_operation uuid primary key,
 checkout_proof_hash text not null check(checkout_proof_hash ~ '^[0-9a-f]{64}$'),
 retired_at timestamptz not null default now()
);
alter table public.elam_checkout_retired enable row level security;
revoke all on public.elam_checkout_retired from public,anon,authenticated,service_role;
grant select on public.elam_checkout_retired to service_role;

create function public.elam_checkout_retire(p_op uuid,p_proof_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; previous_hash text;
begin
 perform pg_advisory_xact_lock(6947321,2200);
 if p_op is null or p_proof_hash is null or p_proof_hash !~* '^[0-9a-f]{64}$'
  then raise exception 'A valid checkout recovery proof is required'; end if;
 select * into o from public.elam_upi_orders where client_operation=p_op for update;
 if found then
  if o.checkout_proof_hash is distinct from lower(p_proof_hash)
   then raise exception 'Checkout recovery proof did not match'; end if;
  return jsonb_build_object('retired',false,'ticket',o.ticket);
 end if;
 select checkout_proof_hash into previous_hash from public.elam_checkout_retired
  where client_operation=p_op for update;
 if found then
  if previous_hash is distinct from lower(p_proof_hash)
   then raise exception 'Checkout recovery proof did not match'; end if;
 else
  insert into public.elam_checkout_retired(client_operation,checkout_proof_hash)
   values(p_op,lower(p_proof_hash));
 end if;
 return jsonb_build_object('retired',true);
end $$;

create or replace function public.elam_checkout_place(p_lines jsonb,p_details jsonb,p_pin text,p_expected_total integer,
 p_op uuid,p_proof_hash text,p_provider text,p_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.elam_upi_orders%rowtype; placed jsonb; retired_hash text;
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
 select checkout_proof_hash into retired_hash from public.elam_checkout_retired
  where client_operation=p_op for update;
 if found then
  if retired_hash is distinct from lower(p_proof_hash) then raise exception 'Checkout recovery proof did not match'; end if;
  raise exception 'This checkout was closed. Review your bag again.';
 end if;
 placed:=public.elam_upi_place(p_lines,p_details,p_pin,p_expected_total,p_op);
 update public.elam_upi_orders set payment_provider=p_provider,gateway_mode=p_mode,
  checkout_proof_hash=lower(p_proof_hash) where client_operation=p_op returning * into strict o;
 return jsonb_build_object('ticket',o.ticket,'reference','EL-'||lpad(o.order_no::text,greatest(6,length(o.order_no::text)),'0'));
end $$;

revoke all on function public.elam_checkout_retire(uuid,text),
 public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.elam_checkout_retire(uuid,text),
 public.elam_checkout_place(jsonb,jsonb,text,integer,uuid,text,text,text) to service_role;

notify pgrst,'reload schema';
commit;
