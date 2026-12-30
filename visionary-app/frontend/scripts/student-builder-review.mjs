// One listener-free browser. Only identity and HTTP responses are synthetic.
// Build components, routing, app execution, checks and persistence are real.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
const require=createRequire(import.meta.url);
const dir='artifacts/student-guidance';
await mkdir(dir,{recursive:true});
const uid='builder-qa';
const workspaceId='personal';
const node={kind:'chapter',id:'qa:subject:physics:chapter:capacitance',title:'Electrostatic Potential and Capacitance'};
const outline={
  version:1,uid,workspaceId,status:'ready',node,children:[],prerequisites:[],
  trail:[{id:'qa:subject:physics',kind:'subject',title:'Physics'},
    {id:'qa:book:physics',kind:'book',title:'Physics XII'},node],
  selection:{kind:'school',classLevel:'Class 12',board:'UK-UBSE',medium:'en',subjectInterests:['Physics']},
  release:{id:'qa:release',academicYear:'2026-27',revision:1,medium:'en',manifestDigest:'a'.repeat(64)},
  source:{provider:'Synthetic course',officialUrl:'https://example.org',kind:'textbook',version:'1',medium:'en',
    verifiedOn:'2026-01-01',sha256:'b'.repeat(64)},
};
const entry=`
import {createRoot} from 'react-dom/client';
import {BrowserRouter, useSearchParams} from 'react-router-dom';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import StudentBuilder from './src/components/student/StudentBuilder.jsx';
import { StudentLiveProvider, StudentLiveBar } from './src/components/student/StudentLive.jsx';
function App(){
 const [params]=useSearchParams();
 return <StudentBuilder key={JSON.stringify([params.get('app'),params.get('curriculum'),params.get('learning'),params.get('lab')])}
   scope={{role:'student',personId:'builder-qa',workspaceId:'personal',locale:'en'}} hasProjects={true}/>;
}
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={new QueryClient()}><BrowserRouter><StudentLiveProvider locale="en">
    <main id="main" className="workspace-surface"><StudentLiveBar/><App/></main>
  </StudentLiveProvider></BrowserRouter></QueryClientProvider>);
`;
const built=await build({
  stdin:{contents:entry,resolveDir:process.cwd(),loader:'jsx'},write:false,bundle:true,outdir:'qa',jsx:'automatic',
  alias:{'@':resolve('src')},
  define:{'import.meta.url':'"http://student.localhost:5197/qa.js"','import.meta.env.DEV':'false','import.meta.env.PROD':'true','import.meta.env':'{}','process.env.NODE_ENV':'"production"'},
  plugins:[{name:'builder-fixture',setup(builder) {
    builder.onResolve({filter:/^lucide-react$/},()=>({path:'lucide-react.cjs',namespace:'icons'}));
    builder.onLoad({filter:/.*/,namespace:'icons'},async()=>({
      contents:await readFile(require.resolve('lucide-react'),'utf8'),loader:'js',resolveDir:process.cwd(),
    }));
    builder.onResolve({filter:/firebase\/authAdapter$/},()=>({path:'identity',namespace:'mock'}));
    builder.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:"export const firebaseAuth={currentProfile:()=>({id:'builder-qa'})};"}));
    builder.onResolve({filter:/buildRuntime\.js\?raw$/},()=>({path:resolve('src/lib/buildRuntime.js'),namespace:'raw'}));
    builder.onLoad({filter:/.*/,namespace:'raw'},async args=>({contents:await readFile(args.path,'utf8'),loader:'text'}));
  }}],
});
const content=ext=>built.outputFiles.find(f=>f.path.endsWith(ext)).text;
const cssFiles=(await readdir('dist/assets').catch(()=>[])).filter(f=>/^(?:index|DashboardLayout)-.*\.css$/.test(f));
const css=(await Promise.all(cssFiles.map(f=>readFile('dist/assets/'+f,'utf8')))).join('\n')+'\n'+content('.css');
const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui;color:#1e2530;--v-border:#dee5ee;--v-text:#1e2530;--v-muted:#526075}main{padding:clamp(12px,3vw,36px)}button{border:0;font:inherit;cursor:pointer;background:none;color:inherit}a{text-decoration:none}</style><link rel="stylesheet" href="/qa.css"></head><body class="visionary-workspace" data-role="student" data-area="build"><div id="root"></div><script src="/qa.js"></script></body></html>';
const origin='http://student.localhost:5197';
const url=origin+'/dashboard/build?'+new URLSearchParams({guided:'1',curriculum:node.id,explore:'1',teach:'en',frame:'2'});
const evidence={scope:'StudentBuilder with synthetic identity and HTTP responses',checks:[],screenshots:[]};
const pass=label=>{console.log(label);evidence.checks.push(label);};
const browser=await chromium.launch({channel:'msedge',headless:true,timeout:120000,
  args:['--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run']});
