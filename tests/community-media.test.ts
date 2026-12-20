import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { videoAudioMode } from '../src/lib/community/content';
import { inspectOptimizedVideo } from '../src/lib/community/video-format';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { renderVideoPoster, videoPosterPath } from '../src/lib/community/video-poster';
import { validateVideo } from '../src/lib/community/video';

const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const box = (type: string, ...chunks: Buffer[]) => {
  const data = Buffer.concat(chunks), head = Buffer.alloc(8);
  head.writeUInt32BE(data.length + 8); head.write(type, 4);
  return Buffer.concat([head, data]);
};
const mp4 = (handler = 'vide') => Buffer.concat([
  box('ftyp', Buffer.from('isom\0\0\0\0isom')),
  box('moov', box('trak', box('mdia', box('hdlr', Buffer.alloc(8), Buffer.from(handler))))),
  box('mdat', Buffer.alloc(256, 1)),
]);

test('video validation checks complete MP4 structure, track type and exact digest', () => {
  const good = readFileSync(new URL('./fixtures/community-optimized.mp4', import.meta.url));
  const raw = readFileSync(new URL('./fixtures/community-source.mp4', import.meta.url));
  assert.deepEqual(inspectOptimizedVideo(good), {width:160,height:120,audio:true});
  assert.equal(validateVideo(good, digest(good)).audio,true);
  for (const bad of [raw, mp4(), mp4('soun'), Buffer.concat([good, box('uuid', Buffer.alloc(16))]), good.subarray(0, good.length - 1), Buffer.alloc(200), box('ftyp', Buffer.alloc(250))])
    assert.throws(() => validateVideo(bad, digest(bad)));
  assert.throws(() => validateVideo(good, 'a'.repeat(64)), /Invalid video bytes/);
});

test('video audio mode defaults to retaining sound and only accepts explicit keep or mute', () => {
  assert.equal(videoAudioMode(null),'keep');
  assert.equal(videoAudioMode('keep'),'keep');
  assert.equal(videoAudioMode('mute'),'mute');
  for (const invalid of ['', 'unmute', 'false', new File(['muted'],'audio.txt')])
    assert.throws(()=>videoAudioMode(invalid), /Select whether/);
});

test('video covers are bounded, still, metadata-free WebP images scoped to their video hash', async () => {
  const source = await sharp({create:{width:800,height:400,channels:3,background:'#466930'}})
    .jpeg().withMetadata({exif:{IFD0:{Artist:'Private camera owner'}}}).toBuffer();
  const rendered = await renderVideoPoster(new File([new Uint8Array(source)], 'cover.jpg', {type:'image/jpeg'}));
  const result = await sharp(rendered).metadata();
  assert.equal(result.format, 'webp');
  assert.deepEqual([result.width,result.height],[720,360]);
  assert.equal(result.exif, undefined);
  assert.equal(result.icc, undefined);
  assert.equal(videoPosterPath('id','hash'),'id/hash/poster.webp');
  await assert.rejects(() => renderVideoPoster(new File([new Uint8Array(source)], 'cover.png', {type:'image/png'})));
  await assert.rejects(() => renderVideoPoster(new File([new Uint8Array(1000)], 'cover.jpg', {type:'image/jpeg'})));
});

