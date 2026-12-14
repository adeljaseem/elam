begin;

-- Photos are private until the app confirms both responsive renditions and staff publish them.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('elam-community','elam-community',false,5242880,array['image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- These restrictive policies also protect this bucket on a shared Supabase project with
-- broader permissive Storage policies. Only the server's service role transfers bytes.
create policy elam_community_object_private on storage.objects as restrictive for all to anon,authenticated
using (bucket_id <> 'elam-community') with check (bucket_id <> 'elam-community');

create table public.elam_gallery (
 id uuid primary key, content_hash text not null check(content_hash ~ '^[0-9a-f]{64}$'),
 caption text not null check(length(trim(caption)) between 1 and 320),
 alt text not null check(length(trim(alt)) between 1 and 240),
 width integer not null check(width between 1 and 1440), height integer not null check(height between 1 and 1440),
 created_by uuid not null, rights_recorded_at timestamptz not null default now(),
 published boolean not null default false, ready boolean not null default false,
 revision integer not null default 1, created_at timestamptz not null default now(),
 check(not published or ready)
);
create index elam_gallery_public on public.elam_gallery(created_at desc,id desc) where published and ready;

create table public.elam_review_invites (
 id uuid primary key, token_digest text not null unique check(token_digest ~ '^[0-9a-f]{64}$'),
 product text not null check(length(trim(product)) between 1 and 140), created_by uuid not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '14 days',
 used_at timestamptz, revoked_at timestamptz
);
create table public.elam_reviews (
 id uuid primary key default gen_random_uuid(),
 display_name text not null check(length(trim(display_name)) between 1 and 80),
 product text not null check(length(trim(product)) between 1 and 140),
 body text not null check(length(trim(body)) between 10 and 1200),
 stars smallint not null check(stars between 1 and 5),
 origin text not null check(origin in ('invitation','recorded')),
 invite_id uuid unique references public.elam_review_invites(id),
 consent_version text not null default 'review-publication-v1', consented_on date not null,
 consent_evidence text not null check(length(trim(consent_evidence)) between 1 and 400),
 recorded_by uuid, submitted_at timestamptz not null default now(), revision integer not null default 1,
 state text not null default 'pending' check(state in ('pending','published','hidden')),
 moderated_by uuid, moderated_at timestamptz,
 check((origin='invitation' and invite_id is not null and recorded_by is null) or
       (origin='recorded' and invite_id is null and recorded_by is not null))
);
create index elam_reviews_public on public.elam_reviews(submitted_at desc,id desc) where state='published';

alter table public.elam_gallery enable row level security;
alter table public.elam_reviews enable row level security;
alter table public.elam_review_invites enable row level security;
revoke all on public.elam_gallery, public.elam_reviews, public.elam_review_invites from public,anon,authenticated;
grant select on public.elam_gallery, public.elam_reviews to authenticated;
grant select(id,product,created_at,expires_at,used_at,revoked_at) on public.elam_review_invites to authenticated;
create policy gallery_staff on public.elam_gallery for select to authenticated using ((select public.elam_session_ready()));
create policy review_staff on public.elam_reviews for select to authenticated using ((select public.elam_session_ready()));
create policy review_invite_staff on public.elam_review_invites for select to authenticated using ((select public.elam_session_ready()));

create function public.elam_public_gallery(p_page integer default 1)
returns table(id uuid,caption text,alt text,width integer,height integer)
language sql stable security definer set search_path='' as $$
 select g.id,g.caption,g.alt,g.width,g.height from public.elam_gallery g
 where g.published and g.ready order by g.created_at desc,g.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;
create function public.elam_public_reviews(p_page integer default 1)
returns table(id uuid,display_name text,product text,body text,stars smallint)
language sql stable security definer set search_path='' as $$
 select r.id,r.display_name,r.product,r.body,r.stars from public.elam_reviews r
 where r.state='published' order by r.submitted_at desc,r.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;
-- Exposes the current public object revision only. Storage still rejects direct reads.
create function public.elam_public_photo(p_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select g.content_hash from public.elam_gallery g where g.id=p_id and g.ready and g.published
$$;

create function public.elam_gallery_prepare(p_id uuid,p_hash text,p_caption text,p_alt text,p_w integer,p_h integer,p_consent boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); r public.elam_gallery%rowtype;
begin
 if p_consent is not true then raise exception 'Photo publication permission required'; end if;
 insert into public.elam_gallery(id,content_hash,caption,alt,width,height,created_by) values(p_id,p_hash,p_caption,p_alt,p_w,p_h,actor)
 on conflict(id) do nothing;
 select * into strict r from public.elam_gallery where id=p_id;
 if r.created_by<>actor or r.content_hash<>p_hash then raise exception 'Photo reference already in use'; end if;
 return r.ready;
end $$;
create function public.elam_gallery_complete(p_id uuid,p_hash text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); base text:=p_id::text||'/'||p_hash||'/';
begin
 if (select count(*) from storage.objects o where o.bucket_id='elam-community' and o.name in
     (base||'large.webp',base||'small.webp'))<>2 then raise exception 'Photo transfer incomplete'; end if;
 update public.elam_gallery set ready=true where id=p_id and content_hash=p_hash and created_by=actor;
 if not found then raise exception 'Unknown photo'; end if;
end $$;
create function public.elam_gallery_edit(p_op uuid,p_id uuid,p_revision integer,p_caption text,p_alt text,p_publish boolean) returns void
language plpgsql security definer set search_path='' as $$
declare started text;
begin
 started:=public.elam_begin(p_op,'gallery/'||p_id,'gallery-edit',jsonb_build_object('revision',p_revision,'publish',p_publish,'caption',p_caption,'alt',p_alt));
 if started='done' then return; end if;
 if started<>'started' then raise exception 'Change in progress'; end if;
 update public.elam_gallery set caption=p_caption,alt=p_alt,published=p_publish,revision=revision+1
 where id=p_id and revision=p_revision and (not p_publish or ready);
 if not found then raise exception 'Photo changed or transfer incomplete'; end if;
 perform public.elam_finish(p_op,'done');
end $$;

create function public.elam_review_invite(p_id uuid,p_digest text,p_product text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin();
begin
 insert into public.elam_review_invites(id,token_digest,product,created_by) values(p_id,p_digest,p_product,actor);
end $$;
create function public.elam_review_revoke(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.elam_require_admin();
 update public.elam_review_invites set revoked_at=coalesce(revoked_at,now()) where id=p_id and used_at is null;
 if not found then raise exception 'Invitation is unavailable'; end if;
end $$;
-- A token authorises one pending submission. The claim and insert commit or roll back together.
create function public.elam_submit_review(p_token text,p_name text,p_body text,p_stars integer,p_consent boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare invitation public.elam_review_invites%rowtype;
begin
 if p_token is null or length(p_token)<>43 or p_token !~ '^[A-Za-z0-9_-]{43}$' or p_consent is not true then return false; end if;
 update public.elam_review_invites set used_at=now() where token_digest=encode(sha256(convert_to(p_token,'UTF8')),'hex')
 and used_at is null and revoked_at is null and expires_at>now() returning * into invitation;
 if not found then return false; end if;
 insert into public.elam_reviews(display_name,product,body,stars,origin,invite_id,consented_on,consent_evidence)
 values(trim(p_name),invitation.product,trim(p_body),p_stars,'invitation',invitation.id,timezone('Asia/Kolkata',now())::date,
 'Customer accepted the publication notice on the private invitation form.');
 return true;
end $$;
create function public.elam_record_review(p_op uuid,p_name text,p_product text,p_body text,p_stars integer,p_consent_date date,p_evidence text,p_consent boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); started text;
begin
 if p_consent is not true or p_consent_date is null or p_consent_date>timezone('Asia/Kolkata',now())::date or p_consent_date<date '2000-01-01' then raise exception 'Valid consent required'; end if;
 started:=public.elam_begin(p_op,'review/'||p_op,'review-record',jsonb_build_object('hash',md5(concat_ws('|',p_name,p_product,p_body,p_stars,p_consent_date,p_evidence))));
 if started='done' then return; end if;
 if started<>'started' then raise exception 'Change in progress'; end if;
 insert into public.elam_reviews(id,display_name,product,body,stars,origin,consented_on,consent_evidence,recorded_by)
 values(p_op,trim(p_name),trim(p_product),trim(p_body),p_stars,'recorded',p_consent_date,trim(p_evidence),actor);
 perform public.elam_finish(p_op,'done');
end $$;
create function public.elam_moderate_review(p_op uuid,p_id uuid,p_revision integer,p_state text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); started text;
begin
 if p_state not in ('published','hidden','pending') then raise exception 'Choose a review state'; end if;
 started:=public.elam_begin(p_op,'review/'||p_id,'review-moderate',jsonb_build_object('revision',p_revision,'state',p_state));
 if started='done' then return; end if;
 if started<>'started' then raise exception 'Change in progress'; end if;
 update public.elam_reviews set state=p_state,moderated_by=actor,moderated_at=now(),revision=revision+1 where id=p_id and revision=p_revision;
 if not found then raise exception 'Review changed'; end if;
 perform public.elam_finish(p_op,'done');
end $$;

revoke all on function public.elam_public_gallery(integer),public.elam_public_reviews(integer),public.elam_public_photo(uuid),public.elam_submit_review(text,text,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.elam_public_gallery(integer),public.elam_public_reviews(integer),public.elam_public_photo(uuid),public.elam_submit_review(text,text,text,integer,boolean) to anon,authenticated;
revoke all on function public.elam_gallery_prepare(uuid,text,text,text,integer,integer,boolean),public.elam_gallery_complete(uuid,text),public.elam_gallery_edit(uuid,uuid,integer,text,text,boolean),public.elam_review_invite(uuid,text,text),public.elam_review_revoke(uuid),public.elam_record_review(uuid,text,text,text,integer,date,text,boolean),public.elam_moderate_review(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.elam_gallery_prepare(uuid,text,text,text,integer,integer,boolean),public.elam_gallery_complete(uuid,text),public.elam_gallery_edit(uuid,uuid,integer,text,text,boolean),public.elam_review_invite(uuid,text,text),public.elam_review_revoke(uuid),public.elam_record_review(uuid,text,text,text,integer,date,text,boolean),public.elam_moderate_review(uuid,uuid,integer,text) to authenticated;
commit;