let page;
try {
  // Use a fresh context without the Playwright service-worker shim. That
  // shim reads navigator.serviceWorker inside the deliberately opaque frame.
  page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  page.setDefaultTimeout(45000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url());
    if(u.origin!==origin) return route.abort();
    if(u.pathname==='/qa.js')return route.fulfill({contentType:'application/javascript',body:content('.js')});
    if(u.pathname==='/qa.css')return route.fulfill({contentType:'text/css',body:css});
    if(u.pathname==='/dashboard/build')return route.fulfill({contentType:'text/html',body:html});
    if(req.headers()['x-visionary-account']===uid && req.method()==='GET') {
      if(u.pathname==='/api/auth/me')return route.fulfill({json:{id:uid}});
      if(u.pathname==='/api/account/learning/curriculum/node' && u.searchParams.get('id')===node.id &&
         u.searchParams.get('workspaceId')===workspaceId)return route.fulfill({json:outline});
    }
    return route.abort();
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const frame=page.frameLocator('iframe[title="Capacitor lab preview"]');
  const checked=()=>page.locator('.sb-test[data-status="passed"]').waitFor();
  const shot=async name=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No page overflow at '+name);
    await page.screenshot({path:dir+'/'+name+'.png',fullPage:true,animations:'disabled'});
    evidence.screenshots.push(name+'.png');
  };
  await page.goto(url);
  assert.deepEqual(errors,[]);
  await page.getByRole('link',{name:/From Learn .*Physics .*Capacitance/}).waitFor();
  await page.getByLabel('Describe your project').fill('Build a capacitor lab for this chapter');
  await button('Plan project').click();
  await button('Build & run').waitFor();
  await shot('build-plan');
  await button('Build & run').click();
  await checked();
  assert.equal(await page.locator('iframe').getAttribute('sandbox'),'allow-scripts');
  assert.match(await frame.locator('output').innerText(),/^44\.271 pF/);
  await frame.getByRole('slider',{name:/Gap/}).press('ArrowRight');
  assert.match(await frame.locator('output').innerText(),/^29\.514 pF/);
  const first=new URL(page.url()).searchParams;
  assert.equal(first.get('curriculum'),node.id);
  assert.ok(first.get('studio'));
  pass('Chapter to plan, isolated app, working gap slider and output');
  await shot('build-preview');
  await page.getByLabel('Describe a change').fill('Make it green and add a reset button and increase voltage to 9');
  await button('Plan changes').click();
  await button('Apply & run').click();
  await checked();
  const reset=frame.getByRole('button',{name:'Reset'});
  await reset.waitFor();
  assert.match(await frame.locator('output').innerText(),/398\.44 pC/);
  await frame.getByRole('slider',{name:/Gap/}).press('ArrowRight');
  await reset.click();
  assert.match(await frame.locator('output').innerText(),/^44\.271 pF/);
  pass('Requested a new control, color and voltage, applied the proposal, verified reset and charge');
  await shot('build-change');
  await page.getByRole('link',{name:'All builds'}).click();
  await page.getByRole('link',{name:/Capacitor lab/}).waitFor();
  await page.reload();
  await page.getByRole('link',{name:/Capacitor lab/}).click();
  await checked();
  await page.reload();
  await checked();
  assert.equal(new URL(page.url()).searchParams.get('studio'),first.get('studio'));
  assert.equal(new URL(page.url()).searchParams.get('frame'),'2');
  assert.match(await frame.locator('output').innerText(),/398\.44 pC/);
  await page.getByText('Project files',{exact:true}).click();
  const source=JSON.parse(await page.getByLabel('project.json',{exact:true}).inputValue());
  assert.deepEqual(source.values,[100,2,9]);
  assert.equal(source.color,'green');assert.ok(source.reset);
  await page.getByText('Project files',{exact:true}).click();
  pass('Left Build, refreshed library, reopened the same project and reloaded its saved source and lesson state');
  await page.setViewportSize({width:820,height:1024});
  await shot('build-tablet');
  await page.setViewportSize({width:390,height:844});
  await shot('build-mobile');
  assert.deepEqual(errors,[]);
  pass('Desktop, tablet and phone without horizontal page overflow or runtime errors');
  await writeFile(dir+'/build-report.json',JSON.stringify(evidence,null,2));
} catch(error) {
  if(page && !page.isClosed())console.error((await page.locator('body').innerText({timeout:3000}).catch(()=>'' )).slice(0,800));
  throw error;
} finally { await browser.close(); }
