// Listener-free UI regression. No credentials, real account, files or learner
// history. Use the production React components with a synthetic released node.
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir='artifacts/student-guidance';
await mkdir(dir,{recursive:true});
const entry = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter, Link, useLocation} from 'react-router-dom';
import GuidedStudy from './src/components/student/GuidedStudy.jsx';
import {StudyMemory} from './src/components/student/StudyMemory.jsx';
import {StudentLiveBar,StudentLiveProvider} from './src/components/student/StudentLive.jsx';
const node={id:'qa:subject:physics:chapter:capacitance',title:'Electrostatic Potential and Capacitance',kind:'chapter'};
const outline={status:'ready',node,trail:[{title:'Physics'},node],selection:{classLevel:'class12',board:'UK-UBSE'},release:{id:'qa'}};
function Lesson(){
 const {pathname,search}=useLocation();
 const ask=pathname.endsWith('/ask');
 const model = new URLSearchParams(search).has('lab') ? 'trolley':'plates';
 return <StudentLiveProvider locale="en"><main id="main"><StudentLiveBar/><StudyMemory><div className="workspace-surface"><div className="v-page v-learn-page">
 <GuidedStudy key={pathname+model} model={model} ask={ask} outline={outline} locale="en" accountId="qa" workspaceId="space"/>
 </div></div></StudyMemory></main></StudentLiveProvider>;
}
createRoot(document.getElementById('root')).render(<BrowserRouter><Lesson/></BrowserRouter>);
`;
const built=await build({
  stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd()}, bundle:true,write:false,outdir:'qa',jsx:'automatic',format:'esm',
  alias:{'@':resolve('src')},minify:true,
  define:{'import.meta.env.DEV':'false','import.meta.env.PROD':'true','import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  plugins:[{name:'fixture',setup(b){
    b.onResolve({filter:/firebase\/authAdapter$/},()=>({path:'auth',namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:"export const firebaseAuth={currentProfile:()=>({id:'qa'})};"}));
  }}],
});
const content=ext=>built.outputFiles.find(f=>f.path.endsWith(ext)).text;
const pageBody='<!doctype html><meta charset="utf-8"><meta name=viewport content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{font-family:system-ui;margin:0;color:#17181a;--sp-ink:#17181a;--sp-link:#0560c0;--sp-fill-2:#f2f3f5;--sp-line:#d0d0d0}p{margin:0}button{border:none}a{text-decoration:none}</style><link rel=stylesheet href="/qa.css"><body class="visionary-workspace"><div id="root"></div><script type="module" src="/qa.js"></script>';
const browser=await chromium.launch({channel:process.env.QA_BROWSER || 'msedge',headless:true,timeout:90000});
const origin='http://student.localhost:5197/';
const url=origin+'dashboard/learn?node=qa%3Asubject%3Aphysics%3Achapter%3Acapacitance&explore=1';
try {
 const page=await browser.newPage({viewport:{width:1280,height:840},reducedMotion:'reduce'});
 page.setDefaultTimeout(18000);
 const errors=[];
 page.on('pageerror',error=>{errors.push(error.message); console.error(error);});
 await page.route('**/*',route=>{
   const u=route.request().url();
   if (u===origin+'qa.js') return route.fulfill({contentType:'application/javascript',body:content('.js')});
   if (u===origin+'qa.css') return route.fulfill({contentType:'text/css',body:content('.css')});
   if (u.startsWith(origin+'dashboard/')) return route.fulfill({contentType:'text/html',body:pageBody});
   return route.abort();
 });
 const button=name=>page.getByRole('button',{name,exact:true});
 const submit=async value=>{await page.getByLabel('Ask or answer').fill(value);await button('Send').click()};
 const shot=async label=>{
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+label);
   await page.screenshot({path:dir+'/'+label+'.png',fullPage:true});
 };
 await page.goto(url);
 await button('Inspect parts').waitFor();
 await page.waitForFunction(()=>{const c=document.querySelector('canvas');return c.width>300 && c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0);});
 await shot('learn-desktop');
 await button('Play').click();
 await submit('Why do the arrows point this way?');
 await page.getByText(/tiny positive test charge/).first().waitFor();
 await button('Resume lesson').click();
 await submit('yes');
 await page.getByText(/Tell me what you expect/).waitFor();
 await submit('from positive to negative');
 await button('Next step').click();
 await submit('area and material');
 await button('Next step').click();
 await submit('What happens if I increase this?');
 await page.locator('output').filter({hasText:'C/3'}).waitFor();
 await button('Resume lesson').click();
 await page.locator('output').filter({hasText:'C/2'}).waitFor();
 await page.getByRole('link',{name:'Ask about this lesson'}).click();
 await submit('What happens to voltage?');
 await page.getByText(/With a battery connected/).first().waitFor();
 await shot('ask-response');
 await page.setViewportSize({width:390,height:844});
 await shot('ask-phone');
 await button('View model').click();
 assert.ok(await page.locator('.gs-demo').evaluate(e=>document.activeElement===e));
 await page.getByLabel('Ask or answer').fill('What if I triple the distance?');
 await button('3. '+await page.locator('#gs-current').innerText()).click();
 assert.equal(await page.getByLabel('Ask or answer').inputValue(),'What if I triple the distance?');
 await page.getByLabel('Ask or answer').fill('');
 await submit('Why does it change?');
 await page.locator('.gs-history summary').click();
 await page.locator('.gs-history').getByText('What happens to voltage?',{exact:true}).waitFor();
 await page.locator('.gs-history summary').click();
 await page.setViewportSize({width:320,height:724});
 await page.getByLabel('Example language').selectOption('hi');
 await page.locator('article[lang=hi]').waitFor();
 await shot('ask-hi');
 await page.getByRole('combobox').selectOption('bn');
 await page.locator('article[lang=bn]').waitFor();
 await page.locator('html').evaluate(e=>{e.style.fontSize='150%'});
 await shot('ask-bn-large');
 await page.locator('html').evaluate(e=>{e.style.fontSize=''});
 await page.getByRole('combobox').selectOption('en');
 await page.setViewportSize({width:1280,height:840});
 await page.getByRole('link',{name:'Back to lesson'}).last().click();
 await submit('it halves');
 await page.getByText(/dividing 12/).first().waitFor();
 await page.setViewportSize({width:820,height:1060});
 await shot('learn-tablet');
 await submit('The gap is in the denominator so doubling it halves capacitance');
 await button('Next step').click();
 await page.reload();
 await page.getByText('Scaling distance',{exact:true}).waitFor();
 await submit('6 pF');
 await button('Next step').click();
 await submit('it triples');
 const handoff=await page.getByRole('link',{name:'Practice',exact:true}).getAttribute('href');
 assert.equal(new URL(handoff,origin).searchParams.get('curriculum'),'qa:subject:physics:chapter:capacitance');
 await page.setViewportSize({width:390,height:844});
 await shot('learn-mobile');
 await page.goto(url+'&lab=trolley');
 await page.getByText('Push a loaded trolley',{exact:true}).waitFor();
 await button('3 kg').click();
 await page.locator('output').filter({hasText:'2 m/s²'}).waitFor();
 await shot('trolley');
 await page.addInitScript(()=>{HTMLCanvasElement.prototype.getContext=()=>null});
 await page.reload();
 await page.getByText(/3D view is unavailable/).waitFor();
 await shot('text-alternative');
 assert.deepEqual(errors,[]);
 console.log('PASS: guided study, interruption, visual change, conceptual checks, Ask, reload, Practice handoff, responsive layouts, trolley and unavailable canvas');
} finally { await browser.close(); }
