// Production-build UI acceptance, with a disposable database and synthetic UPI.
// No live services, account, bank payment or production order is used.
import assert from 'node:assert/strict';
import {createHmac, randomBytes} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {access, mkdir, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {expect} from 'playwright/test';
import sharp from 'sharp';
import {fixtureConfig as cfg, project, startFixture} from './fixture.mjs';

const outputDir=process.env.ELAM_UI_OUTPUT_DIR || fileURLToPath(new URL('../../test-results/launch-ui/',import.meta.url));
const observe=process.argv.includes('--observe');
const selected=process.env.ELAM_UI_TEST_PATTERN ? new RegExp(process.env.ELAM_UI_TEST_PATTERN) : null;
await mkdir(outputDir,{recursive:true}); await access(project+'.next/BUILD_ID');
const fixture=await startFixture(), probe=net.createServer();
await new Promise(r=>probe.listen(0,'127.0.0.1',r));
const port=probe.address().port; await new Promise(r=>probe.close(r));
const origin='http://127.0.0.1:'+port;
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(SUPABASE|ELAM|RAZORPAY|SHOPIFY|NEXT_PUBLIC)_|^(SITE_URL|ENABLE_CHECKOUT|NODE_OPTIONS)$/.test(k)));
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',SITE_URL:origin,ENABLE_CHECKOUT:'true',SUPABASE_URL:fixture.origin,SUPABASE_PUBLISHABLE_KEY:cfg.publicKey,SUPABASE_SECRET_KEY:cfg.serviceKey,ELAM_BAG_SECRET:cfg.bagSecret,ELAM_MAINTENANCE_SECRET:cfg.maintenanceSecret,ELAM_PAYMENT_PROVIDER:'manual_upi',ELAM_MERCHANT_UPI_ID:'fixture-only@invalid',ELAM_UPI_PAYEE_NAME:'Isolated Fixture Only',RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',RAZORPAY_WEBHOOK_SECRET:'',ELAM_QA_FIXTURE_ORIGIN:fixture.origin});
const log=createWriteStream(outputDir+'/next.log');
const app=spawn(process.execPath,['--import',project+'tests/integration/fetch-hook.mjs',project+'node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{cwd:project,env,stdio:['ignore','pipe','pipe']});
app.stdout.pipe(log);app.stderr.pipe(log);
const results=[],errors=[],measurements=[];
let browser,failure;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=40000){const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await wait(60)}throw Error('Timed out awaiting isolated fixture');}
async function check(name,run){if(selected&&!selected.test(name))return;const start=Date.now();try{await run();results.push({name,passed:true,ms:Date.now()-start});console.log('PASS '+name)}catch(e){results.push({name,passed:false,error:e.stack||String(e),ms:Date.now()-start});console.error('FAIL '+name);throw e}}
async function context(options={}){
 const ctx=await browser.newContext({baseURL:origin,viewport:{width:1440,height:1000},reducedMotion:'reduce',...options});
 ctx.setDefaultTimeout(10000);ctx.setDefaultNavigationTimeout(20000);
 await ctx.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());
 ctx.on('page',page=>{page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(/hydration|hydrated.*didn.t match/i.test(m.text()))errors.push(m.text())})});
 return ctx;
}
async function seedBag(ctx){const body=Buffer.from(JSON.stringify([{pack:cfg.pack,quantity:1}])).toString('base64url');await ctx.addCookies([{name:'elam_bag',value:body+'.'+createHmac('sha256',cfg.bagSecret).update(body).digest('base64url'),url:origin,httpOnly:true,sameSite:'Lax'}]);}
async function inspectLayout(page,label){
 const state=await page.evaluate(()=>{
  const width=document.documentElement.clientWidth;
  const visible=el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&r.width>0&&r.height>0};
  const outside=[...document.querySelectorAll('main h1,main h2,main input,main select,main textarea,main button,main form,main .admin-card,main .cart-line,main .cart-summary')].filter(visible).map(el=>({tag:el.tagName,text:(el.textContent||el.getAttribute('name')||'').trim().slice(0,80),left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right})).filter(el=>el.left< -1||el.right>width+1);
  return {viewport:width,scrollWidth:document.documentElement.scrollWidth,outside};
 });
 measurements.push({label,...state});
 assert.ok(state.scrollWidth<=state.viewport+1,label+' has horizontal page overflow: '+JSON.stringify(state));
 assert.deepEqual(state.outside,[],label+' has clipped form or heading controls');
}
async function login(ctx){const page=await ctx.newPage();await page.goto('/admin/login');await page.getByLabel('Email address').fill('fixture@example.invalid');await page.getByLabel('Password',{exact:true}).fill('fixture-password-123');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(origin+'/admin');await expect(page.getByRole('heading',{name:'Your pantry.',exact:true})).toBeVisible();return page;}
const publicRoutes=['/','/shop','/pickles/fixture-pickle','/cart','/checkout','/story','/gallery','/reviews','/reviews/write','/delivery','/faq','/contact','/policies/privacy','/policies/returns','/policies/terms','/policies/business'];
const adminRoutes=['/admin','/admin?tab=business','/admin?tab=activity','/admin/products/new','/admin/products/'+cfg.product,'/admin/orders','/admin/delivery','/admin/community','/admin/community?tab=reviews','/admin/community?tab=invites'];
let ticket,orderId;
try{
 await until(async()=>{if(app.exitCode!==null)throw Error('Next exited during startup');try{return(await fetch(origin+'/version')).ok}catch{return false}});
 browser=await chromium.launch({...(process.env.ELAM_TEST_BROWSER_EXECUTABLE?{executablePath:process.env.ELAM_TEST_BROWSER_EXECUTABLE}:{}),headless:true,args:['--no-sandbox']});
 for(const width of [1440,390,320])await check('Public page layout and navigation at '+width+'px',async()=>{
  const ctx=await context({viewport:{width,height:width===1440?1000:844},...(width<500?{isMobile:true,hasTouch:true}:{})});await seedBag(ctx);const page=await ctx.newPage();
  for(const path of publicRoutes){const response=await page.goto(path);assert.equal(response.status(),200,path);await expect(page.locator('main h1').first()).toBeVisible();await inspectLayout(page,path+' '+width);if(path==='/checkout'){const panels=await page.locator('main .panel').evaluateAll(list=>list.map(el=>({top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom})));const gap=panels[1].top-panels[0].bottom;measurements.push({label:'checkout-panel-gap '+width,gap});if(!observe)assert.ok(gap>=16,'Separate checkout cards need a visible gap');}if(['/', '/shop','/pickles/fixture-pickle','/cart','/checkout'].includes(path))await page.screenshot({path:outputDir+'/'+width+'-'+(path==='/'?'home':path.split('/').at(-1))+'.png',fullPage:true});}
  await page.goto('/shop');await page.getByRole('searchbox',{name:'Search varieties'}).fill('no matching fixture');await expect(page.getByRole('heading',{name:'No matching jars.'})).toBeVisible();await page.getByRole('button',{name:'Clear filters'}).click();await expect(page.locator('.product-grid')).toBeVisible();
  await page.goto('/cart');await page.getByRole('button',{name:'Remove',exact:true}).click();await expect(page.getByRole('heading',{name:'Your bag is empty.',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Visit the pantry',exact:true})).toBeVisible();
  await page.goto('/missing-fixture-page');await expect(page.getByRole('heading',{name:/couldn.t find|not found|page/i}).first()).toBeVisible();await inspectLayout(page,'not-found '+width);
  await ctx.close();
 });
 await check('Desktop pointer and mobile touch cart edits reach a manual payment and tracking page',async()=>{
  const ctx=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await ctx.newPage();
  await page.goto('/pickles/fixture-pickle');await page.getByRole('button',{name:'Increase quantity'}).tap();await expect(page.getByRole('spinbutton',{name:'Quantity',exact:true})).toHaveValue('2');await page.getByRole('button',{name:'Add to bag',exact:true}).tap();await page.waitForURL('**/cart');
  const qty=page.locator('input[name="quantity"]');await qty.fill('3');await page.getByRole('button',{name:'Update',exact:true}).tap();await expect(page.locator('.cart-summary')).toContainText('₹240');
  await qty.fill('1');await page.getByRole('button',{name:'Update',exact:true}).tap();await expect(page.locator('.cart-summary')).toContainText('₹80');await page.getByRole('link',{name:'Continue to delivery'}).tap();await page.waitForURL('**/checkout');
  for(const [name,value] of Object.entries({name:'UI Fixture Customer',phone:'9876500401',email:'ui@example.invalid',address1:'Fixture House, Test Lane',city:'Kodur',pin:'676504'}))await page.locator('[name="'+name+'"]').fill(value);
  await page.getByRole('button',{name:'Check delivery and total',exact:true}).tap();await page.getByRole('button',{name:'Place order and continue to payment',exact:true}).tap();await page.waitForURL('**/pay/**');
  ticket=new URL(page.url()).pathname.split('/').at(-1);orderId=(await fixture.db.query('select id from public.elam_upi_orders where ticket=$1',[ticket])).rows[0].id;
  await expect(page.getByRole('link',{name:'Pay with a UPI app'})).toBeVisible();await expect(page.getByText(/This order uses manual UPI verification/)).toBeVisible();assert.equal(await page.getByRole('button',{name:'Pay securely with Razorpay'}).count(),0);
  await page.getByRole('button',{name:'Check payment status',exact:true}).tap();await expect(page.locator('.feedback')).toContainText('bank credit');
  for(const width of [390,320,1440]){await page.setViewportSize({width,height:width===1440?1000:844});await inspectLayout(page,'manual-payment '+width);await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:outputDir+'/'+width+'-manual-payment.png',fullPage:true});await page.goto('/track/'+ticket);await expect(page.locator('main h1')).toBeVisible();await inspectLayout(page,'pending-tracking '+width);await page.goto('/pay/'+ticket)}
  await ctx.close();
 });
 await check('Administrator routes and expanded forms fit desktop and narrow phones',async()=>{
  const ctx=await context(),page=await login(ctx);
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:width===1440?1000:844});
   for(const path of [...adminRoutes,'/admin/orders/'+orderId]){const response=await page.goto(path);assert.equal(response.status(),200,path);await expect(page.locator('main h1').first()).toBeVisible();await inspectLayout(page,path+' '+width);if(path==='/admin?tab=business'){await page.getByText('Optional shop details — add these later',{exact:true}).click();await inspectLayout(page,'expanded-business '+width)}if(width===320&&path==='/admin/products/'+cfg.product){const columns=await page.locator('.choice-grid').first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);measurements.push({label:'narrow-admin-choice-columns',columns});if(!observe)assert.equal(columns,1,'Narrow choice tiles should wrap as full rows');}if(path==='/admin/products/'+cfg.product||path==='/admin?tab=business'||path==='/admin/orders/'+orderId)await page.screenshot({path:outputDir+'/'+width+'-'+(path.includes('products')?'admin-product':path.includes('orders/')?'admin-order':'admin-business')+'.png',fullPage:true});}
  }
  await ctx.close();
 });
 await check('Slow ordinary form saves freeze submitted fields and errors restore editability',async()=>{
  const ctx=await context(),page=await login(ctx);await page.goto('/admin?tab=business');await page.getByText('Optional shop details — add these later',{exact:true}).click();
  const input=page.locator('[name="footerCredit"]');await input.fill('Fixture saved credit');let release;const gate=new Promise(r=>release=r);let started;const sent=new Promise(r=>started=r);
  await page.route('**/api/manage/business',async route=>{started();await gate;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,message:'Fixture temporary save failure'})})});
  await page.getByRole('button',{name:'Save optional shop details'}).click();await sent;await expect(page.getByRole('button',{name:'Saving…',exact:true})).toHaveCount(3);
  const disabled=await input.isDisabled();measurements.push({label:'ordinary-form-busy-lock',disabled});if(!observe)assert.equal(disabled,true,'Submitting a form must freeze its captured field values');
  release();await expect(page.getByText('Fixture temporary save failure',{exact:true})).toBeVisible();await expect(input).toBeEnabled();await expect(input).toHaveValue('Fixture saved credit');await ctx.close();
 });
 await check('Product photograph prepares smaller bytes, locks fields while uploading and recovers from failure',async()=>{
  const ctx=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await login(ctx);await page.goto('/admin/products/'+cfg.product);
  const photo=await sharp(randomBytes(2048*2048*3),{raw:{width:2048,height:2048,channels:3}}).png().toBuffer();assert.ok(photo.length>3*1024*1024);
  await page.locator('[name="image"]').setInputFiles({name:'fixture-large-photo.png',mimeType:'image/png',buffer:photo});const form=page.locator('form[action="/api/pantry/admin/photo"]');await form.locator('[name="alt"]').fill('Fixture product upload');
  let release;const gate=new Promise(r=>release=r);let started;const sent=new Promise(r=>started=r);let prepared;
  await page.route('**/api/pantry/admin/photo',async route=>{const req=route.request();const data=await new Request(origin+'/fixture',{method:'POST',headers:req.headers(),body:req.postDataBuffer()}).formData();const file=data.get('image');prepared={size:file.size,type:file.type,alt:data.get('alt'),dimensions:await sharp(Buffer.from(await file.arrayBuffer())).metadata()};started();await gate;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,message:'Fixture temporary upload failure'})})});
  await form.getByRole('button',{name:'Upload photo',exact:true}).tap();await sent;await expect(form.locator('[name="alt"]')).toBeDisabled();assert.ok(prepared.size<3*1024*1024);assert.ok(prepared.size<photo.length);assert.equal(prepared.alt,'Fixture product upload');measurements.push({label:'compressed-photo',originalBytes:photo.length,...prepared});release();await expect(page.getByText('Fixture temporary upload failure')).toBeVisible();await expect(form.locator('[name="alt"]')).toBeEnabled();await ctx.close();
 });
 await check('Manual bank verification in admin updates the customer status without a second payment',async()=>{
  const ctx=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await login(ctx);await page.goto('/admin/orders/'+orderId);await page.getByLabel('Bank transaction reference').fill('FIXTURE-UI-0001');await page.getByLabel(/I checked the credit in our receiving business bank account/).check();await page.getByRole('button',{name:'Confirm received payment',exact:true}).tap();await expect(page.getByText('Payment: paid',{exact:false})).toBeVisible();
  await page.goto('/pay/'+ticket);await expect(page.getByRole('heading',{name:'Payment confirmed.',exact:true})).toBeVisible();await page.getByRole('link',{name:'See order updates',exact:true}).tap();await page.waitForURL('**/track/**');await expect(page.locator('main')).toContainText('Payment');await inspectLayout(page,'paid-tracking mobile');await page.screenshot({path:outputDir+'/390-paid-tracking.png',fullPage:true});await ctx.close();
 });
 await check('No JavaScript renders a clear fallback instead of only an endless loading state',async()=>{
  const ctx=await context({javaScriptEnabled:false,viewport:{width:390,height:844}}),page=await ctx.newPage();await page.goto('/');const text=await page.locator('body').innerText();const hidden=await page.locator('div[hidden][id^="S:"]').count();measurements.push({label:'no-javascript',visibleText:text,hiddenStreamBoundaries:hidden});await page.screenshot({path:outputDir+'/390-no-javascript.png',fullPage:true});if(!observe)assert.match(text,/enable javascript|javascript.*(?:enabled|turned on)|turn on javascript/i);await ctx.close();
 });
 await check('No uncaught browser exception or hydration mismatch',async()=>assert.deepEqual(errors,[]));
}catch(e){failure=e.stack||String(e);console.error(failure);process.exitCode=1}
finally{await browser?.close();await writeFile(outputDir+'/results.json',JSON.stringify({isolated:true,observe,passed:!failure,failure,results,measurements,errors},null,2));if(app.exitCode===null){app.kill('SIGTERM');await Promise.race([new Promise(r=>app.once('exit',r)),wait(4000)]);if(app.exitCode===null)app.kill('SIGKILL')}log.end();await fixture.close()}
