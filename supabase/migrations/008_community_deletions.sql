-- Run once after 007. Removing community entries retains private audit records
-- and consumed invitation links. Existing orders and payment records are untouched.
begin;

alter table public.elam_gallery add column deleted_at timestamptz;
alter table public.elam_reviews add column deleted_at timestamptz;
alter table public.elam_review_invites add column deleted_at timestamptz;
grant select(deleted_at) on public.elam_review_invites to authenticated;

-- A stale open form or unfinished upload must never republish a deleted entry.
create function public.elam_community_deleted_guard() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.deleted_at is not null then
  raise exception 'This entry was deleted. Refresh the page.';
 end if;
 return new;
end $$;
revoke all on function public.elam_community_deleted_guard() from public,anon,authenticated;
create trigger elam_gallery_deleted_guard before update on public.elam_gallery
 for each row execute function public.elam_community_deleted_guard();
create trigger elam_reviews_deleted_guard before update on public.elam_reviews
 for each row execute function public.elam_community_deleted_guard();
create trigger elam_review_invites_deleted_guard before update on public.elam_review_invites
 for each row execute function public.elam_community_deleted_guard();

create function public.elam_community_delete(p_op uuid,p_section text,p_id uuid,p_revision integer)
returns void language plpgsql security definer set search_path='' as $$
declare started text;
begin
 if p_section is null or p_section not in ('gallery','review','invite') or p_id is null then
  raise exception 'Unknown community entry';
 end if;
 if p_section<>'invite' and (p_revision is null or p_revision<1) then
  raise exception 'Refresh the latest entry before deleting';
 end if;
 started:=public.elam_begin(p_op,p_section||'/'||p_id,'community-delete',
  jsonb_build_object('section',p_section,'revision',p_revision));
 if started='done' then return; end if;
 if started<>'started' then raise exception 'Change in progress'; end if;
 if p_section='gallery' then
  update public.elam_gallery set deleted_at=now(),published=false,revision=revision+1
   where id=p_id and deleted_at is null and revision=p_revision;
 elsif p_section='review' then
  update public.elam_reviews set deleted_at=now(),state='hidden',revision=revision+1,
   moderated_by=auth.uid(),moderated_at=now()
   where id=p_id and deleted_at is null and revision=p_revision;
 else
  -- Used invitations retain their row so the original review and its consent
  -- provenance stay intact. Unused links are revoked in this same transaction.
  update public.elam_review_invites set deleted_at=now(),revoked_at=coalesce(revoked_at,now())
   where id=p_id and deleted_at is null;
 end if;
 if not found then raise exception 'Entry changed or was already deleted. Refresh the page.'; end if;
 perform public.elam_finish(p_op,'done');
end $$;
revoke all on function public.elam_community_delete(uuid,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.elam_community_delete(uuid,text,uuid,integer) to authenticated;

-- Private tombstones and private Storage objects are retained with the audit
-- trail. They cannot be read by customers or edited back into publication.
drop policy gallery_staff on public.elam_gallery;
create policy gallery_staff on public.elam_gallery for select to authenticated
 using (deleted_at is null and (select public.elam_session_ready()));
drop policy review_staff on public.elam_reviews;
create policy review_staff on public.elam_reviews for select to authenticated
 using (deleted_at is null and (select public.elam_session_ready()));
drop policy review_invite_staff on public.elam_review_invites;
create policy review_invite_staff on public.elam_review_invites for select to authenticated
 using (deleted_at is null and (select public.elam_session_ready()));

create or replace function public.elam_public_gallery(p_page integer default 1)
returns table(id uuid,caption text,alt text,width integer,height integer)
language sql stable security definer set search_path='' as $$
 select g.id,g.caption,g.alt,g.width,g.height from public.elam_gallery g
 where g.deleted_at is null and g.published and g.ready
 order by g.created_at desc,g.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;
create or replace function public.elam_public_reviews(p_page integer default 1)
returns table(id uuid,display_name text,product text,body text,stars smallint)
language sql stable security definer set search_path='' as $$
 select r.id,r.display_name,r.product,r.body,r.stars from public.elam_reviews r
 where r.deleted_at is null and r.state='published'
 order by r.submitted_at desc,r.id desc limit 13
 offset (greatest(1,least(coalesce(p_page,1),10000))-1)*12
$$;
create or replace function public.elam_public_photo(p_id uuid) returns text
language sql stable security definer set search_path='' as $$
 select g.content_hash from public.elam_gallery g
 where g.id=p_id and g.deleted_at is null and g.ready and g.published
$$;

create or replace function public.elam_gallery_prepare(p_id uuid,p_hash text,p_caption text,p_alt text,p_w integer,p_h integer,p_consent boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.elam_require_admin(); r public.elam_gallery%rowtype;
begin
 if p_consent is not true then raise exception 'Photo publication permission required'; end if;
 insert into public.elam_gallery(id,content_hash,caption,alt,width,height,created_by)
 values(p_id,p_hash,p_caption,p_alt,p_w,p_h,actor) on conflict(id) do nothing;
 select * into strict r from public.elam_gallery where id=p_id;
 if r.deleted_at is not null then raise exception 'This photo was deleted. Start a new upload.'; end if;
 if r.created_by<>actor or r.content_hash<>p_hash then raise exception 'Photo reference already in use'; end if;
 return r.ready;
end $$;

commit;
