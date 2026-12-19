// Actual production Next app + isolated database fixture. No live services.
// Run after npm run build. Optional: ELAM_TEST_BROWSER_EXECUTABLE and
// ELAM_TEST_SOFTWARE_GL=1 for an existing headless software-WebGL browser.
import assert from 'node:assert/strict';
import {createWriteStream} from 'node:fs';
import {mkdir,writeFile,access} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {fixtureConfig as cfg,project,startFixture} from './fixture.mjs';

const outputDir=fileURLToPath(new URL('../../test-results/pickle-story/',import.meta.url));
await mkdir(outputDir,{recursive:true});await access(project+'.next/BUILD_ID');
const fixture=await startFixture();
const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const origin='http://127.0.0.1:'+port;
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(key)));
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',SITE_URL:origin,ENABLE_CHECKOUT:'true',SUPABASE_URL:fixture.origin,SUPABASE_PUBLISHABLE_KEY:cfg.publicKey,SUPABASE_SECRET_KEY:cfg.serviceKey,ELAM_BAG_SECRET:cfg.bagSecret,ELAM_MAINTENANCE_SECRET:cfg.maintenanceSecret,ELAM_PAYMENT_PROVIDER:'manual_upi',ELAM_MERCHANT_UPI_ID:'fixture-only@invalid',ELAM_UPI_PAYEE_NAME:'Isolated Fixture Only',RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',RAZORPAY_WEBHOOK_SECRET:'',ELAM_QA_FIXTURE_ORIGIN:fixture.origin});
const log=createWriteStream(outputDir+'/next.log');
const app=spawn(process.execPath,['--import',fileURLToPath(new URL('./fetch-hook.mjs',import.meta.url)),project+'node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{cwd:project,env,stdio:['ignore','pipe','pipe']});
app.stdout.pipe(log);app.stderr.pipe(log);let startupError=null;app.on('error',e=>startupError=e);
const results=[],errors=[],measurements=[];let browser,failure=null;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=25000){const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await wait(60)}throw Error('Timed out waiting for isolated fixture');}
async function check(name,run){const start=Date.now();try{const outcome=await run();if(outcome?.blocked){results.push({name,status:'blocked',passed:false,reason:outcome.blocked,evidence:outcome.evidence,ms:Date.now()-start});console.log('BLOCKED '+name+' — '+outcome.blocked);}else{results.push({name,status:'passed',passed:true,ms:Date.now()-start});console.log('PASS '+name)}}catch(e){results.push({name,status:'failed',passed:false,error:e.stack||String(e)});console.error('FAIL '+name);throw e}}
async function context(options={}){
 const ctx=await browser.newContext({baseURL:origin,viewport:{width:1440,height:1000},...options});
 await ctx.route('**/*',async r=>{const host=new URL(r.request().url()).hostname;return ['127.0.0.1','localhost'].includes(host)?r.continue():r.abort();});
 ctx.on('page',page=>{page.on('pageerror',e=>errors.push({url:page.url(),message:e.message,stack:e.stack}));page.on('console',m=>{if(/hydration|hydrated.*didn.t match/i.test(m.text()))errors.push(m.text());});});return ctx;
}
async function progress(page,value){await page.evaluate(value=>{const s=document.querySelector('.jar-story'),f=document.querySelector('.jar-story__frame');window.scrollTo({top:s.getBoundingClientRect().top+scrollY-(parseFloat(getComputedStyle(f).top)||0)+(s.offsetHeight-f.offsetHeight)*value,behavior:'instant'});},value);await page.waitForFunction(value=>Math.abs(Number(document.querySelector('input[type=range]')?.value)-value*100)<=1,value);}
async function state(page){return page.evaluate(()=>{
 const s=document.querySelector('.jar-story'),f=document.querySelector('.jar-story__frame'),v=document.querySelector('.jar-story__stage'),r=document.querySelector('.jar-story__scrubber input'),copy=document.querySelector('.jar-story__copy'),visual=document.querySelector('.jar-story__visual'),scrubber=document.querySelector('.jar-story__scrubber');
 const rect=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,height:b.height,width:b.width}};
 return {viewport:{width:innerWidth,height:innerHeight},documentWidth:document.documentElement.scrollWidth,mode:s.dataset.mode,ready:s.dataset.ready,chapter:s.dataset.chapter,sectionHeight:s.offsetHeight,scrollY,frame:rect(f),stage:rect(v),copy:rect(copy),visual:rect(visual),scrubber:rect(scrubber),range:rect(r),progress:r?Number(r.value):null,visualChildren:[...visual.children].map(e=>e.className)};
});}
async function cleanStory(page){
 assert.equal(await page.locator('.jar-story__bottomline,.jar-story__note').count(),0,'Retired caption/disclaimer rows must be removed');
 assert.equal(await page.locator('#jar-story').getByRole('button',{name:/Pause motion|Resume story|Resume motion/i}).count(),0,'Local motion toggle must be removed');
 assert.doesNotMatch(await page.locator('#jar-story').textContent(),/Keep exploring|Scroll to bring it all together|Story paused|A little story from the ELAM sketchbook|A playful 3D illustration|See each product for its ingredients and packaging/i,'Retired captions must not return in any render state');
}
function visibleLayout(value,name){
 assert.ok(value.documentWidth<=value.viewport.width,name+' horizontal overflow');
 assert.ok(value.stage.height>=150,name+' scene has usable height');
 assert.ok(value.copy.top>=value.frame.top-1,name+' copy above frame');
 assert.ok(value.copy.bottom<=value.frame.bottom+1,name+' copy below frame');
 assert.ok(value.frame.bottom<=value.viewport.height+2,name+' frame below viewport');
 assert.ok(value.stage.top>=value.frame.top-1,name+' stage above frame');
 assert.ok(value.stage.bottom<=value.viewport.height+2,name+' stage below viewport');
 assert.ok(value.range.bottom<=value.viewport.height+2,name+' scrubber below viewport');
 assert.ok(Math.abs(value.scrubber.top-value.stage.bottom)<=2,name+' empty row remains between stage and scrubber');
 assert.ok(Math.abs(value.visual.bottom-value.scrubber.bottom)<=2,name+' empty row remains after scrubber');
 assert.deepEqual(value.visualChildren,['jar-story__topline','jar-story__stage','jar-story__scrubber'],name+' only intended scene rows remain');
}
async function poster(page){const img=page.locator('.jar-story__poster');await img.scrollIntoViewIfNeeded();await page.waitForFunction(()=>{const i=document.querySelector('.jar-story__poster');return i.complete&&i.naturalWidth>0});}
try{
 await until(async()=>{if(startupError||app.exitCode!==null)throw Error('Next app exited; see next.log');try{return(await fetch(origin+'/version')).ok}catch{return false}},40000);
 browser=await chromium.launch({headless:true,...(process.env.ELAM_TEST_BROWSER_EXECUTABLE?{executablePath:process.env.ELAM_TEST_BROWSER_EXECUTABLE}:{}),args:['--no-sandbox',...(process.env.ELAM_TEST_SOFTWARE_GL==='1'?['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[])]});
 await check('Server renders a readable static story and local poster before hydration',async()=>{
  const response=await fetch(origin+'/');assert.equal(response.status,200);const html=await response.text();assert.match(html,/id="jar-story"/);assert.match(html,/data-mode="still"/);assert.match(html,/heritage-pickle-1280.webp/);assert.match(html,/Small pieces/);assert.match(html,/id="pantry"/);assert.doesNotMatch(html,/jar-story__bottomline|jar-story__note/);
 });
 for(const [name,width,height,mobile] of [['desktop',1440,1000,false],['laptop',1366,768,false],['mobile',390,844,true],['small-phone',320,480,true],['landscape-phone',844,390,true]]){
  await check('Production homepage scrolling, controls and layout: '+name,async()=>{
   const ctx=await context({viewport:{width,height},isMobile:mobile,hasTouch:mobile}),page=await ctx.newPage();
   await page.goto('/');await page.locator('#jar-story').scrollIntoViewIfNeeded();await page.waitForSelector('.jar-story[data-ready="true"]',{timeout:25000});
   await cleanStory(page);
   await progress(page,.5);const middle=await state(page);visibleLayout(middle,name);assert.equal(middle.chapter,'1');
   await progress(page,.82);assert.equal((await state(page)).chapter,'2');await progress(page,.31);assert.equal((await state(page)).chapter,'1');await progress(page,.5);
   const range=page.locator('.jar-story__scrubber input');assert.equal(await range.isDisabled(),false);await range.focus();await range.press('End');await page.waitForFunction(()=>document.querySelector('.jar-story__scrubber input').value==='100');await range.press('Home');await page.waitForFunction(()=>document.querySelector('.jar-story__scrubber input').value==='0');
   const phases=[];
   // The reported crop occurs while the lid is raised and the camera starts
   // closing in. Capture those actual production frames, not just the middle.
   for(const value of [.70,.78,.84,.94,1]){
    await progress(page,value);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const phase=await state(page);visibleLayout(phase,name+' at '+value);await cleanStory(page);phases.push({value,state:phase});
    await page.screenshot({path:outputDir+'/'+name+'-p'+Math.round(value*100)+'.png'});
   }
   measurements.push({name:name+'-framing-phases',phases});await progress(page,.5);
   measurements.push({name,state:middle,scripts:await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/_next/')&&e.name.split('?')[0].endsWith('.js')).map(e=>({path:new URL(e.name).pathname,encodedBytes:e.encodedBodySize,decodedBytes:e.decodedBodySize,transferBytes:e.transferSize})))});
   await page.screenshot({path:outputDir+'/'+name+'.png'});await ctx.close();
  });
 }
 await check('System reduced motion keeps the real homepage story static and poster loaded',async()=>{
  const ctx=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'}),page=await ctx.newPage();await page.goto('/');await poster(page);assert.equal(await page.locator('#jar-story').getAttribute('data-mode'),'still');assert.equal(await page.locator('#jar-story').getAttribute('data-ready'),'false');assert.equal(await page.locator('.jar-story__scrubber').count(),0);await cleanStory(page);assert.deepEqual((await state(page)).visualChildren,['jar-story__topline','jar-story__stage']);await ctx.close();
 });
 await check('WebGL unavailable shows the poster without fallback captions or empty rows',async()=>{
  const ctx=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.addInitScript(()=>{window.__qaWebGLAttempts=0;const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){if(/^(webgl2?|experimental-webgl)$/.test(type)){window.__qaWebGLAttempts++;return null}return original.call(this,type,...args)};});
  const page=await ctx.newPage();await page.goto('/');await page.locator('#jar-story').scrollIntoViewIfNeeded();await poster(page);await page.waitForFunction(()=>window.__qaWebGLAttempts>0);await page.waitForSelector('.jar-story[data-mode="still"][data-ready="false"]');await cleanStory(page);assert.equal(await page.locator('.jar-story__scrubber').count(),0);assert.deepEqual((await state(page)).visualChildren,['jar-story__topline','jar-story__stage']);await page.screenshot({path:outputDir+'/webgl-unavailable.png'});await ctx.close();
 });
 await check('Retired saved-off toggle does not hide the story and no global motion button remains',async()=>{
  const ctx=await context();await ctx.addInitScript(origin=>{if(location.origin===origin)localStorage.setItem('elam-motion','off')},origin);const page=await ctx.newPage();await page.goto('/');await page.locator('#jar-story').scrollIntoViewIfNeeded();await page.waitForSelector('.jar-story[data-ready="true"]');assert.equal(await page.locator('html').getAttribute('data-motion'),'on');assert.equal(await page.locator('html').getAttribute('data-motion-preference'),'system');assert.equal(await page.locator('#jar-story').getAttribute('data-mode'),'scroll');assert.equal(await page.locator('.motion-toggle').count(),0);await ctx.close();
 });
 await check('No JavaScript gives a useful explanation when Next keeps streamed content hidden',async()=>{
  const ctx=await context({javaScriptEnabled:false}),page=await ctx.newPage();await page.goto('/');
  const elements=await page.locator('.jar-story__poster').evaluateAll(list=>list.map(img=>({complete:img.complete,width:img.naturalWidth,ancestors:(()=>{let el=img,items=[];while(el){const s=getComputedStyle(el),r=el.getBoundingClientRect();items.push({tag:el.tagName,class:el.className,id:el.id,hidden:el.hidden,display:s.display,visibility:s.visibility,opacity:s.opacity,rect:{top:r.top,width:r.width,height:r.height}});el=el.parentElement;}return items})()})));
  measurements.push({name:'no-js-diagnostic',elements});await page.screenshot({path:outputDir+'/no-js-fallback.png',fullPage:true});
  const streamBoundary=elements[0]?.ancestors.find(item=>/^[SB]:\d+$/.test(item.id)&&item.hidden&&item.display==='none');
  if(streamBoundary){
   assert.ok(elements[0].complete&&elements[0].width>0,'Local poster must still load');
   // The application requires JavaScript; verify its explicit fallback instead
   // of claiming that the hidden 3D story or full storefront works without it.
   assert.equal(await page.locator('.javascript-notice').isVisible(),true);
   assert.match(await page.locator('.javascript-notice').innerText(),/Enable JavaScript/);
   await ctx.close();return;
  }
  await poster(page);assert.equal(await page.locator('#jar-story').getAttribute('data-mode'),'still');assert.equal(await page.locator('.jar-story__scrubber').count(),0);await page.locator('.jar-story__topline a').click();await page.waitForURL('**/#pantry');await ctx.close();
 });
 await check('Client navigation disposes the old scene and creates a working scene on return',async()=>{
  const ctx=await context();await ctx.addInitScript(()=>{window.__jarContextLosses=0;const original=WebGL2RenderingContext.prototype.getExtension;WebGL2RenderingContext.prototype.getExtension=function(name){const value=original.call(this,name);if(name==='WEBGL_lose_context'&&value)return{loseContext(){window.__jarContextLosses++;value.loseContext()},restoreContext(){value.restoreContext()}};return value};});
  const page=await ctx.newPage();await page.goto('/');await page.locator('#jar-story').scrollIntoViewIfNeeded();await page.waitForSelector('.jar-story[data-ready="true"]');await progress(page,.5);await page.locator('.desktop-nav a[href="/story"]').click();await page.waitForURL('**/story');await page.waitForFunction(()=>window.__jarContextLosses>=1);assert.equal(await page.locator('#jar-story').count(),0);await page.locator('a.brand-home').click();await page.waitForURL(origin+'/');await page.locator('#jar-story').scrollIntoViewIfNeeded();await page.waitForSelector('.jar-story[data-ready="true"]');await progress(page,.5);await ctx.close();
 });
 await check('No uncaught page or hydration errors',async()=>assert.deepEqual(errors,[]));
}catch(error){failure=error.stack||String(error);console.error(failure);process.exitCode=1;}
finally{
 await browser?.close();await writeFile(outputDir+'/results.json',JSON.stringify({isolated:true,status:failure?'failed':results.some(r=>r.status==='blocked')?'passed-with-known-limitation':'passed',supportedChecksPassed:failure===null,allChecksPassed:failure===null&&results.every(r=>r.passed),failure,results,measurements,errors},null,2));
 if(app.exitCode===null&&app.signalCode===null){const exited=new Promise(r=>app.once('exit',r));app.kill('SIGTERM');await Promise.race([exited,wait(4000)]);if(app.exitCode===null&&app.signalCode===null){app.kill('SIGKILL');await Promise.race([exited,wait(1000)]);}}
 log.end();await fixture.close();
}
