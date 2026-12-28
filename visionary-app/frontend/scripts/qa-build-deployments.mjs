import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const evidence = process.argv[2];
const expectedCommit = process.env.VISIONARY_DEPLOYMENT_QA_COMMIT;
assert.ok(evidence, 'Provide an evidence directory for the disposable Build deployment check.');
const req = createRequire(join(root, 'frontend/package.json'));
const { loginViaUi, liveIdentity } = await import(pathToFileURL(join(root, 'frontend/scripts/qa-session.mjs')));
const origin = new URL(process.env.VISIONARY_DEPLOYMENT_QA_ORIGIN || 'http://127.0.0.1:5197');
assert.equal(origin.hostname, '127.0.0.1', 'Use the loopback worktree backed by disposable data.');
assert.equal(origin.pathname, '/');
assert.ok(!origin.username && !origin.password && !origin.search && !origin.hash);
const base = origin.origin;
const email = process.env.VISIONARY_DISPOSABLE_QA_EMAIL || 'internal.learner@example.test';
const password = process.env.VISIONARY_DISPOSABLE_QA_PASSWORD;
assert.ok(email.endsWith('@example.test'), 'Use a synthetic Firebase account.');
assert.ok(password, 'Use the disposable account configuration.');
await mkdir(evidence, { recursive: true });
const proof = { environment:'Disposable PostgreSQL and Firebase emulators with the production SSR renderer and Build worker',
  applicationCommit:expectedCommit ?? null, checks:{}, steps:[], passed:false };
const note = text => { proof.steps.push(text); console.log(text); };
const browser = await req('playwright-core').chromium.launch({ channel:'msedge', headless:true, args:['--no-proxy-server'] });
const digest = text => createHash('sha256').update(text, 'utf8').digest('hex');
const t1 = 'Seed observations, first release', t2 = 'Seed observations, second release';

async function device(viewport) {
  const page = await browser.newPage({viewport});
  await loginViaUi(page, base, {email,password});
  const me = await liveIdentity(page);
  assert.ok(me?.personId && me.workspaceId);
  return {page,me};
}
async function call(page, path, uid, body) {
  const headers = { Accept:'application/json', 'X-Visionary-Account':uid };
  let response;
  if (body === undefined) response = await page.request.get(base+path, {headers});
  else {
    const csrf = await page.request.get(base+'/api/auth/csrf');
    assert.equal(csrf.status(),200);
    headers['X-CSRF-Token'] = (await csrf.json()).token;
    headers.Origin = base;
    response = await page.request.post(base+path,{headers,data:body});
  }
  return {status:response.status(), body:await response.json()};
}
function ok(result, status) {
  assert.equal(result.status,status,JSON.stringify({status:result.status,code:result.body?.code,message:result.body?.message}));
  return result.body;
}
const q = (params) => String(new URLSearchParams(params));
const button = (page, name) => page.getByRole('button',{name,exact:true});
const dialog = page => page.getByRole('dialog');
const reviewFrame = page => page.frameLocator('iframe[title="Artifact to deploy"]');
const releaseFrame = page => page.frameLocator('iframe[title="Deployed artifact"]');

