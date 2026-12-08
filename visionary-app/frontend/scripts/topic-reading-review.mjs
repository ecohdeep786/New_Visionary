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
  const shared = {id:'workspace_shared',name:'Shared classroom',role:'MEMBER',isPersonal:false};
  const publication = {sourceId:'fixture-edition',revision:'f'.repeat(64),provider:'Fixture publisher',
    edition:'Test edition',version:'1',language:'bn'};
  const kinds = ['stage','board','grade','source','subject','book','chapter','topic'];
  const trail = kinds.map(kind => ({id:'id-'+kind,kind,title:kind==='chapter' ? 'পরীক্ষার অধ্যায়' : 'Test '+kind}));
  const pin = createHash('sha256').update(JSON.stringify(['id-book',publication.sourceId,publication.revision,
    publication.provider,publication.edition,publication.language])).digest('hex');
  const next = 'a'.repeat(64)+'.'+'b'.repeat(64);
  let passage = {id:'1'.repeat(64),title:'পরীক্ষার ধারণা',contentType:'text/markdown',sourceVersion:'1',
    language:'bn',section:'পরীক্ষার অংশ',text:'# পরীক্ষার অংশ\n\n'+'এটি শুধুই পরীক্ষার জন্য। '.repeat(800)};
  let status = 200;
  let catalogStatus = 503;
  let bookmarkReadStatus = 503;
  let holdBookmarkRead;
  let holdRead;
  const bookmarkScope = {version:1,uid:holder.id,workspaceId:workspace.id,locale:'en'};
  let bookmark = {...bookmarkScope,revision:0,position:null,status:'empty'};
  const writes = [];
  const mismatchedLearningRequests = [];
  const install = profile => profile.route('**/*',async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (route.request().method() !== 'GET') writes.push(url.pathname);
    const sharedNext = url.pathname === `/api/workspaces/${shared.id}/continuity/next`;
    const sharedLearning = url.searchParams.get('workspaceId') === shared.id &&
      /\/api\/account\/learning\/(?:curriculum|practice|sessions)(?:\/|$)/.test(url.pathname);
    if (sharedNext || sharedLearning) {
      mismatchedLearningRequests.push(url.pathname);
    }
    if (url.pathname === '/api/account/learning/library/position') {
      if (route.request().method() === 'GET') {
        if (bookmarkReadStatus !== 200) return route.fulfill({status:bookmarkReadStatus,json:{message:'Unavailable'}});
        if (holdBookmarkRead) {
          const delayed = bookmark;
          const release = holdBookmarkRead;
          holdBookmarkRead = null;
          await release();
          return route.fulfill({json:delayed});
        }
        return route.fulfill({json:status === 404 && bookmark.revision
          ? {...bookmarkScope,revision:bookmark.revision,position:null,status:'unavailable'} : bookmark});
      }
      const command = route.request().postDataJSON();
      assert.equal(command.expectedRevision, bookmark.revision);
      assert.equal(command.position.passageId, passage.id);
      assert.equal(command.position.edition, pin);
      bookmark = {...bookmarkScope,revision:bookmark.revision+1,position:command.position,status:'saved',title:passage.title};
      return route.fulfill({json:{...bookmark,replayed:false}});
    }
    if (url.pathname === '/api/account/learning/library') {
      const node = url.searchParams.get('node');
      if (!node) {
        const after = url.searchParams.get('after');
        if (catalogStatus !== 200) return route.fulfill({status:catalogStatus,json:{message:'Unavailable'}});
        return route.fulfill({json:{...bookmarkScope,workspaceId:url.searchParams.get('workspaceId'),node:null,after,trail:[],publication:null,
          items:[after ? {...trail[0],id:'other-stage',title:'Another stage'} : trail[0]],nextCursor:after ? null : 'next-stage'}});
      }
      const index = trail.findIndex(row=>row.id===node);
      if (node !== 'id-topic') {
        const items = trail.slice(index+1,index+2).map(row => row.kind==='book'?{...row,publication}:row);
        return route.fulfill({json:{version:1,uid:holder.id,workspaceId:workspace.id,locale:'en',node,after:null,
          trail:trail.slice(0,index+1),items,publication:index>=kinds.indexOf('book')?publication:null,nextCursor:null}});
      }
      if (holdRead) await holdRead;
      if (status !== 200) return route.fulfill({status,json:{message:'Unavailable'}});
      return route.fulfill({json:{version:1,uid:holder.id,workspaceId:workspace.id,locale:'en',node:'id-topic',after:null,
        trail,items:[],publication,reading:{after:null,next,passage},nextCursor:null}});
    }
    const replies = {'/api/auth/me':holder,'/api/auth/csrf':{token:'fixture-csrf-token'},
      '/api/overview/workspaces':{items:[workspace,shared],hasMore:false,nextCursor:null},
      '/api/account/learning/sessions':{version:1,uid:holder.id,workspaceId:workspace.id,items:[],nextCursor:null}};
    return route.fulfill({status:replies[url.pathname]?200:503,json:replies[url.pathname] || {message:'Unavailable'}});
  });
  await install(context);
  await page.goto(origin+'/dashboard/explore?legacy=1');
  await page.getByRole('heading',{name:'Explore',exact:true}).waitFor();
  assert.equal(await page.getByRole('slider').count(),0);
  await page.goto(origin+'/dashboard/learn');
  const learn = page.locator('.v-learn-page');
  await learn.getByRole('heading',{name:'Learn',exact:true}).waitFor();
  assert.equal(await learn.locator('a[href="/dashboard/explore"]:visible, a[href="/dashboard/learn/sources"]:visible').count(),0);
  await page.goto(origin+'/dashboard/explore');
  await page.getByRole('heading',{name:'Explore',exact:true}).waitFor();
  await page.getByText('The source catalogue is unavailable.',{exact:true}).waitFor();
  catalogStatus = 200;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await page.getByRole('link',{name:'Next page',exact:true}).click();
  assert.equal(new URL(page.url()).pathname,'/dashboard/explore');
  await page.getByRole('link',{name:'Another stage',exact:true}).waitFor();
  await page.getByRole('link',{name:'First page',exact:true}).click();
  for (const entry of trail) await page.locator('.library-rows').getByRole('link',{name:new RegExp(entry.title)}).click();
  assert.equal(new URL(page.url()).searchParams.get('edition'),pin);
  const article = page.locator('.library-passage');
  const onward = page.getByRole('link',{name:'Next passage'});
  await article.getByRole('heading',{name:'পরীক্ষার অংশ'}).waitFor();
  assert.equal(await article.getAttribute('lang'),'bn');
  assert.equal(await page.getByRole('link',{name:'পরীক্ষার অধ্যায়'}).getAttribute('lang'),'bn');
  const retryBookmark = page.getByRole('button',{name:'Try saved reading again'});
  await retryBookmark.waitFor();
  bookmarkReadStatus = 200;
  await retryBookmark.click();
  const saveReading = page.getByRole('button',{name:'Save reading position'});
  await saveReading.waitFor();
  await article.locator('.library-markdown p').evaluate(paragraph => {
    const main = paragraph.closest('main');
    const toolbar = main.querySelector('.library-reading-toolbar');
    const line = main.getBoundingClientRect().top + toolbar.getBoundingClientRect().height;
    main.scrollTo({top:main.scrollTop+paragraph.getBoundingClientRect().top-line+paragraph.offsetHeight*.45,behavior:'instant'});
  });
  await saveReading.click();
  await page.getByText('Reading position saved to your account.').waitFor();
  assert.ok(bookmark.position.fraction > 4000 && bookmark.position.fraction < 5000,
    `Expected to save near the middle of the paragraph, received ${JSON.stringify(bookmark.position)}`);
  const otherContext = await browser.newContext({viewport:{width:920,height:770}});
  await install(otherContext);
  const other = await otherContext.newPage();
  await other.goto(origin+'/dashboard/learn/sources');
  await other.getByRole('link',{name:'Open saved passage'}).click();
  await other.waitForFunction(expected => {
    const text = document.querySelector('.library-passage .library-markdown p');
    const toolbar = document.querySelector('.library-reading-toolbar');
    const main = document.querySelector('main');
    if (!text || !toolbar || !main) return false;
    const line = main.getBoundingClientRect().top + toolbar.getBoundingClientRect().height;
    const rect = text.getBoundingClientRect();
    return Math.abs((line-rect.top)/rect.height - expected) < .02;
  }, bookmark.position.fraction / 10_000);
  await other.getByRole('button',{name:'Active workspace',exact:true}).click();
  await other.getByRole('option',{name:shared.name,exact:true}).click();
  const personalWorkspace = other.getByRole('heading',{name:'Open your personal workspace',exact:true});
  await personalWorkspace.waitFor();
  await other.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Practice',exact:true}).click();
  await personalWorkspace.waitFor();
  assert.equal(await other.getByRole('button',{name:'Practice fractions',exact:true}).count(),0);
  await other.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Learn',exact:true}).click();
  await personalWorkspace.waitFor();
  assert.equal(await other.locator('main a[href="/dashboard/explore"]').count(),0);
  await other.goto(origin+'/dashboard/explore');
  await other.getByRole('link',{name:'Test stage',exact:true}).waitFor();
  assert.deepEqual(mismatchedLearningRequests,[]);
  await otherContext.close();
  await onward.scrollIntoViewIfNeeded();
  await onward.focus();
  const before = await onward.boundingBox();
  const scroll = () => page.locator('main').evaluate(el=>el.scrollTop);
  const offset = await scroll();
  assert.ok(offset>1000);
  let resume;
  holdRead = new Promise(resolve=>{resume=resolve;});
  await article.waitFor({state:'detached',timeout:40000});
  resume();
  holdRead = null;
  await page.waitForFunction(()=>document.activeElement?.textContent==='Next passage');
  assert.ok(Math.abs(await scroll()-offset)<3,'The periodic refresh reset the workspace scroll position');
  assert.ok(Math.abs((await onward.boundingBox()).y-before.y)<3,'Rechecking should preserve the reading position');
  holdRead = new Promise(resolve=>{resume=resolve;});
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await article.waitFor({state:'detached'});
  await page.keyboard.press('Shift+Tab');
  const chosenLink = await page.evaluate(()=>document.activeElement.href);
  assert.equal(chosenLink,origin+'/dashboard/learn/sources');
  resume();
  holdRead = null;
  await article.waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.href),chosenLink);
  assert.ok(await page.evaluate(()=>document.activeElement.getBoundingClientRect().top>=0));
  await onward.scrollIntoViewIfNeeded();
  await onward.focus();
  passage = {...passage,id:'2'.repeat(64),title:'পরের ধারণা'};
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(title=>document.activeElement?.textContent===title,passage.title);
  assert.ok(await scroll()<offset/2,'A newly selected passage should begin at its heading');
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
  await page.goto(origin+'/dashboard/learn/sources');
  await page.getByText('Your saved passage is no longer available.').waitFor();
  assert.equal(await page.getByRole('link',{name:'Open saved passage'}).count(),0);
  status = 200;
  await page.goto(origin+'/dashboard/learn/sources?'+new URLSearchParams({node:'id-topic',edition:pin}));
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(button =>
    button.textContent === 'Save reading position' && !button.disabled));
  // Delay the first post-save readback while a background check loses access.
  let releaseOlderRead;
  const gate = new Promise(resolve => { releaseOlderRead = resolve; });
  const olderReadStarted = new Promise(resolve => {
    holdBookmarkRead = () => { resolve(); return gate; };
  });
  await saveReading.click();
  await olderReadStarted;
  bookmarkReadStatus = 409;
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await retryBookmark.waitFor();
  const denialRecheck = page.waitForResponse(response =>
    response.url().includes('/api/account/learning/library/position?') && response.status() === 409);
  releaseOlderRead();
  await denialRecheck;
  await retryBookmark.waitFor();
  assert.equal(await page.getByText('Reading position saved to your account.').count(),0);
  bookmarkReadStatus = 200;
  await page.goto(origin+'/dashboard/learn/sources');
  const openSaved = page.getByRole('link',{name:'Open saved passage'});
  await openSaved.waitFor();
  await context.setOffline(true);
  await page.waitForFunction(()=>!navigator.onLine);
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await retryBookmark.waitFor();
  assert.equal(await openSaved.count(),0);
  await context.setOffline(false);
  await openSaved.waitFor();
  assert.deepEqual(writes,Array(2).fill('/api/account/learning/library/position'));
  console.log('Passed Explore recovery, shared workspace boundaries, cross-profile reading, withdrawal and stale-account recovery.');
} finally {
  await browser.close();
}
