// Browser regression without a server. All requests are intercepted, including
// document reloads. Only the signed-in scope and authorized reader are fixtures.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../',import.meta.url));
const out = join(root,'artifacts/student-guidance');
await mkdir(out,{recursive:true});
const source = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter,Link,useLocation} from 'react-router-dom';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import TopicPractice from '@/components/dashboard/TopicPractice';
import TopicPracticeHistory,{usePracticeRecords} from '@/components/dashboard/TopicPracticeHistory';
import {examplePath, exampleParams, requestedCurriculum} from '@/lib/curriculumLinks';
import {recordLessonEvidence} from '@/lib/lessonEvidence';

const uid='fixture-student', workspace='personal', node='example:chapter:capacitance';
recordLessonEvidence(uid,workspace,node,{model:'plates', version:'release1', step:4, ready:true,
  concepts:['Charge storage','Inverse relationship'], difficulties:['Inverse relationship'],helped:[]});
function History() {
  const rows=usePracticeRecords(uid,workspace);
  return <TopicPracticeHistory rows={rows} locale="en"/>;
}
function App() {
 const {pathname,search}=useLocation();
 const params = new URLSearchParams(search);
 const nodeId=requestedCurriculum(params);
 if (pathname==='/dashboard/learn') return <Link to={examplePath('practice',node,exampleParams(params))}>Return to practice</Link>;
 return nodeId ? <TopicPractice accountId={uid} workspaceId={workspace} nodeId={nodeId} locale="en" options={exampleParams(params)} /> : <History/>;
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><BrowserRouter>
 <div className="visionary-workspace" data-role="student" data-area="practice">
 <main id="main" className="workspace-surface"><div className="v-page v-learn-page v-practice-page"><App/></div></main>
 </div></BrowserRouter></QueryClientProvider>);
