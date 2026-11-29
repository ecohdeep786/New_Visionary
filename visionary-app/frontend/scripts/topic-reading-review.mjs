import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';

// Run against the built application. The isolated context intercepts all API calls.
const origin = new URL(process.env.DASHBOARD_REVIEW_ORIGIN || 'http://127.0.0.1:4173').origin;
const browser = await chromium.launch({channel:process.platform === 'win32' ? 'msedge' : 'chromium'});
try {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  const page = await context.newPage();
  const holder = {id:'fixture_reader',email:'review@example.test',identity:'student',age_band:'adult',
    auth_source:'firebase',onboarding_complete:true,getting_started_complete:true,preferred_language:'English',
    workspace_features:{published_library:true}};
  const workspace = {id:'workspace_fixture',name:'Reading',role:'OWNER',isPersonal:true};
  const publication = {sourceId:'fixture-edition',revision:'f'.repeat(64),provider:'Fixture publisher',
    edition:'Test edition',version:'1',language:'bn'};
  const kinds = ['stage','board','source','subject','book','chapter','topic'];
  const trail = kinds.map(kind => ({id:'id-'+kind,kind,title:kind==='chapter' ? 'পরীক্ষার অধ্যায়' : 'Test '+kind}));
  const pin = createHash('sha256').update(JSON.stringify(['id-book',publication.sourceId,publication.revision,
    publication.provider,publication.edition,publication.language])).digest('hex');
  const next = 'a'.repeat(64)+'.'+'b'.repeat(64);
  const passage = {id:'1'.repeat(64),title:'পরীক্ষার ধারণা',contentType:'text/markdown',sourceVersion:'1',
    language:'bn',section:'পরীক্ষার অংশ',text:'# পরীক্ষার অংশ\n\n'+'এটি শুধুই পরীক্ষার জন্য। '.repeat(800)};
  let status = 200;
  let holdRead;
  const writes = [];
  await context.route('**/*',async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (route.request().method() !== 'GET') writes.push(url.pathname);
    if (url.pathname === '/api/account/learning/library') {
      if (holdRead) await holdRead;
      if (status !== 200) return route.fulfill({status,json:{message:'Unavailable'}});
      return route.fulfill({json:{version:1,uid:holder.id,workspaceId:workspace.id,locale:'en',node:'id-topic',after:null,
        trail,items:[],publication,reading:{after:null,next,passage},nextCursor:null}});
    }
    const replies = {'/api/auth/me':holder,'/api/overview/workspaces':{items:[workspace],hasMore:false,nextCursor:null}};
    return route.fulfill({status:replies[url.pathname]?200:503,json:replies[url.pathname] || {message:'Unavailable'}});
  });
  await page.goto(origin+'/dashboard/learn/sources?node=id-topic&edition='+pin);
  const article = page.locator('.library-passage');
  const onward = page.getByRole('link',{name:'Next passage'});
  await article.getByRole('heading',{name:'পরীক্ষার অংশ'}).waitFor();
  assert.equal(await article.getAttribute('lang'),'bn');
  assert.equal(await page.getByRole('link',{name:'পরীক্ষার অধ্যায়'}).getAttribute('lang'),'bn');
  await onward.scrollIntoViewIfNeeded();
  await onward.focus();
  const before = await onward.boundingBox();
  let resume;
  holdRead = new Promise(resolve=>{resume=resolve;});
  // Simulate returning to the tab. The same query handles its periodic permission check.
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await article.waitFor({state:'detached'});
  resume();
  holdRead = null;
  await page.waitForFunction(()=>document.activeElement?.textContent==='Next passage');
  assert.ok(Math.abs((await onward.boundingBox()).y-before.y)<3,'Rechecking should preserve the reading position');
  status=503;
  await page.reload();
  const retry = page.getByRole('button',{name:'Try again'});
  await retry.waitFor();
  status=200;
  await retry.focus();
  await retry.press('Enter');
  await article.waitFor();
  await page.waitForFunction(()=>document.activeElement?.id==='library-title');
  status=404;
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('This selection could not be opened.').waitFor();
  assert.equal(await article.count(),0);
  assert.deepEqual(writes,[]);
  console.log('Passed Student passage revalidation, keyboard recovery, source language and withdrawal.');
} finally {
  await browser.close();
}