test('migration preserves photos and isolates draft and review media, enforces admin and service-only completion', async () => {
  const db = await PGlite.create();
  const admin = randomUUID(), ordinary = randomUUID(), old = randomUUID(), review = randomUUID();
  const hash = 'a'.repeat(64);
  const query = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
  const use = async (role: string, id = ordinary) => {
    await db.exec('reset role; set role ' + role);
    await query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.aal','aal1',false)", [id]);
  };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
      grant usage on schema auth to anon,authenticated,service_role;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text,primary key(bucket_id,name)); alter table storage.objects enable row level security;
      grant usage on schema storage to anon,authenticated,service_role; grant all on storage.objects to anon,authenticated,service_role;
      create policy fixture_broad on storage.objects for all to anon,authenticated using(true) with check(true);`);
    for (const name of ['001_elam.sql','003_community.sql','004_password_admin.sql','008_community_deletions.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'));
    await query('insert into auth.users values($1),($2)', [admin,ordinary]);
    await query('insert into elam_admins(user_id) values($1)', [admin]);
    await query("insert into elam_gallery(id,content_hash,caption,alt,width,height,created_by,ready,published) values($1,$2,'Existing photo','Existing description',640,480,$3,true,true)",[old,hash,admin]);
    await db.exec(await readFile(new URL('../supabase/migrations/016_community_media.sql', import.meta.url), 'utf8'));
    await use('anon');
    assert.deepEqual(await query('select id,media_kind from elam_public_gallery_media()'), [{id:old,media_kind:'photo'}]);
    const video = randomUUID(), reviewVideo = randomUUID(), reviewPhoto = randomUUID();
    const prepare = (id: string, kind: string, parent: string | null, consent = true) =>
      query("select elam_community_media_prepare($1,$2,'Media caption','Accessible description',1,1,$3,$4,$5) as ready", [id,hash,consent,kind,parent]);
    const complete = (id: string, actor = admin) => query('select elam_community_video_complete($1,$2,$3)', [id,hash,actor]);
    const publish = (id: string, rev = 1) => query("select elam_gallery_edit($1,$2,$3,'Caption','Description',true)", [randomUUID(),id,rev]);
    const object = (id: string, kind: 'photo'|'video') => kind==='video'
      ? query("insert into storage.objects values('elam-community-video',$1)", [id+'/'+hash+'/video.mp4'])
      : query("insert into storage.objects values('elam-community',$1),('elam-community',$2)",[id+'/'+hash+'/large.webp',id+'/'+hash+'/small.webp']);
    const visible = (id: string, kind = 'video') => query('select elam_public_'+kind+'($1) as hash',[id]);
    await assert.rejects(()=>prepare(video,'video',null),/permission denied/);
    await use('authenticated',ordinary);
    await assert.rejects(()=>prepare(video,'video',null),/Administrator access required/);
    await use('authenticated',admin);
    await assert.rejects(()=>prepare(video,'video',null,false),/permission/);
    await prepare(video,'video',null);
    await assert.rejects(()=>prepare(video,'photo',null),/in use/);
    await assert.rejects(()=>publish(video),/incomplete/);
    await assert.rejects(()=>complete(video),/permission denied/);
    await query("select elam_record_review($1,'Reader','Pickle','A genuine customer review.',5,current_date,'Consent reference',true)",[review]);
    await prepare(reviewVideo,'video',review);
    await prepare(reviewPhoto,'photo',review);
    await use('service_role');
    await assert.rejects(()=>complete(video),/incomplete/);
    await object(video,'video'); await object(reviewVideo,'video'); await object(reviewPhoto,'photo');
    await assert.rejects(()=>complete(video,ordinary),/Unknown/);
    await complete(video); await complete(reviewVideo);
    await use('authenticated',admin);
    await query('select elam_gallery_complete($1,$2)',[reviewPhoto,hash]);
    assert.deepEqual(await prepare(video,'video',null),[{ready:true}]);
    await publish(video); await publish(reviewVideo); await publish(reviewPhoto);
    await use('anon');
    assert.deepEqual(await visible(video),[{hash}]);
    assert.deepEqual(await visible(video,'photo'),[{hash:null}]);
    assert.deepEqual(await visible(reviewVideo),[{hash:null}]);
    assert.deepEqual(await visible(reviewPhoto,'photo'),[{hash:null}]);
    assert.deepEqual(await query("select name from storage.objects where bucket_id='elam-community-video'"),[]);
    assert.equal((await query('select * from elam_public_gallery_media()')).length,2);
    assert.equal((await query('select * from elam_public_gallery()')).length,1);
    await use('authenticated',admin);
    await query("select elam_moderate_review($1,$2,1,'published')",[randomUUID(),review]);
    await use('anon');
    assert.deepEqual(await visible(reviewVideo),[{hash}]);
    assert.deepEqual(await visible(reviewPhoto,'photo'),[{hash}]);
    const publicReview = (await query('select * from elam_public_reviews_media()'))[0] as {media: {id:string,media_kind:string,caption:string,alt:string,width:number,height:number}[]};
    assert.equal(publicReview.media.length,2);
    assert.deepEqual(Object.keys(publicReview.media[0]).sort(),['id','media_kind','caption','alt','width','height'].sort());
    await use('authenticated',admin);
    for(let i=0;i<4;i++) await prepare(randomUUID(),'photo',review);
    await assert.rejects(()=>prepare(randomUUID(),'photo',review),/six attachments/);
    await query("select elam_moderate_review($1,$2,2,'hidden')",[randomUUID(),review]);
    await use('anon');
    assert.deepEqual(await visible(reviewVideo),[{hash:null}]);
    assert.deepEqual(await query('select * from elam_public_reviews_media()'),[]);
    await use('authenticated',admin);
    await query("select elam_community_delete($1,'review',$2,3)",[randomUUID(),review]);
    assert.deepEqual(await query('select id from elam_gallery where review_id=$1',[review]),[]);
    await assert.rejects(()=>prepare(randomUUID(),'video',review),/Review unavailable/);
    await query("select elam_community_delete($1,'gallery',$2,2)",[randomUUID(),video]);
    await use('anon');
    assert.deepEqual(await visible(video),[{hash:null}]);
  } finally { await db.close(); }
});
