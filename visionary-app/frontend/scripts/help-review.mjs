import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';
import { HELP_TOPICS } from '../src/data/helpTopics.js';

const origin = process.env.REVIEW_URL || 'http://localhost:4173';
const engine = process.env.REVIEW_BROWSER || 'chromium';
const type = {chromium, firefox, webkit}[engine];
assert.ok(type);
const browser = await type.launch(engine === 'chromium' && process.platform === 'win32' ? {channel:'msedge'} : {});
const errors = [];
try {
  for (const [width,height] of [[320,667],[360,740],[390,844],[430,932],[768,1024],[844,390],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440]]) {
    const page = await browser.newPage({viewport:{width,height},hasTouch:width <= 430,reducedMotion:'reduce'});
    try {
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(new URL('/help',origin).href);
      const main = page.getByRole('main'), search = main.getByRole('searchbox');
      const title = main.getByRole('heading',{name:'How can we help?'});
      await title.waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await title.evaluate(e => parseFloat(getComputedStyle(e).fontSize) >= 40));
      const shortcuts = main.getByRole('navigation',{name:'Common help tasks'});
      assert.equal(await shortcuts.getByRole('link').count(),3);
      await search.fill('forgot my password');
      await search.press('Enter');
      const results = main.getByRole('heading',{name:'Search results'});
      assert.ok(await results.evaluate(e=>e===document.activeElement));
      assert.match(await main.getByRole('status').innerText(),/^1 answer$/);
      const answer = main.locator('summary').first();
      await answer.focus(); await page.keyboard.press('Enter');
      const reset = main.getByRole('link',{name:'Reset your password'});
      assert.equal(await reset.getAttribute('href'),'/forgot-password');
      await reset.click();
      await page.waitForURL('**/forgot-password');
      await page.goBack();
      await results.waitFor();
      assert.equal(await search.inputValue(),'forgot my password');
      assert.ok(!page.url().includes('password'));
      await main.getByRole('button',{name:'Clear search'}).click();
      assert.ok(await search.evaluate(e=>e===document.activeElement));
      await search.fill('zzx-absent');
      assert.match(await main.getByRole('status').innerText(),/No matching answers/);
      await main.getByRole('button',{name:'Browse all topics'}).click();
      await main.getByRole('link',{name:'Accounts and sign-in'}).click();
      await page.waitForURL('**/help?topic=account#help-articles');
      await page.reload();
      const accountHeading = main.getByRole('heading',{name:'Accounts and sign-in',exact:true});
      await accountHeading.waitFor();
      assert.equal(await main.locator('summary').count(),HELP_TOPICS.find(topic => topic.id === 'account').articles.length);
      await main.locator('summary').first().click();
      for (const scale of ['100%','200%']) {
        await page.evaluate(s=>document.documentElement.style.fontSize=s,scale);
        const bad = await main.locator('h1,h2,h3,summary,a,details[open] > p,input').evaluateAll(nodes=>nodes.filter(n=>{
          if (!n.getClientRects().length || getComputedStyle(n).visibility!=='visible' || (n.closest('details:not([open])') && n.tagName!=='SUMMARY')) return false;
          const r=n.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(n);
          return [r,...range.getClientRects()].some(x=>x.width>0&&(x.left < -1 || x.right>document.documentElement.clientWidth+1));
        }).map(n=>n.textContent.trim()));
        assert.deepEqual(bad,[],width+'px at '+scale);
      }
      await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
      await main.getByRole('link',{name:'All topics'}).click();
      await page.goBack(); await accountHeading.waitFor();
      if (width===390 || width===1440) {
        for (const topic of HELP_TOPICS) {
          await main.getByRole('link',{name:'All topics'}).click();
          await main.getByRole('link',{name:topic.label,exact:true}).click();
          await page.waitForURL('**/help?topic='+topic.id+'#help-articles');
          await main.getByRole('heading',{name:topic.label,level:2,exact:true}).waitFor();
          assert.equal(await main.locator('summary').count(),topic.articles.length);
          for (const article of topic.articles) {
            const details=main.locator('details').filter({has:page.getByText(article.q,{exact:true})});
            await details.locator('summary').click();
            assert.equal(await details.getByRole('link').getAttribute('href'),article.to);
            assert.match(await details.locator('p').innerText(),/\S/);
          }
        }
        assert.equal(await main.getByRole('link',{name:'safety@visionary.org.in'}).getAttribute('href'),'mailto:safety@visionary.org.in');
        await search.fill('cancel');
        await main.locator('summary').first().click();
        await main.getByRole('link',{name:'Open Plans & payments'}).click();
        await page.waitForURL('**/login?**');
        assert.equal(new URL(page.url()).searchParams.get('returnTo'),'/dashboard/subscription');
      }
      console.log('PASS',engine,width+'×'+height,'keyboard, topic navigation, default and 200%');
    } finally {await page.close();}
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
