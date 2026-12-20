// Production-build browser acceptance using isolated SQL/Auth/Storage only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import net from 'node:net';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import sharp from 'sharp';
import { inspectOptimizedVideo } from '../../src/lib/community/video-format.ts';
import { fixtureConfig as cfg, project, startFixture } from './fixture.mjs';

import { rawVideo as video, testVideo as legacyVideo } from './community-video-fixture.mjs';
const output = project+'test-results/community-media/';
await mkdir(output,{recursive:true});
const fixture=await startFixture(), probe=net.createServer();
await new Promise(r=>probe.listen(0,'127.0.0.1',r));
const port=probe.address().port; await new Promise(r=>probe.close(r));
const origin='http://127.0.0.1:'+port;
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(k)));
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',SITE_URL:origin,SUPABASE_URL:fixture.origin,SUPABASE_PUBLISHABLE_KEY:cfg.publicKey,SUPABASE_SECRET_KEY:cfg.serviceKey,ELAM_BAG_SECRET:cfg.bagSecret,ELAM_QA_FIXTURE_ORIGIN:fixture.origin});
const log=createWriteStream(output+'next.log');
const app=spawn(process.execPath,['--import',project+'tests/integration/fetch-hook.mjs',project+'node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{cwd:project,env,stdio:['ignore','pipe','pipe']});
app.stdout.pipe(log);app.stderr.pipe(log);
let browser;
const errors=[];
try {
  let started=false;
  for(let i=0;i<160;i++){try{if((await fetch(origin+'/version')).ok){started=true;break}}catch{};await new Promise(r=>setTimeout(r,250));}
  assert.ok(started,'App started');
  browser=await chromium.launch({...(process.env.ELAM_TEST_BROWSER_EXECUTABLE?{executablePath:process.env.ELAM_TEST_BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox']});
  const admin=await browser.newContext({baseURL:origin,viewport:{width:390,height:844},reducedMotion:'reduce'});
  const customer=await browser.newContext({baseURL:origin,viewport:{width:390,height:844},reducedMotion:'reduce'});
  for(const ctx of [admin,customer]) {
    await ctx.route('**/*',r=>['127.0.0.1','localhost'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort());
    ctx.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));
  }
  const page=await admin.newPage(); page.setDefaultTimeout(30000);
  await page.goto('/admin/login');
  await page.getByLabel('Email address').fill('fixture@example.invalid');
  await page.getByLabel('Password',{exact:true}).fill('fixture-password-123');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.waitForURL(origin+'/admin');
  await page.goto('/admin/community');
  const upload=async (summary,kind,caption,bytes,muted=false) => {
    const detail=page.locator('details').filter({has:page.getByText(summary,{exact:true})});
    await detail.locator('summary').click();
    // An empty gallery opens the first photograph form automatically.
    if(!await detail.evaluate(e=>e.open)) await detail.locator('summary').click();
    await detail.locator('input[type=file]').setInputFiles({name:kind==='video'?'fixture.mp4':'fixture.png',mimeType:kind==='video'?'video/mp4':'image/png',buffer:bytes});
    if(kind==='video') {
      await expect(detail.getByRole('radio',{name:'Unmuted — keep original audio'})).toBeChecked();
      if(muted) {
        await detail.getByRole('radio',{name:'Muted — remove audio from the uploaded video'}).check();
        await expect(detail.getByRole('radio',{name:'Unmuted — keep original audio'})).not.toBeChecked();
      }
    }
    await detail.locator('input[name=caption]').fill(caption);
    await detail.locator('input[name=alt]').fill(caption+' description');
    await detail.locator('input[name=consent]').check();
    await detail.getByRole('button',{name:kind==='video'?'Upload video as draft':'Upload as draft',exact:true}).click();
    const edit=page.locator('form[action$="/photo-edit"]').filter({has:page.locator('input[name=caption][value="'+caption+'"]')});
    await expect(edit).toBeVisible({timeout:350000});
    const id=await edit.locator('input[name=id]').inputValue();
    return {id,edit};
  };
  const publicPage=await customer.newPage();
  const publish=async (edit,kind) => {
    await edit.locator('input[name=publish]').check();
    await edit.getByRole('button',{name:'Save '+kind,exact:true}).click();
    await expect(edit.locator('input[name=publish]')).toBeChecked();
    await expect(edit.locator('input[name=revision]')).toHaveValue('2',{timeout:30000});
  };
  const videoDraft=await upload('Add a gallery video','video','Kitchen video fixture',video);
  assert.equal((await customer.request.get('/api/community/video/'+videoDraft.id)).status(),404);
  assert.equal((await customer.request.get('/api/community/video/'+videoDraft.id+'?preview=1')).status(),404);
  const preview=await admin.request.get('/api/community/video/'+videoDraft.id+'?preview=1',{maxRedirects:0});
  assert.equal(preview.status(),307);
  const optimized = await admin.request.get(preview.headers().location);
  const preparedBytes = await optimized.body();
  assert.equal(optimized.status(),200);
  assert.notDeepEqual(preparedBytes,video);
  assert.equal(inspectOptimizedVideo(preparedBytes).audio,true, 'Unmuted gallery upload retains original audio');
  assert.ok(!preparedBytes.includes(Buffer.from('ELAM synthetic private tag')));
  assert.ok(!preparedBytes.includes(Buffer.from('11.2300')));
  await writeFile(output+'prepared.mp4',preparedBytes);
  const privatePoster=await admin.request.get('/api/community/video/'+videoDraft.id+'?preview=1&poster=1');
  assert.equal(privatePoster.status(),200);
  const pixels=await sharp(await privatePoster.body()).raw().toBuffer({resolveWithObject:true});
  const {width,height}=pixels.info;
  assert.equal(width,160); assert.equal(height,120);
  assert.ok(pixels.data[1]>pixels.data[0] && pixels.data[1]>pixels.data[2], 'Cover pixels come from the green fixture video');
  assert.equal((await customer.request.get('/api/community/video/'+videoDraft.id+'?poster=1')).status(),404);
  await publish(videoDraft.edit,'video');
  const vid=await customer.request.get('/api/community/video/'+videoDraft.id,{maxRedirects:0});
  assert.equal(vid.status(),307);
  const range=await customer.request.get(vid.headers().location,{headers:{Range:'bytes=0-31'}});
  assert.equal(range.status(),206); assert.equal((await range.body()).length,32);
  // Two differently shaped photos test caption spacing and natural card heights.
  for(const [caption,w,h] of [['Tall gallery fixture',480,720],['Wide gallery fixture',720,360]]) {
    const photo=await sharp({create:{width:w,height:h,channels:3,background:'#b36b3c'}}).png().toBuffer();
    const draft=await upload('Add a gallery photograph','photo',caption,photo);
    await publish(draft.edit,'photo');
  }
  await publicPage.goto('/gallery');
  await expect(publicPage.locator('.community-photo')).toHaveCount(3);
  await expect(publicPage.locator('.community-video')).toHaveAttribute('preload','none');
  await expect(publicPage.locator('.community-video')).toHaveAttribute('poster', '/api/community/video/'+videoDraft.id+'?poster=1');
  assert.equal((await customer.request.get('/api/community/video/'+videoDraft.id+'?poster=1')).status(),200);
  assert.equal(await publicPage.locator('.community-video').getAttribute('autoplay'),null);
  const player=publicPage.locator('.community-video');
  if(await player.evaluate(el=>el.canPlayType('video/mp4; codecs="avc1.42E01E"'))) {
    await player.evaluate(el=>el.play());
    assert.ok(await player.evaluate(el=>el.videoWidth>0));
    await player.evaluate(el=>el.pause());
  }
  for(const width of [390,320,1440]) {
    await publicPage.setViewportSize({width,height:900});
    const state=await publicPage.evaluate(()=>({overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,caption:[...document.querySelectorAll('.community-photo>figcaption')].map(e=>parseFloat(getComputedStyle(e).paddingLeft)),align:getComputedStyle(document.querySelector('.community-grid')).alignItems,heights:[...document.querySelectorAll('.community-photo')].map(e=>e.getBoundingClientRect().height)}));
    assert.equal(state.overflow,false); assert.ok(state.caption.every(p=>p>=15)); assert.equal(state.align,'start');
    assert.ok(new Set(state.heights.map(n=>Math.round(n))).size>1);
    await publicPage.screenshot({path:output+'gallery-'+width+'.png',fullPage:true});
  }
  // Simulate a video uploaded before automatic poster generation was added.
  const legacyId=randomUUID(), legacyHash=createHash('sha256').update(legacyVideo).digest('hex');
  const legacyPath=legacyId+'/'+legacyHash+'/video.mp4';
  const seed=await fetch(fixture.origin+'/storage/v1/object/elam-community-video/'+legacyPath,{
    method:'POST',headers:{apikey:cfg.serviceKey,'content-type':'video/mp4'},body:legacyVideo});
  assert.equal(seed.status,200);
  await fixture.db.query("insert into elam_gallery(id,content_hash,caption,alt,width,height,created_by,media_kind,ready,published) values($1,$2,'Existing video fixture','Older video description',1,1,$3,'video',true,true)",[legacyId,legacyHash,cfg.owner]);
  await publicPage.setViewportSize({width:390,height:844});
  await publicPage.goto('/gallery');
  const oldPlayer=publicPage.locator('video[src="/api/community/video/'+legacyId+'"]');
  await oldPlayer.scrollIntoViewIfNeeded();
  await expect(oldPlayer).toHaveAttribute('preload','metadata');
  assert.equal((await customer.request.get('/api/community/video/'+legacyId+'?poster=1')).status(),404);
  await page.goto('/admin/community');
  const oldAdmin=page.locator('video[src="/api/community/video/'+legacyId+'?preview=1"]');
  await oldAdmin.scrollIntoViewIfNeeded();
  const oldEntry=page.locator('article.community-entry').filter({has:oldAdmin});
  await oldEntry.getByRole('button',{name:'Generate video cover',exact:true}).click();
  await expect(oldEntry.getByRole('status')).toHaveText('Video cover saved.',{timeout:180000});
  await expect(oldAdmin).toHaveAttribute('poster', /poster=1/);
  assert.equal((await customer.request.get('/api/community/video/'+legacyId+'?poster=1')).status(),200);
  await publicPage.reload();
  await oldPlayer.scrollIntoViewIfNeeded();
  await expect(oldPlayer).toHaveAttribute('poster', /poster=1/);
  await expect(oldPlayer).toHaveAttribute('preload','none');
  await page.goto('/admin/community?tab=reviews');
  await page.getByText('Record a review shared directly with ELAM',{exact:true}).click();
  await page.getByLabel('Customer’s chosen display name').fill('Fixture customer');
  await page.getByLabel('Product the customer tried').fill('Fixture Pickle');
  await page.getByLabel('Rating supplied by the customer').selectOption('5');
  await page.getByLabel('Date permission was given').fill('2026-01-01');
  await page.getByLabel('Customer’s exact review').fill('A real-length test review from a fixture customer.');
  await page.getByLabel('Private consent reference').fill('Fixture consent');
  await page.locator('form[action$="/record"] input[name=consent]').check();
  await page.getByRole('button',{name:'Save for moderation'}).click();
  await expect(page.locator('.community-attachments')).toBeVisible({timeout:30000});
  const reviewVideo=await upload('Attach a video','video','Review video fixture',video,true);
  const silentPreview=await admin.request.get('/api/community/video/'+reviewVideo.id+'?preview=1');
  assert.equal(silentPreview.status(),200);
  const silentBytes=await silentPreview.body();
  assert.equal(inspectOptimizedVideo(silentBytes).audio,false,'Muted review upload contains no audio track');
  await writeFile(output+'prepared-muted.mp4',silentBytes);
  await publish(reviewVideo.edit,'video');
  assert.equal((await customer.request.get('/api/community/video/'+reviewVideo.id+'?poster=1')).status(),404);
  const reviewPhoto=await upload('Attach a photograph','photo','Review photo fixture',await sharp({create:{width:640,height:480,channels:3,background:'#6b8f5b'}}).png().toBuffer());
  await publish(reviewPhoto.edit,'photo');
  assert.equal((await customer.request.get('/api/community/video/'+reviewVideo.id)).status(),404);
  assert.equal((await customer.request.get('/api/community/photo/'+reviewPhoto.id)).status(),404);
  const moderate=page.locator('form[action$="/moderate"]');
  await moderate.locator('select').selectOption('published');
  await moderate.getByRole('button',{name:'Save visibility'}).click();
  await expect(moderate.locator('input[name=revision]')).toHaveValue('2',{timeout:30000});
  await publicPage.goto('/reviews');
  await expect(publicPage.locator('.community-review-media figure')).toHaveCount(2);
  await expect(publicPage.locator('.community-review-media video')).toHaveAttribute('poster', '/api/community/video/'+reviewVideo.id+'?poster=1');
  assert.equal((await customer.request.get('/api/community/video/'+reviewVideo.id+'?poster=1')).status(),200);
  assert.equal((await customer.request.get('/api/community/video/'+reviewVideo.id,{maxRedirects:0})).status(),307);
  assert.equal((await customer.request.get('/api/community/photo/'+reviewPhoto.id)).status(),200);
  for(const width of [320,390,1440]) {
    await publicPage.setViewportSize({width,height:900});
    const state=await publicPage.evaluate(()=>({overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,padding:parseFloat(getComputedStyle(document.querySelector('.community-review')).paddingLeft)}));
    assert.equal(state.overflow,false);assert.ok(state.padding>=18);
    await publicPage.screenshot({path:output+'reviews-'+width+'.png',fullPage:true});
  }
  await moderate.locator('select').selectOption('hidden');
  await moderate.getByRole('button',{name:'Save visibility'}).click();
  await expect(moderate.locator('input[name=revision]')).toHaveValue('3',{timeout:30000});
  assert.equal((await customer.request.get('/api/community/video/'+reviewVideo.id)).status(),404);
  assert.equal((await customer.request.get('/api/community/video/'+reviewVideo.id+'?poster=1')).status(),404);
  assert.equal((await customer.request.get('/api/community/photo/'+reviewPhoto.id)).status(),404);
  assert.deepEqual(errors,[]);
  await writeFile(output+'result.json',JSON.stringify({passed:true},null,2));
  console.log('PASS: unmuted gallery and muted review video upload with verified audio tracks, photos, moderation, private playback/ranges, responsive spacing and visibility.');
} finally {
  await browser?.close();
  app.kill('SIGTERM'); await new Promise(r=>app.once('exit',r));
  log.end(); await fixture.close();
}
