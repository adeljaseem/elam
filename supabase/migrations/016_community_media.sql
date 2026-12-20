-- Existing installations: apply after 015, before deploying the media UI.
-- Keep existing photographs, reviews and consent/audit records unchanged.
begin;

alter table public.elam_gallery
 add column media_kind text not null default 'photo' check (media_kind in ('photo','video')),
 add column review_id uuid references public.elam_reviews(id);
create index elam_gallery_review_media on public.elam_gallery(review_id,created_at,id) where deleted_at is null;

-- Videos are uploaded directly to private Storage, not through Netlify's
-- request body. Video-only bucket keeps the existing photo limits unchanged.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('elam-community-video','elam-community-video',false,31457280,array['video/mp4'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy elam_community_video_private on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id <> 'elam-community-video') with check (bucket_id <> 'elam-community-video');

drop policy gallery_staff on public.elam_gallery;
create policy gallery_staff on public.elam_gallery for select to authenticated
 using (deleted_at is null and (select public.elam_session_ready()) and
 (review_id is null or exists(select 1 from public.elam_reviews r where r.id=review_id and r.deleted_at is null)));

-- The old RPC remains compatible for older deployments; it cannot expose
-- review attachments or videos as ordinary gallery photos.
create or replace function public.elam_public_gallery(p_page integer default 1)
returns table(id uuid,caption text,alt text,width integer,height integer)
language sql stable security definer set search_path='' as $$
 select g.id,g.caption,g.alt,g.width,g.height from public.elam_gallery g
 where g.deleted_at is null and g.published and g.ready and g.review_id is null and g.media_kind='photo'
 order by g.created_at desc,g.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;

create function public.elam_public_gallery_media(p_page integer default 1)
returns table(id uuid,caption text,alt text,width integer,height integer,media_kind text)
language sql stable security definer set search_path='' as $$
 select g.id,g.caption,g.alt,g.width,g.height,g.media_kind from public.elam_gallery g
 where g.deleted_at is null and g.published and g.ready and g.review_id is null
 order by g.created_at desc,g.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;

create function public.elam_public_reviews_media(p_page integer default 1)
returns table(id uuid,display_name text,product text,body text,stars smallint,media jsonb)
language sql stable security definer set search_path='' as $$
 select r.id,r.display_name,r.product,r.body,r.stars,
 coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'caption',g.caption,'alt',g.alt,
 'width',g.width,'height',g.height,'media_kind',g.media_kind) order by g.created_at,g.id)
 from public.elam_gallery g where g.review_id=r.id and g.deleted_at is null and g.ready and g.published),'[]'::jsonb)
 from public.elam_reviews r where r.deleted_at is null and r.state='published'
 order by r.submitted_at desc,r.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;

-- Both endpoints re-check the parent review's current visibility, even if a
-- caller knows an attachment ID. Only exact, validated object hashes escape.
create or replace function public.elam_public_photo(p_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select g.content_hash from public.elam_gallery g
 where g.id=p_id and g.deleted_at is null and g.ready and g.published and g.media_kind='photo'
 and (g.review_id is null or exists(select 1 from public.elam_reviews r
 where r.id=g.review_id and r.deleted_at is null and r.state='published'))
$$;
create function public.elam_public_video(p_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select g.content_hash from public.elam_gallery g
 where g.id=p_id and g.deleted_at is null and g.ready and g.published and g.media_kind='video'
 and (g.review_id is null or exists(select 1 from public.elam_reviews r
 where r.id=g.review_id and r.deleted_at is null and r.state='published'))
$$;

create function public.elam_community_media_prepare(p_id uuid,p_hash text,p_caption text,p_alt text,
 p_w integer,p_h integer,p_consent boolean,p_kind text,p_review uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); r public.elam_gallery%rowtype;
begin
 if p_consent is not true then raise exception 'Media publication permission required'; end if;
 if p_kind is null or p_kind not in ('photo','video') then raise exception 'Unknown media type'; end if;
 if p_review is not null then
  -- Serialize attachment creation and deletion/moderation of the parent.
  perform 1 from public.elam_reviews where id=p_review and deleted_at is null for update;
  if not found then raise exception 'Review unavailable'; end if;
  if not exists(select 1 from public.elam_gallery where id=p_id) and
   (select count(*) from public.elam_gallery where review_id=p_review and deleted_at is null)>=6
   then raise exception 'Each review supports up to six attachments'; end if;
 end if;
 insert into public.elam_gallery(id,content_hash,caption,alt,width,height,created_by,media_kind,review_id)
 values(p_id,p_hash,p_caption,p_alt,p_w,p_h,actor,p_kind,p_review) on conflict(id) do nothing;
 select * into strict r from public.elam_gallery where id=p_id;
 if r.deleted_at is not null then raise exception 'This media was deleted. Start a new upload.'; end if;
 if r.created_by<>actor or r.content_hash<>p_hash or r.media_kind<>p_kind or r.review_id is distinct from p_review
 then raise exception 'Media reference already in use'; end if;
 return r.ready;
end $$;

create or replace function public.elam_gallery_prepare(p_id uuid,p_hash text,p_caption text,p_alt text,p_w integer,p_h integer,p_consent boolean)
returns boolean language sql security definer set search_path='' as $$
 select public.elam_community_media_prepare(p_id,p_hash,p_caption,p_alt,p_w,p_h,p_consent,'photo',null);
$$;

create or replace function public.elam_gallery_complete(p_id uuid,p_hash text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); base text:=p_id::text||'/'||p_hash||'/';
begin
 if (select count(*) from storage.objects o where o.bucket_id='elam-community' and o.name in
  (base||'large.webp',base||'small.webp'))<>2 then raise exception 'Photo transfer incomplete'; end if;
 update public.elam_gallery g set ready=true where g.id=p_id and g.content_hash=p_hash and g.created_by=actor
 and g.media_kind='photo' and g.deleted_at is null
 and (g.review_id is null or exists(select 1 from public.elam_reviews r where r.id=g.review_id and r.deleted_at is null));
 if not found then raise exception 'Unknown or deleted photo'; end if;
end $$;

-- Only the server service credential may mark a video ready, after the server
-- has downloaded the immutable object and checked its size, type and hash.
create function public.elam_community_video_complete(p_id uuid,p_hash text,p_actor uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from storage.objects o where o.bucket_id='elam-community-video'
  and o.name=p_id::text||'/'||p_hash||'/video.mp4') then raise exception 'Video transfer incomplete'; end if;
 update public.elam_gallery g set ready=true where g.id=p_id and g.content_hash=p_hash and g.created_by=p_actor
 and g.media_kind='video' and g.deleted_at is null
 and (g.review_id is null or exists(select 1 from public.elam_reviews r where r.id=g.review_id and r.deleted_at is null));
 if not found then raise exception 'Unknown or deleted video'; end if;
end $$;

revoke all on function public.elam_public_gallery_media(integer),public.elam_public_reviews_media(integer),public.elam_public_video(uuid) from public,anon,authenticated;
grant execute on function public.elam_public_gallery_media(integer),public.elam_public_reviews_media(integer),public.elam_public_video(uuid) to anon,authenticated;
revoke all on function public.elam_community_media_prepare(uuid,text,text,text,integer,integer,boolean,text,uuid) from public,anon,authenticated;
grant execute on function public.elam_community_media_prepare(uuid,text,text,text,integer,integer,boolean,text,uuid) to authenticated;
revoke all on function public.elam_community_video_complete(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.elam_community_video_complete(uuid,text,uuid) to service_role;
commit;
