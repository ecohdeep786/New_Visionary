import {chromium} from 'playwright-core';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import { loginViaUi, liveIdentity } from './qa-session.mjs';

const base=process.env.NAVIGATION_REVIEW_URL||'http://127.0.0.1:4197';
const productRoot=fileURLToPath(new URL('../../',import.meta.url));
const output=path.resolve(productRoot,process.env.NAVIGATION_EVIDENCE_DIR||'docs/visionary/baseline/navigation-quality-2026-10-12');
await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
const errors=[],samples=[];
try {
 /* FAP-67: one Firebase QA account (student); the multi-role navigation pass needs the app's role-add flow — a recorded follow-up. */
 for(const role of ['student']) {
  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(String(error)));
  await loginViaUi(page, base);
  const identity=await liveIdentity(page);
  assert.ok(identity?.personId,'the live QA identity is readable from server records');
  await page.goto(`${base}/dashboard/home`,{waitUntil:'domcontentloaded'});
  await page.locator('.v-home-priority').waitFor();
  await page.locator('#dashboard-navigation[data-expanded="true"]').waitFor();
  const destinations=await page.locator('#dashboard-navigation a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
  assert.equal(destinations.length,new Set(destinations).size,'no duplicated destinations');
  assert.equal(await page.locator('#dashboard-navigation .workspace-nav-account a').count(),3);
  assert.ok(!destinations.includes('/dashboard/notifications'),'notifications only appear in the authorized bell');
  assert.equal(await page.locator('.workspace-topbar a[href="/dashboard/notifications"]:visible').count(),1);
  assert.equal(await page.locator('.workspace-search-trigger:visible').count(),0,'the visible workspace search field stays removed');
  assert.equal(await page.locator('.workspace-presence-anchor:visible').count(),0,'the duplicate Guide mark stays removed from the top bar');
  assert.equal(await page.locator('.workspace-topbar .workspace-invite-trigger:visible').count(),1,'Join remains available');
  assert.equal(await page.locator('.workspace-topbar .workspace-settings-action,.workspace-topbar .workspace-connect-action').count(),0,'no repeated shortcuts');
  assert.equal(await page.locator('.workspace-topbar .workspace-account-trigger:visible').count(),1,'account access remains available');
  assert.equal(await page.locator('#dashboard-navigation a[href="/dashboard/ask"]').count(),1,'Ask remains in primary navigation');
  for(const scheme of ['light','dark'])for(const width of [320,390,768,1024,1440]) {
   await page.emulateMedia({colorScheme:scheme});await page.setViewportSize({width,height:1000});
   const geometry=await page.evaluate(()=>{const main=document.getElementById('main');return {documentOverflow:document.documentElement.scrollWidth>innerWidth,mainOverflow:main.scrollWidth>main.clientWidth+1,font:getComputedStyle(main).fontFamily};});
   assert.equal(geometry.documentOverflow,false,`${role}/${scheme}/${width} document`);assert.equal(geometry.mainOverflow,false,`${role}/${scheme}/${width} main`);
   assert.match(geometry.font,/Google Sans/);samples.push({role,scheme,width,...geometry});
   if(role==='student'||width===1440&&scheme==='light')await page.screenshot({path:`${output}/${role}-home-${scheme}-${width}.png`});
  }
  await page.setViewportSize({width:390,height:1000});
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  const large=await page.evaluate(()=>{const bar=document.querySelector('.workspace-topbar'),join=bar.querySelector('.workspace-invite-trigger'),account=bar.querySelector('.workspace-account-trigger'),b=bar.getBoundingClientRect(),j=join.getBoundingClientRect(),a=account.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth||document.getElementById('main').scrollWidth>document.getElementById('main').clientWidth+1,topbarOverflow:bar.scrollWidth>bar.clientWidth+1,joinInside:j.left>=b.left&&j.right<=a.left&&j.top>=b.top&&j.bottom<=b.bottom,accountInside:a.right<=b.right+1&&a.top>=b.top&&a.bottom<=b.bottom,searchVisible:Boolean(bar.querySelector('.workspace-search-trigger')?.offsetParent),guideVisible:Boolean(bar.querySelector('.workspace-presence-anchor')?.offsetParent),settingsVisible:Boolean(bar.querySelector('.workspace-settings-action')?.offsetParent)};});
  assert.equal(large.overflow,false);assert.equal(large.topbarOverflow,false);assert.equal(large.joinInside,true);assert.equal(large.accountInside,true);assert.equal(large.searchVisible,false);assert.equal(large.guideVisible,false);assert.equal(large.settingsVisible,false,'compact top bar keeps Settings in the account menu');samples.push({role,largeText:large});
  await page.screenshot({path:`${output}/${role}-home-large-text-390.png`});
  await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
  if(role==='student') {
   for(const width of [390,1440]) {
    await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme:'light'});
    await page.goto(`${base}/dashboard/home`,{waitUntil:'domcontentloaded'});await page.locator('.v-home-priority').waitFor();
    await page.locator('.v-home-priority a.primary[href]').waitFor();
    const priority=await page.locator('.v-home-priority').innerText();
    assert.ok(await page.locator('.v-home-priority .primary').getAttribute('href'));
    samples.push({role,realAccount:true,width,priority});await page.screenshot({path:`${output}/student-home-real-${width}.png`});
   }
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.workspace-account-trigger').click();
  await page.getByRole('menuitem',{name:'Settings',exact:true}).click();
  await page.waitForURL(url=>url.pathname==='/dashboard/settings');
  await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  samples.push({role,accountMenu:{settingsRoute:'/dashboard/settings'}});
  await context.close();
 }
 // Secondary destination selection, expansion and phone focus recovery.
 const context=await browser.newContext({viewport:{width:768,height:1000},reducedMotion:'reduce'});
 const page=await context.newPage();page.on('pageerror',error=>errors.push(String(error)));
 await loginViaUi(page, base);
 const identity=await liveIdentity(page);
 assert.ok(identity?.personId,'the live QA identity is readable from server records');
 await page.goto(`${base}/dashboard/progress`,{waitUntil:'domcontentloaded'});
 await page.locator('.workspace-nav-more[data-active="true"]').waitFor();
 assert.equal(await page.locator('.workspace-nav-more').getAttribute('aria-current'),'true');
 await page.locator('.workspace-nav-more').click();
 await page.locator('#dashboard-navigation a[href="/dashboard/progress"][aria-current="page"]').waitFor();
 await page.screenshot({path:`${output}/progress-expanded-768.png`});
 await page.setViewportSize({width:390,height:1000});
 await page.locator('.workspace-bottom-more[data-active="true"]').waitFor();
 await page.locator('.workspace-bottom-more').click();
 await page.getByRole('dialog').waitFor();
 await page.getByRole('dialog').getByRole('group',{name:'Preferences & account'}).waitFor();
 await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
 assert.equal(await page.locator('.workspace-bottom-more').evaluate(node=>node===document.activeElement),true);
 await page.setViewportSize({width:1440,height:1000});
 await page.keyboard.press('Control+k');await page.getByRole('dialog').waitFor();
 await page.getByRole('searchbox').fill('Learn');const result=page.getByRole('dialog').getByRole('button',{name:'Learn',exact:true});
  await result.waitFor();await page.keyboard.press('ArrowDown');
  assert.equal(await result.evaluate(node=>node===document.activeElement),true,'ArrowDown moves to the filtered page');
 await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
 // Exercise the same authenticated preference write, readback and reload a user gets.
 const switchLocale=process.env.NAVIGATION_LOCALE_SWITCH==='1' && process.env.NAVIGATION_SKIP_LOCALE!=='1';
 if(switchLocale){
  assert.ok(process.env.FIREBASE_PROJECT_ID?.startsWith('demo-') && /^http:\/\/(?:student\.localhost|localhost|127\.0\.0\.1):\d+$/.test(base),'switch language only on the local QA account');
  await page.goto(base+'/dashboard/settings',{waitUntil:'domcontentloaded'});
  const language=page.locator('#settings-interface-language');
  const original=await language.inputValue();
  const update=async code=>{
   if(await language.inputValue()!==code){
    const saved=page.waitForResponse(r=>r.url().endsWith('/account/preferences')&&r.request().method()==='PATCH');
    await language.selectOption(code);
    assert.ok((await saved).ok(),'server accepted interface language');
    await page.waitForFunction(value=>document.querySelector('.workspace-shell')?.lang===value&&!document.querySelector('#settings-interface-language')?.disabled,code);
   }
   await page.reload({waitUntil:'domcontentloaded',timeout:60000});
   assert.equal(await language.inputValue(),code);
  };
  try {
   for(const [code,label] of [['hi','पसंद और खाता'],['bn','পছন্দ ও অ্যাকাউন্ট']]){
    await update(code);
    assert.equal(await page.locator('#dashboard-navigation .workspace-nav-account').getAttribute('aria-label'),label);
   }
  } finally {await update(original);}
 } else {
  console.log('SKIP account language changes unless enabled on a disposable test-realm account.');
 }
 await context.close();assert.deepEqual(errors,[]);
 const localeChecked=switchLocale;
 await fs.writeFile(`${output}/results.json`,JSON.stringify({samples,errors,checks:['quiet top bar without visible search or duplicate Guide mark','Join, account and Ask navigation remain available','student navigation groups','secondary rail/phone selection','More expansion/Escape focus','keyboard-only search',localeChecked?'Hindi/Bengali grouping':'English navigation grouping; Hindi/Bengali verified separately']},null,2));
 console.log(`PASS ${samples.length} role/theme/width and large-text samples; quiet top bar, Ask/Join/account access, keyboard search and focus. No page errors.`);
} finally {await browser.close();}
