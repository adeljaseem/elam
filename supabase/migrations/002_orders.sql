begin;

-- The payment/order/inventory record lives in Shopify. These tables hold kitchen updates and dispatch receipts.
create table public.elam_order_work (
  order_id text primary key check (order_id ~ '^gid://shopify/Order/[1-9][0-9]{0,25}$'),
  reference text not null check (length(reference) between 1 and 140),
  placed_at timestamptz not null,
  stage text not null default 'received' check(stage in ('received','confirmed','preparing','cooking','packing','on_hold','shipped','delivered')),
  revision integer not null default 0,
  ticket uuid not null unique default gen_random_uuid(),
  pending_id uuid, pending_article text, pending_plan text, lease_until timestamptz
);
create table public.elam_order_history (
  operation uuid primary key,
  order_id text not null references public.elam_order_work(order_id) on delete cascade,
  revision integer not null, stage text not null, note text not null default '',
  article text, fulfillment_id text, actor uuid not null, recorded_at timestamptz not null default now(),
  unique(order_id,revision)
);
alter table public.elam_order_work enable row level security;
alter table public.elam_order_history enable row level security;
revoke all on public.elam_order_work, public.elam_order_history from public,anon,authenticated;
grant select on public.elam_order_work, public.elam_order_history to authenticated;
create policy staff_order_work on public.elam_order_work for select to authenticated using ((select public.elam_session_ready()));
create policy staff_order_history on public.elam_order_history for select to authenticated using ((select public.elam_session_ready()));

create function public.elam_open_order(target text, display_ref text, ordered_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.elam_require_admin();
 insert into public.elam_order_work(order_id, reference, placed_at) values(target,display_ref,ordered_at)
 on conflict (order_id) do nothing;
end $$;

create function public.elam_order_step(op uuid,target text,expected integer,new_stage text,message text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin(); w public.elam_order_work%rowtype; prior public.elam_order_history%rowtype;
begin
 if op is null or new_stage is null or new_stage not in ('confirmed','preparing','cooking','packing','on_hold','delivered')
   or message is null or length(message)>360 then raise exception 'Invalid kitchen update'; end if;
 select * into strict w from public.elam_order_work where order_id=target for update;
 select * into prior from public.elam_order_history where operation=op;
 if found then
   if prior.order_id=target and prior.stage=new_stage and prior.note=message and prior.actor=u then return; end if;
   raise exception 'Update reference already used';
 end if;
 if w.revision is distinct from expected or w.pending_id is not null then raise exception 'Refresh the order before changing it'; end if;
 if w.stage=new_stage and message='' then raise exception 'Choose a different stage or add a customer update'; end if;
 update public.elam_order_work set stage=new_stage,revision=revision+1 where order_id=target;
 insert into public.elam_order_history(operation,order_id,revision,stage,note,actor) values(op,target,expected+1,new_stage,message,u);
end $$;

-- The lease serialises writes to the postal provider. An interrupted request can resume only the exact same receipt.
create function public.elam_start_post(op uuid,target text,expected integer,article_no text,plan text)
returns text language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin(); w public.elam_order_work%rowtype; prior public.elam_order_history%rowtype;
begin
 if op is null or article_no is null or article_no !~ '^[A-Z0-9]{6,35}$' or plan is null or plan !~ '^v1\.[a-f0-9]{64}\.[a-f0-9]{64}$' then raise exception 'Invalid postal receipt'; end if;
 select * into strict w from public.elam_order_work where order_id=target for update;
 select * into prior from public.elam_order_history where operation=op;
 if found then
   if prior.order_id=target and prior.stage='shipped' and prior.article=article_no then return 'done'; end if;
   raise exception 'Dispatch reference already used';
 end if;
 if w.revision is distinct from expected then raise exception 'Refresh the order'; end if;
 if w.pending_id is not null then
   if w.pending_id<>op or w.pending_article<>article_no or w.pending_plan<>plan then raise exception 'Reconcile the pending receipt first'; end if;
   if w.lease_until>clock_timestamp() then raise exception 'This dispatch is being recorded'; end if;
 end if;
 update public.elam_order_work set pending_id=op,pending_article=article_no,pending_plan=plan,lease_until=clock_timestamp()+interval '3 minutes' where order_id=target;
 return 'started';
end $$;

create function public.elam_finish_post(op uuid,target text,remote_id text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.elam_require_admin(); w public.elam_order_work%rowtype;
begin
 select * into strict w from public.elam_order_work where order_id=target for update;
 if exists(select from public.elam_order_history h where h.operation=op and h.order_id=target and h.fulfillment_id=remote_id) then return; end if;
 if w.pending_id is null or w.pending_id is distinct from op then raise exception 'Postal receipt changed'; end if;
 if remote_id is not null then
   if remote_id !~ '^gid://shopify/Fulfillment/[1-9][0-9]*$' then raise exception 'Invalid fulfillment reference'; end if;
   insert into public.elam_order_history(operation,order_id,revision,stage,article,fulfillment_id,actor)
     values(op,target,w.revision+1,'shipped',w.pending_article,remote_id,u);
   update public.elam_order_work set stage='shipped',revision=revision+1 where order_id=target;
 end if;
 update public.elam_order_work set pending_id=null,pending_article=null,pending_plan=null,lease_until=null where order_id=target;
end $$;

-- Only the web server can resolve a private, randomly generated tracking URL. The browser receives the public projection.
create function public.elam_lookup_ticket(customer_ticket uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('order_id',w.order_id,'reference',w.reference,'placed_at',w.placed_at,'stage',w.stage,
 'updates',coalesce((select jsonb_agg(jsonb_build_object('stage',h.stage,'note',h.note,'recorded_at',h.recorded_at,'article',h.article) order by h.revision desc) from public.elam_order_history h where h.order_id=w.order_id),'[]'::jsonb))
 from public.elam_order_work w where w.ticket=customer_ticket
$$;

revoke all on function public.elam_open_order(text,text,timestamptz),public.elam_order_step(uuid,text,integer,text,text),
 public.elam_start_post(uuid,text,integer,text,text),public.elam_finish_post(uuid,text,text),public.elam_lookup_ticket(uuid) from public,anon,authenticated;
grant execute on function public.elam_open_order(text,text,timestamptz),public.elam_order_step(uuid,text,integer,text,text),
 public.elam_start_post(uuid,text,integer,text,text),public.elam_finish_post(uuid,text,text) to authenticated;
grant execute on function public.elam_lookup_ticket(uuid) to service_role;
commit;
