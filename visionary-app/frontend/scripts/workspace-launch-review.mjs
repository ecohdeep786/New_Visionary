// Exercise the actual pre-React HTML while withholding the application entry.
// No listeners, Firebase calls, session data or external network are needed.
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {clientEntry} from './worktree-rendering.mjs';

const out='artifacts/student-guidance';
await mkdir(out,{recursive:true});
const template=await readFile('index.html','utf8');
const mark=await readFile('src/components/VisionaryLogo.jsx','utf8');
assert.ok(template.includes(mark.match(/<path d="([^"]+)"/)[1]));
const browser=await chromium.launch({channel:'msedge',headless:true,timeout:90000});
try {
  const page=await browser.newPage();
  page.setDefaultTimeout(35000);
  await page.clock.install();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const origin='http://student.localhost:5197';
  await page.route('**/*',async route=>{
    const {pathname}=new URL(route.request().url());
    if (pathname.startsWith('/dashboard/')) return route.fulfill({
      contentType:'text/html', body:clientEntry(template,pathname),
    });
    if (/^\/fonts\/GoogleSansFlex-(Semibold|Regular)\.woff2$/.test(pathname)) return route.fulfill({
      contentType:'font/woff2', body:await readFile('public'+pathname),
    });
    return route.fulfill({contentType:'text/javascript',body:''});
  });
  for (const [name,width,height,colorScheme,reducedMotion] of [
    ['desktop',1440,900,'light','no-preference'],['tablet',820,1024,'dark','no-preference'],['mobile',390,844,'light','reduce'],
  ]) {
    await page.setViewportSize({width,height});
    await page.emulateMedia({colorScheme,reducedMotion});
    await page.goto(origin+'/dashboard/practice?draft=private');
    await page.evaluate(()=>document.fonts.ready);
    await page.getByText('Opening Practice…',{exact:true}).waitFor();
    const brand=page.locator('.launch-brand');
    const bounds=await brand.boundingBox();
    assert.ok(Math.abs(bounds.x+bounds.width/2-width/2)<2);
    assert.equal(await page.locator('main').count(),1);
    assert.equal(await page.getByRole('heading',{name:'Practice'}).count(),1);
    assert.equal(await page.locator('main').evaluate(el=>el.textContent.includes('private')),false);
    assert.equal(await page.locator('main p').evaluate(p=>getComputedStyle(p,'::before').animationName),reducedMotion==='reduce'?'none':'launch-spin');
    await page.screenshot({path:out+'/splash-'+name+'.png'});
    if(name==='mobile'){
      await page.clock.fastForward(12500);
      await page.getByRole('button',{name:'Try again'}).waitFor();
      await page.screenshot({path:out+'/splash-slow.png'});
      await page.getByRole('button',{name:'Try again'}).click();
      await page.getByText('Opening Practice…',{exact:true}).waitFor();
    }
    await page.evaluate(()=>document.body.classList.remove('v-cloak'));
    assert.equal(await brand.isVisible(),true);
    await page.evaluate(()=>document.getElementById('root').appendChild(document.createElement('section')));
    await brand.waitFor({state:'detached'});
    console.log('PASS',name,colorScheme,reducedMotion);
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
