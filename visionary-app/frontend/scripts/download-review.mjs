import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';

const origin = process.env.REVIEW_URL || 'http://localhost:4173';
const engine = process.env.REVIEW_BROWSER || 'chromium';
const type = {chromium, firefox, webkit}[engine];
assert.ok(type);
const browser = await type.launch(engine === 'chromium' && process.platform === 'win32' ? {channel:'msedge'} : {});
const route = new URL('/download',origin).href;
const ids = ['ios','android','windows','mac','linux'];
const errors = [];
try {
  for (const [width,height] of [[320,667],[360,740],[390,844],[430,932],[768,1024],[844,390],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:width <= 430,reducedMotion:'reduce'});
    try {
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(route+'#ios');
      const main=page.getByRole('main'), title=main.getByRole('heading',{level:1});
      await title.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await title.innerText(),'Use Visionary on the web.');
      assert.ok(await title.evaluate(h=>parseFloat(getComputedStyle(h).fontSize)>=40));
      await page.waitForFunction(()=>document.activeElement===document.getElementById('ios') && document.getElementById('ios').closest('details').open);
      assert.equal(await main.getByRole('link',{name:'Create a free account'}).getAttribute('href'),'/register');
      assert.equal(await main.getByRole('link',{name:'Sign in',exact:true}).getAttribute('href'),'/login');
      const count = await main.locator('details').count();
      assert.equal(count,5);
      for (const id of ids) {
        const summary=main.locator('#'+id), details=summary.locator('..');
        if (!(await details.evaluate(e=>e.open))) {await summary.focus();await page.keyboard.press('Enter');}
        assert.match(await details.locator('p').innerText(),/in development/);
      }
      const draft=new URL(await main.getByRole('link',{name:'Prepare an email'}).getAttribute('href'));
      assert.equal(draft.protocol,'mailto:');
      assert.equal(draft.pathname,'hello@visionary.org.in');
      assert.equal(draft.searchParams.get('subject'),'Visionary native app launch request');
      assert.match(draft.searchParams.get('body'),/Device:/);
      assert.match(draft.searchParams.get('body'),/reply address/);
      assert.equal(await main.locator('a[download],a[href*="apps.apple.com"],a[href*="play.google.com"]').count(),0);
      for (const scale of ['100%','200%']) {
        await page.evaluate(size=>document.documentElement.style.fontSize=size,scale);
        const clipped=await main.locator('h1,h2,h3,p,summary,a').evaluateAll(els=>els.filter(el=>{
          if(!el.getClientRects().length) return false;
          const range=document.createRange();range.selectNodeContents(el);
          return [...range.getClientRects()].some(r=>r.width>0&&(r.left < -1 || r.right > document.documentElement.clientWidth+1));
        }).map(el=>el.textContent.trim()));
        assert.deepEqual(clipped,[],width+'px '+scale);
      }
      if ([390,1440].includes(width)) {
        await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
        for (const id of ['web','platforms',...ids]) {
          await page.goto(route+'#'+id);
          const target=main.locator('#'+id);
          await page.waitForFunction(id=>{
            const t=document.getElementById(id),r=t?.getBoundingClientRect();
            return r && r.top>=35 && r.top<innerHeight && (t.tagName!=='SUMMARY'||(t.closest('details').open && t===document.activeElement));
          },id);
          if(id==='mac'){await page.reload();await target.locator('..').locator('p').waitFor({state:'visible'});}
        }
        await main.getByRole('link',{name:'Get device help'}).click();
        await page.waitForURL('**/help?topic=devices#help-articles');
        await page.getByRole('heading',{name:'Apps and devices',level:2}).waitFor();
        await page.goBack();
        await main.getByRole('link',{name:'See how Visionary works'}).click();
        await page.waitForURL('**/how-it-works');
        await page.getByRole('heading',{level:1}).first().waitFor();
      }
      if(width===1440) {
        await page.goto(new URL('/help',origin).href);
        await page.locator('a[aria-controls="mega-download"]').hover();
        const link=page.locator('#mega-download a[href="/download#windows"]');
        await link.waitFor(); await link.click();
        await page.waitForURL(route+'#windows');
        await page.waitForFunction(()=>document.getElementById('windows')?.closest('details').open && document.activeElement===document.getElementById('windows'));
      }
      console.log('PASS',engine,width+'×'+height,'device status, keyboard, default and enlarged text');
    } finally {await page.close();}
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