`;
const fixture = `
export function useCurriculumOutline(uid,workspaceId,nodeId) {
 if(uid!=='fixture-student'||workspaceId!=='personal'||nodeId!=='example:chapter:capacitance') return {isSuccess:false};
 return {isSuccess:true,data:{status:'ready',uid,workspaceId,selection:{classLevel:'Class 12',board:'UK-UBSE'},
  release:{id:'school',manifestDigest:'release1'},node:{kind:'chapter',title:'Electrostatic Potential and Capacitance',id:nodeId},
  trail:[{title:'Physics',id:'example:subject:physics'}]}};
}`;
const bundle = await build({
  absWorkingDir:root, bundle:true, write:false, outfile:'practice-review.js', platform:'browser', format:'esm', jsx:'automatic',
  stdin:{contents:source, resolveDir:root, loader:'jsx'}, alias:{'@':join(root,'src')}, minify:true,
  define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}'},
  plugins:[{name:'practice-fixture',setup(builder){
    builder.onResolve({filter:/useCurriculumProgress$/},()=>({path:'fixture',namespace:'outline'}));
    builder.onLoad({filter:/.*/,namespace:'outline'},()=>({contents:fixture,loader:'js'}));
  }}],
});
const script = bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const styles = bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
const dist = join(root,'dist/assets');
const css = existsSync(dist) ? (await readdir(dist)).filter(name=>name.endsWith('.css') && /^(?:index|workspace|dashboard|AccountLearning)/iu.test(name)) : [];
const base = css.length ? (await Promise.all(css.map(name=>readFile(join(dist,name),'utf8')))).join('\n') :
  (await Promise.all(['tokens','workspace-typography','workspace-premium','student-experience'].map(name=>readFile(join(root,'src/styles',name+'.css'),'utf8')))).join('\n');
const html = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><link href="/review.css" rel="stylesheet"></head><body><div id="root"></div><script type="module" src="/review.js"></script></body></html>';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ headless:true, timeout:90000, ...(existsSync(edge) && {executablePath:edge}),
  args:['--disable-gpu','--disable-extensions','--disable-background-networking','--no-first-run'] });
const evidence = { fixture:'Authorized Class 12 Physics outline and account. Real practice controls, grading and device persistence. Learn return link fixture.', screens:[] };
try {
 const context = await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 const page = await context.newPage();
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message);});
 page.setDefaultTimeout(60000);
 await context.route('**/*',route=>{
   const request=route.request();
   const url=new URL(request.url());
   if(url.origin!=='http://student.localhost:5197')return route.abort();
   if(url.pathname==='/review.js')return route.fulfill({body:script,contentType:'application/javascript'});
   if(url.pathname==='/review.css')return route.fulfill({body:'body{margin:0;font-family:Arial,sans-serif}*{box-sizing:border-box}'+base+'\n'+styles,contentType:'text/css'});
   if(request.resourceType()==='document')return route.fulfill({body:html,contentType:'text/html'});
   return route.abort();
 });
 const open='http://student.localhost:5197/dashboard/practice?curriculum=example%3Achapter%3Acapacitance&explore=1&teach=en';
 const button=name=>page.getByRole('button',{name,exact:true}).click();
 const link=name=>page.getByRole('link',{name,exact:true}).first().click();
 const shown=text=>page.getByText(text,{exact:false}).first().waitFor();
 const select=async text=>{await page.locator('label.tp-option').filter({hasText:text}).click();await button('Check answer');};
 async function capture(name, width, height) {
   await page.setViewportSize({width,height});
   const metric = await page.evaluate(()=>{
     const field = document.querySelector('.tp-session, .tp-overview');
     const rect = field.getBoundingClientRect();
     const overflow = [...document.querySelectorAll('.tp-option, .tp-number, .tp-feedback, .tp-actions, .tp-history, .tp-session, .tp-overview')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className);
     return {width:innerWidth,left:Math.round(rect.left),right:Math.round(rect.right),overflow,scrollWidth:document.documentElement.scrollWidth};
   });
   assert.ok(metric.scrollWidth<=width+1 && metric.left>=-1 && metric.right<=width+1,JSON.stringify(metric));
   assert.deepEqual(metric.overflow,[]);
   evidence.screens.push({name,...metric});
   await page.screenshot({path:join(out,'practice-'+name+'.png'),fullPage:true});
 }
 await page.goto(open);
 await shown('Question 1 of 4');
 const about=page.locator('.tp-context > summary');
 await about.click();
 await shown('Focus on');
 await shown('Inverse relationship');
 await shown('Class 12');
 await about.click();
 for(const [width,height] of [[1280,900],[820,1080],[390,844]]) await capture(String(width),width,height);
 await button('Show hint');
 await shown('C = εA/d');
 await capture('hint',390,844);
 await select('It doubles');
 await shown('Let’s revisit this');
 assert.equal(await page.locator('.tp-submitted p').innerText(),'It doubles');
 await capture('feedback',390,844);
 await link('Review this step');
 const review=new URL(page.url()).searchParams;
 assert.equal(review.get('frame'),'2');
 assert.equal(review.get('review'),'practice');
 assert.equal(review.get('node'),'example:chapter:capacitance');
 await link('Return to practice');
 await shown('Let’s revisit this');
 await button('Try another answer');
 await page.locator('.tp-option input:focus').waitFor({state:'attached'});
 await select('It halves');
 await button('Next question');
 await shown('Question 2 of 4');
 await page.locator('legend:focus').waitFor({state:'attached'});
 await page.reload();
 await shown('Question 2 of 4');
 await shown('Attempt 1');
 await page.getByPlaceholder('Your answer').fill('4');
 await button('Check answer');
 await shown('4 pF');
 await page.reload();
 await shown('Question 2 of 4');
 await page.locator('#tp-verdict').filter({hasText:'Correct'}).waitFor();
 assert.equal(await page.locator('.tp-number').count(),0);
 await button('Next question');
 const reasoning='The plates get closer, so the capacitance rises.';
 await page.locator('textarea').fill(reasoning);
 await button('Check answer');
 await page.locator('#tp-verdict').filter({hasText:'Correct'}).waitFor();
 assert.equal(await page.locator('.tp-submitted p').innerText(),reasoning);
 await button('Next question');
 await select('Double the area');
 await button('See results');
 await shown('3 of 4 correct on the first try');
 await shown('75%');
 await capture('results',390,844);
 await page.reload();
 await shown('Practice complete');
 await link('All practice');
 await page.locator('summary').filter({hasText:'Practice history (1)'}).click();
 const attempt=page.locator('.tp-attempt');
 assert.match(await attempt.locator('summary').innerText(),/75%/);
 await attempt.locator('summary').click();
 assert.match(await attempt.locator('.v-details-body').innerText(),/3 of 4 correct on the first try/);
 assert.match(await attempt.locator('.v-details-body').innerText(),/Corrected on retry/);
 await capture('history',820,1080);
 await link('View results');
 await button('New attempt');
 await shown('Attempt 2');
 await page.reload();
 await shown('Attempt 2');
 await shown('Question 1 of 4');
 const log = await page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key=>key.includes('topic-practice')))));
 assert.equal(log.length,2);
 assert.equal(log[0].answers.length,0);
 assert.equal(log[1].answers[0].tries,2);
 assert.equal(log[1].answers[0].first,false);
 assert.equal(log[1].answers[0].passed,true);
 assert.equal(log[1].answers.length,4);
 assert.ok(!JSON.stringify(log).includes(reasoning));
 assert.deepEqual(errors,[]);
 Object.assign(evidence,{refresh:'Question 2 resumed. Completed result survived reload. New attempt only on request.',score:'3/4 first responses, 75%',revision:'frame 2, same topic',attempts:log.length,errors});
 await writeFile(join(out,'practice-review.json'),JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
} finally { await browser.close(); }
