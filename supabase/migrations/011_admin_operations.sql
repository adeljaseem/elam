-- ELAM 2.5.0: retry-safe product drafts and product photograph uploads.
-- Apply after 010. No existing products, photos, orders or audit records are deleted.
begin;

create table public.elam_admin_write_operations (
 operation uuid primary key,
 actor uuid not null,
 action text not null check(action in ('product_create','product_photo')),
 request jsonb not null,
 result jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.elam_admin_write_operations enable row level security;
revoke all on public.elam_admin_write_operations from public,anon,authenticated;
grant select on public.elam_admin_write_operations to service_role;
create index elam_admin_pending_photos on public.elam_admin_write_operations(created_at)
 where action='product_photo' and result->>'complete'='false';

create function public.elam_create_product_draft(p_name text,p_kind text,p_base text,p_actor uuid,p_op uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.elam_admin_write_operations%rowtype; payload jsonb; result_id uuid; candidate text; n integer;
begin
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null or p_name is null or length(trim(p_name)) not between 2 and 140
  or p_kind is null or p_kind not in ('plant','fish','beef','other')
  or p_base is null or p_base !~ '^[a-z0-9][a-z0-9-]{0,119}$' then raise exception 'Invalid product'; end if;
 perform pg_advisory_xact_lock(hashtextextended('elam-admin-write:'||p_op::text,0));
 payload:=jsonb_build_object('name',trim(p_name),'kind',p_kind,'base',p_base);
 select * into old from public.elam_admin_write_operations where operation=p_op;
 if found then
  if old.actor<>p_actor or old.action<>'product_create' or old.request<>payload then raise exception 'Operation was already used for different details'; end if;
  result_id:=(old.result->>'id')::uuid;
  if not exists(select 1 from public.elam_products where id=result_id and deleted_at is null) then raise exception 'This draft was already removed'; end if;
  return result_id;
 end if;
 for n in 1..100 loop
  candidate:=case when n=1 then p_base else left(p_base,120-length(n::text)-1)||'-'||n::text end;
  begin
   insert into public.elam_products(name,kind,handle) values(trim(p_name),p_kind,candidate) returning id into result_id;
   exit;
  exception when unique_violation then
   if n=100 then raise exception 'Too many products have the same name'; end if;
  end;
 end loop;
 insert into public.elam_admin_write_operations(operation,actor,action,request,result)
 values(p_op,p_actor,'product_create',payload,jsonb_build_object('id',result_id));
 return result_id;
end $$;

-- Reserve one immutable upload identity before touching Storage. An uncertain
-- upload/response can then be retried without overwriting a different file.
create function public.elam_prepare_product_photo(p_product uuid,p_hash text,p_alt text,p_label boolean,p_actor uuid,p_op uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.elam_admin_write_operations%rowtype; payload jsonb; photo uuid; result_value jsonb; used integer;
begin
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 if p_op is null or p_product is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
  or p_alt is null or length(trim(p_alt)) not between 3 and 200 or p_label is null then raise exception 'Invalid photograph'; end if;
 perform pg_advisory_xact_lock(hashtextextended('elam-admin-write:'||p_op::text,0));
 payload:=jsonb_build_object('product',p_product,'hash',p_hash,'alt',trim(p_alt),'label',p_label);
 select * into old from public.elam_admin_write_operations where operation=p_op;
 if found then
  if old.actor<>p_actor or old.action<>'product_photo' or old.request<>payload then raise exception 'Operation was already used for different details'; end if;
  if old.result->>'complete'='true' and not exists(select 1 from public.elam_product_photos where id=(old.result->>'id')::uuid) then
   raise exception 'This photograph was already removed';
  end if;
  if not exists(select 1 from public.elam_products where id=p_product and deleted_at is null) then raise exception 'Product unavailable'; end if;
  return old.result;
 end if;
 perform id from public.elam_products where id=p_product and deleted_at is null for update;
 if not found then raise exception 'Product unavailable'; end if;
 select count(*) into used from public.elam_product_photos where product_id=p_product;
 used:=used+(select count(*) from public.elam_admin_write_operations
  where action='product_photo' and request->>'product'=p_product::text and result->>'complete'='false'
    and created_at>now()-interval '30 minutes');
 if used>=8 then raise exception 'Keep up to eight photos per product; finish or retry pending uploads'; end if;
 photo:=gen_random_uuid();
 result_value:=jsonb_build_object('id',photo,'path',p_product::text||'/'||photo::text||'.webp','complete',false);
 insert into public.elam_admin_write_operations(operation,actor,action,request,result)
 values(p_op,p_actor,'product_photo',payload,result_value);
 return result_value;
end $$;

create function public.elam_finish_product_photo(p_actor uuid,p_op uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare old public.elam_admin_write_operations%rowtype; product uuid; photo uuid; used integer;
begin
 if not exists(select 1 from public.elam_admins where user_id=p_actor) then raise exception 'Administrator required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('elam-admin-write:'||p_op::text,0));
 select * into old from public.elam_admin_write_operations where operation=p_op;
 if not found or old.actor<>p_actor or old.action<>'product_photo' then raise exception 'Upload operation unavailable'; end if;
 photo:=(old.result->>'id')::uuid; product:=(old.request->>'product')::uuid;
 if old.result->>'complete'='true' then
  if not exists(select 1 from public.elam_product_photos where id=photo) then raise exception 'This photograph was already removed'; end if;
  return photo;
 end if;
 perform id from public.elam_products where id=product and deleted_at is null for update;
 if not found then raise exception 'Product unavailable'; end if;
 if not exists(select 1 from storage.objects where bucket_id='elam-products' and name=old.result->>'path') then
  raise exception 'Photograph upload is not complete';
 end if;
 select count(*) into used from public.elam_product_photos where product_id=product;
 if used>=8 then raise exception 'Keep up to eight photos per product'; end if;
 insert into public.elam_product_photos(id,product_id,path,alt,sort_order,is_label_photo)
 values(photo,product,old.result->>'path',old.request->>'alt',used,(old.request->>'label')::boolean);
 update public.elam_admin_write_operations set result=result||jsonb_build_object('complete',true) where operation=p_op;
 return photo;
end $$;

revoke all on function public.elam_create_product_draft(text,text,text,uuid,uuid),
 public.elam_prepare_product_photo(uuid,text,text,boolean,uuid,uuid),public.elam_finish_product_photo(uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.elam_create_product_draft(text,text,text,uuid,uuid),
 public.elam_prepare_product_photo(uuid,text,text,boolean,uuid,uuid),public.elam_finish_product_photo(uuid,uuid)
 to service_role;

commit;
