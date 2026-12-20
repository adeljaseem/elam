// Exercise real production-build API handlers and browser upload logic using
// an isolated loopback Supabase/Auth/Storage fixture.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import net from 'node:net';
import sharp from 'sharp';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';
import { testVideo, rawVideo } from './community-video-fixture.mjs';
import { uploadCommunityVideo } from '../../src/lib/community/video-upload.ts';

const fixture=await startFixture(), probe=net.createServer();
await new Promise(r=>probe.listen(0,'127.0.0.1',r));
const port=probe.address().port; await new Promise(r=>probe.close(r));
const origin='http://127.0.0.1:'+port;
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(k)));
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',SITE_URL:origin,SUPABASE_URL:fixture.origin,SUPABASE_PUBLISHABLE_KEY:cfg.publicKey,SUPABASE_SECRET_KEY:cfg.serviceKey,ELAM_BAG_SECRET:cfg.bagSecret,ELAM_QA_FIXTURE_ORIGIN:fixture.origin});
const app=spawn(process.execPath,['--import',project+'tests/integration/fetch-hook.mjs',project+'node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{cwd:project,env,stdio:['ignore','inherit','inherit']});
const request=globalThis.fetch, cookies=new Map();
const form=(values)=>{const f=new FormData();for(const [k,v] of Object.entries(values)) f.set(k,v);return f;};
const adminFetch=async (url,options={})=>{
  const absolute=new URL(url,origin);
  const headers=new Headers(options.headers);
  if(absolute.origin===origin){headers.set('Origin',origin);headers.set('Cookie',[...cookies].map(([k,v])=>k+'='+v).join('; '));}
  const res=await request(absolute,{...options,headers});
  if(absolute.origin===origin)for(const value of res.headers.getSetCookie()){
    const [pair]=value.split(';');const i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1));
  }
  return res;
};
const manage='/api/community/manage/';
const post=async (action,values,expected=200)=>{
  const result=await adminFetch(manage+action,{method:'POST',headers:{accept:'application/json'},body:form(values)});
  const data=await result.json();
  assert.equal(result.status,expected,JSON.stringify(data));return data;
};
const guest=path=>request(origin+path,{redirect:'manual'});
const uploadVideo=async (caption,reviewId)=>{
  const poster=await sharp({create:{width:160,height:120,channels:3,background:'#008000'}}).jpeg().toBuffer();
  const operation=randomUUID(), data=form({operation,caption,poster:new File([poster],'poster.jpg',{type:'image/jpeg'}),alt:caption+' description',consent:'on',...(reviewId?{reviewId}:{}),
    video:new File([testVideo],'fixture.mp4',{type:'video/mp4'})});
  // A cookie jar and Origin header stand in for a real browser's same-origin
  // fetch. The signed upload remains cross-origin and carries no cookies.
  globalThis.fetch=adminFetch;
  try{
    const res=await uploadCommunityVideo(origin+manage+'video-prepare',data,'video',undefined,()=>{});
    assert.equal(res.response.status,200,JSON.stringify(res.data)); assert.equal(res.data.ok,true);
  }finally{globalThis.fetch=request;}
  return operation;
};
const publish=async (id,reviewId)=>post('photo-edit',{operation:randomUUID(),id,revision:'1',caption:'Published '+id,alt:'Accessible media description',publish:'on',...(reviewId?{reviewId}:{})});
try{
  let started=false;
  for(let i=0;i<160;i++){try{if((await guest('/version')).ok){started=true;break}}catch{};await new Promise(r=>setTimeout(r,250));}
  assert.ok(started,'App started');
  const unauth=await request(origin+manage+'video-prepare',{method:'POST',headers:{Origin:origin,accept:'application/json'},body:form({})});
  assert.equal(unauth.status,403);
  const login=await adminFetch('/api/session/login',{method:'POST',headers:{accept:'application/json'},body:form({email:'fixture@example.invalid',password:'fixture-password-123'})});
  assert.equal(login.status,200);
  assert.match(await (await adminFetch('/admin/community')).text(),/Add a gallery video/);
  await post('video-prepare',{operation:randomUUID(),videoAudio:'invalid'},400);
  const galleryVideo=await uploadVideo('Gallery fixture video');
  assert.equal((await guest('/api/community/video/'+galleryVideo)).status,404);
  assert.equal((await guest('/api/community/video/'+galleryVideo+'?preview=1')).status,404);
  assert.equal((await adminFetch('/api/community/video/'+galleryVideo+'?preview=1',{redirect:'manual'})).status,307);
  assert.equal((await guest('/api/community/video/'+galleryVideo+'?poster=1')).status,404);
  assert.equal((await guest('/api/community/video/'+galleryVideo+'?preview=1&poster=1')).status,404);
  const privatePoster=await adminFetch('/api/community/video/'+galleryVideo+'?preview=1&poster=1');
  assert.equal(privatePoster.status,200);
  assert.equal((await sharp(Buffer.from(await privatePoster.arrayBuffer())).metadata()).format,'webp');
  await publish(galleryVideo);
  const cover=await guest('/api/community/video/'+galleryVideo+'?poster=1');
  assert.equal(cover.status,200);
  assert.equal(cover.headers.get('content-type'),'image/webp');
  const first=await guest('/api/community/video/'+galleryVideo);
  assert.equal(first.status,307);
  const range=await request(first.headers.get('location'),{headers:{Range:'bytes=0-31'}});
  assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),testVideo.subarray(0,32));
  const photoData=await sharp({create:{width:640,height:480,channels:3,background:'#6b8f5b'}}).png().toBuffer();
  const galleryPhoto=randomUUID();
  await post('photo',{operation:galleryPhoto,caption:'Gallery fixture photo',alt:'Photo description',consent:'on',photo:new File([photoData],'fixture.png',{type:'image/png'})});
  await publish(galleryPhoto);
  const gallery=await (await guest('/gallery')).text();
  assert.match(gallery,/<video[^>]+preload="none"/);assert.match(gallery,new RegExp(galleryVideo));assert.match(gallery,new RegExp(galleryPhoto));
  assert.equal((await guest('/api/community/photo/'+galleryPhoto)).status,200);
  assert.equal((await guest('/api/community/photo/'+galleryVideo)).status,404);
  const review=randomUUID();
  await post('record',{operation:review,name:'Fixture customer',product:'Fixture Pickle',stars:'5',body:'A genuine fixture customer review.',consentDate:'2026-01-01',evidence:'Fixture consent',consent:'on'});
  assert.match(await (await adminFetch('/admin/community?tab=reviews')).text(),/Attach a video/);
  const reviewVideo=await uploadVideo('Review fixture video',review), reviewPhoto=randomUUID();
  await post('photo',{operation:reviewPhoto,reviewId:review,caption:'Review photo fixture',alt:'Photo description',consent:'on',photo:new File([photoData],'fixture.png',{type:'image/png'})});
  await publish(reviewVideo,review);await publish(reviewPhoto,review);
  assert.equal((await guest('/api/community/video/'+reviewVideo)).status,404);
  assert.equal((await guest('/api/community/photo/'+reviewPhoto)).status,404);
  assert.equal((await guest('/api/community/video/'+reviewVideo+'?poster=1')).status,404);
  await post('moderate',{operation:randomUUID(),id:review,revision:'1',state:'published'});
  assert.equal((await guest('/api/community/video/'+reviewVideo+'?poster=1')).status,200);
  const reviews=await (await guest('/reviews')).text();
  assert.match(reviews,/community-review-media/);assert.match(reviews,new RegExp(reviewVideo));assert.match(reviews,new RegExp(reviewPhoto));
  assert.equal((await guest('/api/community/video/'+reviewVideo)).status,307);
  assert.equal((await guest('/api/community/photo/'+reviewPhoto)).status,200);
  const galleryAfter=await (await guest('/gallery')).text();
  assert.ok(!galleryAfter.includes(reviewPhoto)&&!galleryAfter.includes(reviewVideo));
  await post('moderate',{operation:randomUUID(),id:review,revision:'2',state:'hidden'});
  assert.equal((await guest('/api/community/video/'+reviewVideo+'?poster=1')).status,404);
  assert.equal((await guest('/api/community/video/'+reviewVideo)).status,404);
  assert.equal((await guest('/api/community/photo/'+reviewPhoto)).status,404);
  // MP4 extension alone cannot mark a transferred video ready.
  const missingPosterId=randomUUID(), missingPosterHash=createHash('sha256').update(testVideo).digest('hex');
  const missingCover=await post('video-prepare',{operation:missingPosterId,hash:missingPosterHash,bytes:String(testVideo.length),caption:'Retry cover fixture',alt:'Retry cover fixture',consent:'on'});
  assert.equal((await request(missingCover.uploadUrl,{method:'PUT',body:form({cacheControl:'0','':new File([testVideo],'source.mp4',{type:'video/mp4'})})})).status,200);
  await post('video-complete',{operation:missingPosterId,hash:missingPosterHash},400);
  assert.equal((await guest('/api/community/video/'+missingPosterId+'?poster=1')).status,404);
  const recoveredCover=await sharp({create:{width:160,height:120,channels:3,background:'#008000'}}).jpeg().toBuffer();
  // Passing the mute option does not make a file with a live audio track silent.
  await post('video-complete',{operation:missingPosterId,hash:missingPosterHash,videoAudio:'mute',poster:new File([recoveredCover],'poster.jpg',{type:'image/jpeg'})},400);
  assert.equal((await adminFetch('/api/community/video/'+missingPosterId+'?preview=1')).status,404);
  await post('video-complete',{operation:missingPosterId,hash:missingPosterHash,videoAudio:'keep',poster:new File([recoveredCover],'poster.jpg',{type:'image/jpeg'})});
  assert.equal((await adminFetch('/api/community/video/'+missingPosterId+'?preview=1&poster=1')).status,200);
  const bad=Buffer.alloc(250,1), operation=randomUUID(), hash=createHash('sha256').update(bad).digest('hex');
  const plan=await post('video-prepare',{operation,hash,bytes:String(bad.length),caption:'Invalid fixture',alt:'Invalid fixture',consent:'on'});
  assert.equal(plan.ready,false);
  const body=form({cacheControl:'0','':new File([bad],'bad.mp4',{type:'video/mp4'})});
  assert.equal((await request(plan.uploadUrl,{method:'PUT',body})).status,200);
  await post('video-complete',{operation,hash},400);
  assert.equal((await guest('/api/community/video/'+operation)).status,404);
  const unoptimizedId=randomUUID(), unoptimizedHash=createHash('sha256').update(rawVideo).digest('hex');
  const unoptimized=await post('video-prepare',{operation:unoptimizedId,hash:unoptimizedHash,bytes:String(rawVideo.length),caption:'Unoptimized fixture',alt:'Unoptimized fixture',consent:'on'});
  assert.equal((await request(unoptimized.uploadUrl,{method:'PUT',body:form({cacheControl:'0','':new File([rawVideo],'source.mp4',{type:'video/mp4'})})})).status,200);
  await post('video-complete',{operation:unoptimizedId,hash:unoptimizedHash},400);
  assert.equal((await guest('/api/community/video/'+unoptimizedId)).status,404);
  await post('delete-photo',{operation:randomUUID(),id:galleryVideo,revision:'2',confirmed:'on'});
  assert.equal((await guest('/api/community/video/'+galleryVideo+'?poster=1')).status,404);
  assert.equal((await guest('/api/community/video/'+galleryVideo)).status,404);
  console.log('PASS: actual HTTP routes, client direct upload, photo & video drafts and publication, review isolation, signed byte range playback, invalid MP4 rejection and removal.');
}finally{
  app.kill('SIGTERM');await new Promise(r=>app.once('exit',r));await fixture.close();
}