try {
  const a=await device({width:1440,height:940});
  const {personId:uid,workspaceId}=a.me;
  const apiRoot='/api/workspaces/'+encodeURIComponent(workspaceId)+'/projects';
  const title='Deployment journey '+randomUUID().slice(0,8);
  const project=ok(await call(a.page,apiRoot,uid,{commandId:randomUUID(),title}),201);
  const api=apiRoot+'/'+project.projectId;
  const releaseApi=api+'/deployments';
  const brief={title,body:'Compare measured growth across three seed samples.',status:'draft',milestones:[false,false,false]};
  const route = (run, reviewId) => '/dashboard/build?'+q({project:project.projectId,revision:String(run.projectRevision),run:run.runId,...(reviewId&&{review:reviewId})});

  async function saveAndRun(page, head, heading) {
    const draft=ok(await call(page,api+'/drafts',uid),200);
    const savedDraft=ok(await call(page,api+'/drafts',uid,{
      version:1,commandId:randomUUID(),operation:head===0?'create':'write',expectedHeadRevision:head,
      expectedDraftRevision:draft.revision,path:'index.html',text:'<main><h1>'+heading+'</h1><p>Three samples compared in millimeters.</p></main>',
      selection:{start:0,end:0,scrollTop:0},
    }),201);
    const saved=ok(await call(page,api+'/revisions',uid,{
      commandId:randomUUID(),baseRevision:head,draft:brief,
      sourceDraft:{revision:savedDraft.revision,digest:savedDraft.manifestDigest},
    }),201);
    const runId=randomUUID();
    ok(await call(page,api+'/runs',uid,{version:1,runId,projectRevision:head+1,sourceDigest:saved.manifest.sourceFilesDigest}),201);
    let snapshot;
    for(let attempt=0;attempt<24;attempt++){
      snapshot=ok(await call(page,api+'/runs/'+runId,uid),200);
      if (!['queued','running'].includes(snapshot.run.status)) break;
      await delay(350);
    }
    assert.equal(snapshot.run.status,'succeeded');
    assert.match(snapshot.previewHtml,new RegExp(heading));
    return {runId,projectRevision:head+1,source:saved.manifest.sourceFilesDigest,artifact:digest(snapshot.previewHtml)};
  }
  const v1=await saveAndRun(a.page,0,t1);
  await a.page.goto(base+route(v1),{waitUntil:'domcontentloaded'});
  await button(a.page,'Review & deploy').click();
  await dialog(a.page).getByRole('heading',{name:'Review deployment',exact:true}).waitFor();
  await reviewFrame(a.page).getByRole('heading',{name:t1,exact:true}).waitFor();
  assert.equal(await button(a.page,'Deploy revision 1').isEnabled(),false);
  await a.page.waitForURL(url=>url.searchParams.has('review'));
  const pendingUrl=a.page.url(), reviewId=new URL(pendingUrl).searchParams.get('review');
  assert.equal(ok(await call(a.page,releaseApi,uid),200).items.length,0);
  await a.page.context().close();
  note('A completed run opened a review for revision one. The first browser closed before approving it.');

  const b=await device({width:390,height:844});
  assert.deepEqual(b.me,a.me);
  const document=await b.page.goto(pendingUrl,{waitUntil:'domcontentloaded'});
  assert.equal(document.status(),200);
  if (expectedCommit) assert.ok(Object.values(document.headers()).includes(expectedCommit),'Expected exact application commit');
  assert.match(await document.text(),new RegExp(reviewId));
  await dialog(b.page).getByRole('heading',{name:'Review deployment',exact:true}).waitFor();
  await reviewFrame(b.page).getByRole('heading',{name:t1,exact:true}).waitFor();
  assert.equal(await button(b.page,'Deploy revision 1').isEnabled(),false);
  const exact=ok(await call(b.page,releaseApi+'/reviews/'+reviewId,uid),200);
  assert.equal(exact.review.projectRevision,1);
  assert.equal(exact.review.sourceDigest,v1.source);
  assert.equal(exact.review.artifactDigest,v1.artifact);
  const noConfirm = {version:1,reviewId,deploymentId:randomUUID(),artifactDigest:v1.artifact,confirmed:false};
  assert.equal((await call(b.page,releaseApi,uid,noConfirm)).status,400);
  assert.equal((await call(b.page,releaseApi,uid,{...noConfirm,confirmed:true,artifactDigest:'0'.repeat(64)})).status,409);
  assert.equal(ok(await call(b.page,releaseApi,uid),200).items.length,0);
  await b.page.screenshot({path:join(evidence,'mobile-deployment-review.png'),animations:'disabled'});
  const confirmation=b.page.waitForResponse(r=>r.url()===base+releaseApi&&r.request().method()==='POST');
  await dialog(b.page).getByRole('checkbox',{name:'I reviewed revision 1 and its artifact.',exact:true}).check();
  await button(b.page,'Deploy revision 1').click();
  const approved=await confirmation;
  assert.equal(approved.status(),201);
  const command=approved.request().postDataJSON();
  const original=(await approved.json()).deployment;
  const checkedLink=b.page.getByRole('link',{name:'Open verified release',exact:true});
  await checkedLink.waitFor();
  const href=await checkedLink.getAttribute('href');
  assert.equal(href,original.url);
  assert.equal(await checkedLink.getAttribute('target'),'_blank');
  const releaseDoc=await b.page.request.get(base+href);
  assert.equal(releaseDoc.status(),200);
  if (expectedCommit) assert.ok(Object.values(releaseDoc.headers()).includes(expectedCommit),'Expected exact release renderer commit');
  assert.match(await releaseDoc.text(),/Seed observations, first release/);
  assert.equal(original.artifactDigest,v1.artifact);
  assert.equal(original.projectRevision,1);
  const replay=ok(await call(b.page,releaseApi,uid,command),201);
  assert.deepEqual(replay.deployment,original);
  const consumed=await call(b.page,releaseApi,uid,{...command,deploymentId:randomUUID()});
  assert.equal(consumed.status,409);
  assert.equal(consumed.body.code,'deployment_review_consumed');
  note('An independent mobile sign-in restored the pending review from SSR, approved it and verified the pinned release. Replay returned the same deployment.');

  const priorReview=ok(await call(b.page,releaseApi+'/reviews',uid,{version:1,reviewId:randomUUID(),action:'publish',runId:v1.runId}),201);
  const v2=await saveAndRun(b.page,1,t2);
  const stale=await call(b.page,releaseApi,uid,{version:1,deploymentId:randomUUID(),reviewId:priorReview.review.reviewId,
    artifactDigest:v1.artifact,confirmed:true});
  assert.equal(stale.status,409);
  assert.equal(stale.body.code,'deployment_review_stale');
  const review2=ok(await call(b.page,releaseApi+'/reviews',uid,{version:1,reviewId:randomUUID(),action:'publish',runId:v2.runId}),201);
  const second=ok(await call(b.page,releaseApi,uid,{version:1,deploymentId:randomUUID(),reviewId:review2.review.reviewId,
    artifactDigest:v2.artifact,confirmed:true}),201).deployment;
  assert.equal(second.ordinal,2);
  const afterTwo=ok(await call(b.page,releaseApi,uid),200);
  assert.equal(afterTwo.activeId,second.deploymentId);
  const staleRollback=ok(await call(b.page,releaseApi+'/reviews',uid,{
    version:1,reviewId:randomUUID(),action:'rollback',deploymentId:original.deploymentId,
  }),201).review;
  await b.page.goto(base+route(v2),{waitUntil:'domcontentloaded'});
  await b.page.getByRole('region',{name:'Release history'}).getByRole('button',{name:'Review rollback',exact:true}).click();
  await dialog(b.page).getByRole('heading',{name:'Review rollback',exact:true}).waitFor();
  await reviewFrame(b.page).getByRole('heading',{name:t1,exact:true}).waitFor();
  await dialog(b.page).getByRole('checkbox',{name:'I reviewed revision 1 and its artifact.',exact:true}).check();
  await dialog(b.page).getByRole('button',{name:'Confirm rollback',exact:true}).click();
  await b.page.getByRole('link',{name:'Open verified release',exact:true}).waitFor();
  const result=ok(await call(b.page,releaseApi+'/current',uid),200);
  assert.equal(result.deployment.ordinal,3);
  assert.equal(result.deployment.rollbackOf,original.deploymentId);
  assert.equal(result.deployment.artifactDigest,v1.artifact);
  assert.equal(digest(result.artifactHtml),v1.artifact);
  const changed=await call(b.page,releaseApi,uid,{version:1,deploymentId:randomUUID(),reviewId:staleRollback.reviewId,
    artifactDigest:v1.artifact,confirmed:true});
  assert.equal(changed.status,409);
  assert.equal(changed.body.code,'deployment_review_stale');
  const pinnedSecond=ok(await call(b.page,releaseApi+'/'+second.deploymentId,uid),200);
  assert.equal(pinnedSecond.active,false);
  assert.equal(digest(pinnedSecond.artifactHtml),v2.artifact);
  assert.equal(ok(await call(b.page,releaseApi,uid),200).items.length,3);
  await b.page.goto(base+afterTwo.activeUrl,{waitUntil:'domcontentloaded'});
  await releaseFrame(b.page).getByRole('heading',{name:t1,exact:true}).waitFor();
  assert.equal(await b.page.locator('iframe[title="Deployed artifact"]').getAttribute('sandbox'),'');
  assert.ok(await b.page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
  await b.page.screenshot({path:join(evidence,'mobile-active-rollback.png'),animations:'disabled'});
  note('A newer save invalidated the earlier approval. Rollback created deployment three, invalidated a competing review and left deployment two intact.');

  const wrongWorkspace=await call(b.page,releaseApi.replace(workspaceId,'missing-workspace')+'/current',uid);
  const wrongAccount=await call(b.page,releaseApi+'/current','different-account');
  const visitor=await browser.newPage();
  const unauth=await visitor.request.get(base+releaseApi+'/current',{headers:{'X-Visionary-Account':uid}});
  const publicDoc=await visitor.request.get(base+afterTwo.activeUrl);
  assert.equal(wrongWorkspace.status,404);
  assert.equal(wrongAccount.status,409);
  assert.equal(unauth.status(),401);
  assert.doesNotMatch(await publicDoc.text(),/Seed observations, first release/);
  note('Wrong workspace, mismatched account and signed-out requests could not read the private artifact.');
  proof.checks={firstRevision:original.projectRevision,nextRevision:second.projectRevision,restoredRevision:result.deployment.projectRevision,
    activeOrdinal:result.deployment.ordinal,replay:replay.deployment.deploymentId===original.deploymentId,staleReview:stale.status,
    concurrentRollback:changed.status,wrongWorkspace:wrongWorkspace.status,wrongAccount:wrongAccount.status,signedOut:unauth.status(),mobileWidth:390};
  proof.passed=true;
} finally {
  await browser.close();
  await writeFile(join(evidence,'browser-receipt.json'),JSON.stringify(proof,null,2)+'\n');
}
