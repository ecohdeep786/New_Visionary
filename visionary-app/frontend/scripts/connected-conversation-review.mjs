// Run with node --import ../scripts/test-without-listeners.mjs scripts/connected-conversation-review.mjs.
// All app requests are intercepted in a fresh browser context. Nothing is served on a port.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

const origin = 'http://student.localhost:5197';
const root = fileURLToPath(new URL('../', import.meta.url));
const dir = resolve(root,'../artifacts/connected-review');
const uid = 'student-conversation-review';
const physics = 'qa:subject:physics';

const entry = `
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/styles/tokens.css';
import '@/styles/workspace-typography.css';
import '@/components/dashboard/workspace.css';
import '@/components/dashboard/workspace-design.css';
import '@/styles/workspace-premium.css';
import '@/styles/student-experience.css';
import '@/styles/workspace-layout.css';
import { StudentLiveProvider, StudentLiveBar } from '@/components/student/StudentLive';
import StudentAsk from '@/components/student/StudentAsk';
import StudentBuilder from '@/components/student/StudentBuilder';
const scope = {personId:'${uid}',workspaceId:'personal',role:'student',locale:'en'};
function App() {
  const {pathname} = useLocation();
  const area = pathname.split('/')[2];
  return <StudentLiveProvider locale="en" onTurn={()=>{window.plannerCalls++;}}>
    <div className="visionary-workspace workspace-shell flex h-dvh flex-col overflow-hidden" data-role="student" data-area={area} lang="en">
      <header className="review-nav">
        <Link to="/dashboard/ask">Ask</Link><Link to="/dashboard/build">Build</Link>
        <StudentLiveBar/>
      </header>
      <main id="main" className="min-w-0 flex-1 overflow-y-auto">
        <div className="workspace-surface">
          {area === 'ask' ? <StudentAsk accountId={scope.personId} workspaceId={scope.workspaceId} locale={scope.locale} />
            : <StudentBuilder scope={scope} hasProjects />}
        </div>
      </main>
    </div>
  </StudentLiveProvider>;
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}>
  <BrowserRouter><App/></BrowserRouter>
</QueryClientProvider>);
`;

const fixtures = [
  [/firebase\/authAdapter(\.js)?$/, `export const firebaseAuth={currentProfile:()=>({id:'${uid}'})};`],
  [/hooks\/useCurriculumProgress$/, `
    const subject = {kind:'subject',id:'${physics}',title:'Physics'};
    const outline = {status:'ready',subjects:[subject],trail:[subject],children:[],source:{medium:'en'},node:subject};
    export const useCurriculumOutline = (uid,wid,id)=>({isSuccess:true,data:id ? outline : {...outline,node:null}});
  `],
  [/hooks\/useLearningResume$/, 'export const useLearningResume=()=>({read:{}});'],
  // Keep the native adapter, including its final-result handling. The English
  // dev worker normally opens a physical microphone before any input arrives.
  [/^\.\/studentLiveInput\.js$/, "export {browserInput as studentLiveInput} from '@/lib/studentLiveInput';"],
];

const result = await build({
  stdin:{contents:entry,resolveDir:root,loader:'jsx'},absWorkingDir:root,
  bundle:true,write:false,outdir:'review',jsx:'automatic',alias:{'@':resolve(root,'src')},
  define:{'import.meta.env':'{"DEV":true,"PROD":false}','process.env.NODE_ENV':'"production"','import.meta.url':JSON.stringify(origin+'/review.js')},
  loader:{'.woff2':'dataurl','.woff':'dataurl','.ttf':'dataurl'},
  plugins:[{name:'conversation-fixtures',setup(builder) {
    builder.onResolve({filter:/^\/fonts\/[\w-]+\.woff2$/},({path})=>({path:resolve(root,'public'+path)}));
    for (const [filter,contents] of fixtures) {
      builder.onResolve({filter},({path})=>({path,namespace:'fixture',pluginData:contents}));
    }
    builder.onLoad({filter:/.*/,namespace:'fixture'},({pluginData})=>({contents:pluginData,resolveDir:root}));
    builder.onResolve({filter:/\.js\?raw$/},({path})=>({path:resolve(root,'src',path.slice(2,-4)),namespace:'raw'}));
    builder.onLoad({filter:/.*/,namespace:'raw'},async({path})=>({contents:await readFile(path,'utf8'),loader:'text'}));
  }}],
});
const asset = suffix => result.outputFiles.find(file=>file.path.endsWith(suffix)).text;
const components = ['student/StudentAsk','student/AskAnswer','student/StudentLive',
  'student/BuildConversation','ui/dialog','ui/WorkspaceFeedback','ui/ProductAction'];
const sources = await Promise.all(components.map(name=>readFile(resolve(root,'src/components/'+name+'.jsx'),'utf8')));
const base = await postcss([tailwindcss({content:[{raw:[entry,...sources].join('\n'),extension:'jsx'}]})])
  .process('@tailwind base;@tailwind utilities;',{from:undefined});
const css = base.css + asset('.css') + `
  .review-nav {display:flex;align-items:center;gap:24px;padding:4px 20px;background:var(--v-surface);border-bottom:1px solid var(--v-border)}
  .review-nav .student-live {margin-inline-start:auto}
`;
const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<link rel="stylesheet" href="/review.css"></head><body><div id="root"></div><script src="/review.js"></script></body></html>';

// No real microphone, device voice or audio playback. Feed the same cumulative
// events used by native recognition and observe the actual speech queue.
function syntheticDevices() {
  if (window !== window.top) return;
  window.plannerCalls = window.micStarts = window.cancelled = 0;
  window.spoken = [];
  let mic, speech;
  window.SpeechRecognition = class {
    processLocally = false;
    results = [];
    start() {
      if (!this.processLocally) throw Error('Local capture required');
      window.micStarts++;
      mic = this;
      this.onaudiostart();
    }
    abort() { if (mic === this) mic = null; }
  };
  window.dictate = text => {
    if (!mic) throw Error('No open microphone');
    mic.onspeechstart();
    const resultIndex = mic.results.length;
    mic.onresult({resultIndex,results:[...mic.results,[{transcript:text.slice(0,4)}]]});
    mic.onspeechend();
    mic.results.push(Object.assign([{transcript:text}],{isFinal:true}));
    mic.onresult({resultIndex,results:mic.results});
  };
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window,'speechSynthesis',{value:{
    getVoices:()=>[{lang:'en-IN',localService:true}],
    get speaking() { return !!speech; },
    speak(item) { window.spoken.push(item.text); speech = item; item.onstart(); },
    cancel() { if (speech) window.cancelled++; speech = null; },
  }});
  window.finishSpeech = () => { const item = speech; speech = null; item?.onend(); };
}

const question = 'How can I count a daily reading streak?';
const follow = 'Show the formula and a small code sample.';
const slow = 'Explain the full history in detail.';
const correction = 'Keep it to one sentence instead.';
const retryPrompt = 'How can I remember my next reading day?';
const recovered = 'Try marking your next reading day on a calendar.';
const create = 'Build my reading counter with an Add button.';
const change = 'Add a Reset button.';
const double = 'Make Add count two days at a time.';
const cancelled = 'Make the heading purple.';
const answer = 'What does Add do?';
const counter = (reset,purple,step) => `<!doctype html><title>Reading streak</title><style>
  body{margin:8%;font:17px system-ui;color:#182836}h1{font-size:1.45rem;color:${purple?'#7442bb':'inherit'}}
  output{display:block;font-size:3rem;margin-block:18px}button{padding:12px 18px;font:inherit;border:0;border-radius:12px;background:#146044;color:white}
  #reset{margin-left:12px;background:#e6f1ed;color:#16533e}
  </style><h1>Reading streak</h1><output id="days">0</output>
  <button id="plus">Add</button>${reset?'<button id="reset">Reset</button>':''}
  <script>const days=document.querySelector('#days');
  document.querySelector('#plus').addEventListener('click',()=>{days.textContent=Number(days.textContent)+${step}});
  ${reset?"document.querySelector('#reset').addEventListener('click',()=>{days.textContent=0});":''}</script>`;

const requests = [], errors = [], checks = [], screenshots = [];
const delays = new Map([[slow,Promise.withResolvers()],[cancelled,Promise.withResolvers()]]);
async function agent(route) {
  const request = route.request();
  const body = request.postDataJSON();
  const {mode,messages} = body;
  if (request.method() !== 'POST' || request.headers()['x-visionary-account'] !== uid ||
      !['ask','build'].includes(mode) || messages.at(-1)?.role !== 'user') {
    errors.push('Unexpected agent request');
    return route.fulfill({status:400});
  }
  requests.push(body);
  const text = messages.at(-1).content;
  if (delays.has(text)) await delays.get(text).promise;
  const events = [];
  if (mode === 'ask') {
    if (text === retryPrompt && requests.filter(row=>row.messages.at(-1).content===text).length===1) {
      return route.fulfill({status:503,json:{code:'unavailable'}});
    }
    const reply = text === retryPrompt ? recovered :
      text === question ? 'Add one day to your streak each time you read. Start over if you miss a day.' :
      text === follow ? 'Use $n+1$ for the next count.\n\n```js\nconst next = days + 1;\n```' :
      text === slow ? 'Superseded response' : 'Add one for each day you read.';
    events.push({delta:reply.slice(0,8)},{delta:reply.slice(8)});
  } else if (text === answer) {
    events.push({tool:{name:'answer',reply:'Add increases your count by one.'}});
  } else {
    const purple = text === cancelled;
    const previous = body.files?.['index.html'] || '';
    const reset = text === change || previous.includes('id="reset"');
    const step = text === double || previous.includes('Number(days.textContent)+2') ? 2 : 1;
    events.push({tool:{name:'edit',plan:purple?'Update the title color.':text===double?'Change the increment to two.':reset?'Add a reset control.':'Create an interactive reading counter.',
      writes:{'index.html':counter(reset,purple,step)},checks:[{click:'#plus',expect:String(step)},...(reset?[{click:'#reset',expect:'0'}]:[])],
      reply:purple?'The heading is purple.':text===double?'Add now counts by two.':reset?'Reset is ready.':'The reading counter is ready.'}});
  }
  const stream = [...events,{done:true}].map(event=>JSON.stringify(event)+'\n').join('');
  await route.fulfill({contentType:'application/x-ndjson',body:stream});
}

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.CHROME_PATH || (existsSync(edge) && edge);
const browser = await chromium.launch({
  ...(executablePath ? {executablePath} : {channel:'msedge'}),headless:true,timeout:90000,
  args:['--disable-background-networking','--disable-gpu','--no-first-run','--disable-extensions','--use-fake-device-for-media-stream'],
});
const desktop = {width:1280,height:850};
const tablet = {width:820,height:1024};
const phone = {width:390,height:844};
let page;
try {
  await mkdir(dir,{recursive:true});
  page = await browser.newPage({viewport:desktop,reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.addInitScript(syntheticDevices);
  const projectId='9da591e6-8a4f-434b-aeab-a630a3b241ad';
  let published, transfers=0;
  await page.route('**/*', async route=>{
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/auth/csrf') return route.fulfill({json:{token:'fixture'}});
    if (url.pathname === '/api/workspaces/personal/apps/projects/items') {
      if (++transfers === 1) return route.fulfill({status:413,json:{code:'request_too_large'}});
      const {content,name}=route.request().postDataJSON();
      published={item:{id:projectId,kind:'project',name},revision:1,content,capabilities:{edit:true}};
      return route.fulfill({json:published});
    }
    if (url.pathname === '/api/workspaces/personal/apps/items/'+projectId && published)
      return route.fulfill({json:published});
    if (url.pathname === '/review.css') return route.fulfill({contentType:'text/css',body:css});
    if (url.pathname === '/review.js') return route.fulfill({contentType:'application/javascript',body:asset('.js')});
    if (['/dashboard/ask','/dashboard/build'].includes(url.pathname)) return route.fulfill({contentType:'text/html',body:html});
    if (url.pathname === '/lesson-audio.local/en/index.json') return route.fulfill({json:{version:1,locale:'en',lines:['Fixture']}});
    if (url.pathname === '/__visionary/agent/turn') return agent(route);
    if (url.pathname !== '/favicon.ico') errors.push('Unexpected route: '+url.pathname);
    return route.abort();
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const phase = name => page.locator('.student-live[data-state-live="'+name+'"]').waitFor();
  const speak = text => page.evaluate(value=>window.dictate(value),text);
  const field = page.locator('.sa-compose textarea,.sb-prompt textarea');
  const send = async text => { await field.fill(text); await button('Send').click(); };
  const live = async name => {
    if (!await page.locator('.sl-panel').isVisible()) await page.locator('.student-live').click();
    await page.locator('.sl-panel').getByRole('button',{name,exact:true}).click();
  };
  const shot = async (name,size=desktop) => {
    await page.setViewportSize(size);
    await page.evaluate(async()=>{ await document.fonts.ready; await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); });
    const overflow = await page.evaluate(()=>[document.documentElement,document.querySelector('#main')]
      .some(element=>element.scrollWidth>element.clientWidth+1));
    assert.equal(overflow,false,'Horizontal overflow in '+name);
    await page.screenshot({path:resolve(dir,name+'.png'),animations:'disabled'});
    screenshots.push(name+'.png');
  };
  const check = name => {
    assert.deepEqual(errors,[]);
    checks.push(name);
    console.log('Passed:',name);
  };
  const ask = origin+'/dashboard/ask';
  const preview = page.frameLocator('.sb-output iframe');
  const verified = () => page.locator('.sb-test').getByText('Check passed',{exact:true}).waitFor();
  const alreadySent = text => requests.filter(request=>request.messages.at(-1).content === text);
  const outgoing = text => page.waitForRequest(request=>request.url()===origin+'/__visionary/agent/turn' &&
    request.postDataJSON().messages.at(-1)?.content===text);

  await page.goto(ask);
  await field.waitFor();
  await shot('ask-start');
  await send(question);
  await button('Open in Build').waitFor();
  const thread = new URL(page.url()).searchParams.get('thread');
  assert.ok(thread);
  assert.equal(requests.length,1);
  assert.equal(requests[0].mode,'ask');
  assert.equal(requests[0].messages[0].content,question);
  assert.equal(await page.evaluate(()=>window.micStarts),0);
  await live('Start Live');
  await phase('listening');
  await live('Dismiss');
  const draft = 'A draft I have not sent yet';
  await field.fill(draft);
  await speak(follow);
  await phase('speaking');
  await page.locator('.sa-message .katex').first().waitFor();
  await page.locator('.sa-code pre').waitFor();
  assert.equal(await field.inputValue(),draft);
  assert.deepEqual(requests[1].messages.map(item=>item.role),['user','assistant','user']);
  assert.equal(requests[1].messages.at(-1).content,follow);
  assert.equal(await page.locator('.sa-user').count(),2);
  await shot('ask-live');
  check('Typed and spoken Ask share one thread. Formulas and code render. An unsent draft survives voice.');

  const requestStarted = outgoing(slow);
  await speak(slow);
  await requestStarted;
  await phase('processing');
  await speak(correction);
  await phase('speaking');
  delays.get(slow).resolve();
  await page.locator('.sa-message').getByText('Reply stopped',{exact:true}).waitFor();
  const lastAsk = alreadySent(correction);
  assert.equal(lastAsk.length,1);
  assert.ok(lastAsk[0].messages.every(message=>message.content!==slow));
  assert.equal(await page.locator('.sa-user').count(),4);
  assert.equal(await page.getByText('Superseded response').count(),0);
  assert.equal(await page.evaluate(()=>window.cancelled),1);
  assert.equal(await page.evaluate(()=>window.spoken.length),2);
  await page.evaluate(()=>window.finishSpeech());
  await phase('listening');
  await shot('ask-tablet',tablet);
  await shot('ask-mobile',phone);
  await page.setViewportSize(desktop);
  check('Barge-in cancels audio and pending work without replaying interrupted content.');

  await button('Open in Build').click();
  await page.locator('.sb-source').filter({hasText:'From Ask'}).waitFor();
  assert.match(new URL(page.url()).search,/^\?ask=[a-f0-9-]{36}$/);
  assert.ok((await field.inputValue()).trim());
  assert.equal(requests.length,4,'Opening Build must not send the project.');
  await page.locator('.sb-origin summary').click();
  assert.ok((await page.locator('.sb-origin').innerText()).includes(correction));
  assert.ok(!(await page.locator('.sb-origin').innerText()).includes(draft));
  await page.locator('.sb-origin summary').click();
  await shot('build-handoff');
  await send(create);
  await verified();
  await phase('speaking');
  const project = new URL(page.url()).searchParams.get('buildId');
  assert.ok(project);
  const firstBuild = alreadySent(create);
  assert.equal(firstBuild.length,1);
  assert.equal(firstBuild[0].mode,'build');
  assert.ok(firstBuild[0].messages.some(message=>message.content===correction));
  assert.ok(firstBuild[0].messages.every(message=>![slow,draft].includes(message.content)));
  assert.equal(await page.locator('.sb-output iframe').getAttribute('sandbox'),'allow-scripts');
  await preview.locator('#plus').click();
  assert.equal(await preview.locator('#days').innerText(),'1');
  await shot('build-preview');
  check('Ask transfers only completed turns by opaque reference. A reviewed prompt creates an interactive sandboxed preview.');

  await speak(answer);
  await phase('speaking');
  await page.locator('.sb-thread').getByText('Add increases your count by one.').waitFor();
  assert.equal(alreadySent(answer).length,1);
  assert.ok(alreadySent(answer)[0].files['index.html']);
  await send(change);
  await preview.locator('#reset').waitFor();
  await phase('speaking');
  await preview.locator('#plus').click();
  assert.equal(await preview.locator('#days').innerText(),'1');
  await preview.locator('#reset').click();
  assert.equal(await preview.locator('#days').innerText(),'0');
  assert.equal(alreadySent(change).length,1);
  assert.equal(await page.evaluate(()=>window.plannerCalls),0);
  assert.equal(await page.evaluate(()=>window.micStarts),1);
  await page.evaluate(()=>window.finishSpeech());
  await phase('listening');
  await shot('build-change');
  check('Build handles a spoken question and a typed edit in the same project without a planner call or a second mic.');

  await field.fill('A pending typed edit');
  await speak(double);
  await phase('speaking');
  await page.locator('.sb-thread').getByText('Add now counts by two.').waitFor();
  await verified();
  assert.equal(new URL(page.url()).searchParams.get('buildId'),project);
  assert.equal(await field.inputValue(),'A pending typed edit');
  await field.fill('');
  const spokenEdits = alreadySent(double);
  assert.equal(spokenEdits.length,1);
  assert.equal(spokenEdits[0].messages.filter(row=>row.role==='user' && row.content===double).length,1);
  assert.match(spokenEdits[0].files['index.html'],/id="reset"/);
  assert.equal(await page.evaluate(()=>window.spoken.filter(line=>line==='Add now counts by two.').length),1);
  await preview.locator('#plus').click();
  assert.equal(await preview.locator('#days').innerText(),'2');
  await shot('build-voice-edit');
  await preview.locator('#reset').click();
  assert.equal(await preview.locator('#days').innerText(),'0');
  await page.evaluate(()=>window.finishSpeech());
  await phase('listening');
  assert.equal(await page.evaluate(()=>window.plannerCalls),0);
  assert.equal(await page.evaluate(()=>window.micStarts),1);
  await shot('build-tablet',tablet);
  await shot('build-mobile',phone);
  await button('Change').click();
  assert.ok(await field.evaluate(node=>node===document.activeElement));
  await shot('build-mobile-chat',phone);
  await page.setViewportSize(desktop);
  check('One spoken Build edit changes Add from one to two, retains Reset and speaks a single confirmation.');

  const editing = outgoing(cancelled);
  await speak(cancelled);
  await editing;
  await button('Stop').click();
  await phase('listening');
  delays.get(cancelled).resolve();
  await page.locator('.sb-interruption').waitFor();
  await live('Mute microphone');
  await phase('muted');
  await live('Pause Live');
  await phase('paused');
  await live('Resume Live');
  await phase('muted');
  assert.equal(await page.evaluate(()=>window.micStarts),1);
  await live('Unmute microphone');
  await phase('listening');
  await page.evaluate(()=>{window.dispatchEvent(new Event('offline'));});
  await phase('reconnecting');
  await page.evaluate(()=>{window.dispatchEvent(new Event('online'));});
  await phase('listening');
  await live('End Live');
  await phase('ended');
  check('Live retains mute across pause and resume, reconnects after an offline event, and ends cleanly.');
  await page.reload();
  await page.locator('.sb-interruption').waitFor();
  await preview.locator('#reset').waitFor();
  await preview.locator('#plus').click();
  assert.equal(await preview.locator('#days').innerText(),'2');
  assert.equal(alreadySent(cancelled).length,1);
  await shot('build-interrupted');
  await page.getByRole('link',{name:'All builds'}).click();
  const saved = page.locator('.sb-saved-link').filter({hasText:'Reading streak'});
  await saved.waitFor();
  await page.reload();
  await saved.click();
  await preview.locator('#reset').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('buildId'),project);
  await button('Files').click();
  assert.match(await page.getByLabel('index.html',{exact:true}).inputValue(),/id="reset"/);
  await button('Preview').click();
  await button('Resume').click();
  await page.locator('.sb-thread').getByText('The heading is purple.').waitFor();
  assert.equal(await preview.locator('h1').evaluate(node=>getComputedStyle(node).color),'rgb(116, 66, 187)');
  assert.equal(alreadySent(cancelled).length,2);
  assert.deepEqual(alreadySent(cancelled)[1].messages,alreadySent(cancelled)[0].messages);
  await shot('build-resumed');
  check('A stopped project survives reload and library reopen. Explicit Resume retries the interrupted request once.');

  await page.locator('.sb-source').filter({hasText:'From Ask'}).click();
  await page.locator('.sa-code').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('thread'),thread);
  assert.equal(await field.inputValue(),draft);
  await button('New chat').click();
  await page.locator('.student-ask[data-empty=true]').waitFor();
  await page.reload();
  await field.fill('An unsent question on the new chat');
  await button('History').click();
  await page.locator('.sa-history a').filter({hasText:question}).click();
  await page.locator('.sa-code').waitFor();
  assert.equal(await page.locator('.sa-user').count(),4);
  await page.goBack();
  await page.locator('.student-ask[data-empty=true]').waitFor();
  assert.equal(await field.inputValue(),'An unsent question on the new chat');
  await field.fill('A new revision');
  await button('History').click();
  await page.locator('.sa-history a').filter({hasText:'A new revision'}).waitFor();
  await page.keyboard.press('Escape');
  check('History reopens a saved conversation. Back restores the newer draft and allows the next revision.');

  await button('New chat').click();
  await page.locator('.student-ask[data-empty=true]').waitFor();
  await send(retryPrompt);
  await page.locator('.sa-answer [role=alert]').waitFor();
  assert.equal(alreadySent(retryPrompt).length,1);
  assert.equal(await page.locator('.sa-user').count(),1);
  assert.equal(await page.locator('.sa-answer').count(),1);
  const retryThread = new URL(page.url()).searchParams.get('thread');
  assert.ok(retryThread && retryThread!==thread);
  await shot('ask-retry');
  await button('Try again').click();
  await page.locator('.sa-answer').getByText(recovered,{exact:true}).waitFor();
  await button('Open in Build').waitFor();
  assert.equal(await page.locator('.sa-user').count(),1);
  assert.equal(await page.locator('.sa-answer').count(),1);
  await page.reload();
  await page.locator('.sa-answer').getByText(recovered,{exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('thread'),retryThread);
  assert.equal(await page.locator('.sa-user p').innerText(),retryPrompt);
  assert.equal(await page.locator('.sa-answer').count(),1);
  assert.equal(await page.locator('.sa-answer [role=alert]').count(),0);
  const attempts = alreadySent(retryPrompt);
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[1].messages,attempts[0].messages);
  check('A failed Ask request retries once in the same chat and survives reload as one question and one answer.');

  await page.locator('.review-nav a[href="/dashboard/build"]').click();
  const picker = page.getByLabel('Project subject');
  assert.equal(await picker.inputValue(),'');
  const personal = 'Create my own independent reading counter';
  await send(personal);
  await verified();
  const fromScratch = alreadySent(personal)[0];
  assert.equal(fromScratch.messages.length,1);
  assert.ok(!fromScratch.context);
  await button('Save to Projects').click();
  await page.getByText('Too large for Projects. Download the ZIP or reduce your files.').waitFor();
  await button('Save to Projects').click();
  await page.getByText('Saved to Projects.').waitFor();
  assert.equal(transfers,2);
  assert.ok(published.content.buildFiles['index.html']);
  assert.ok(!JSON.stringify(published.content).includes(personal));
  assert.match(await page.getByRole('link',{name:'Files',exact:true}).getAttribute('href'),new RegExp(projectId));
  await page.goto(origin+'/dashboard/build?buildApp='+projectId);
  await page.locator('.sb-thread').getByText(personal).waitFor();
  await preview.locator('#plus').waitFor();
  assert.equal(alreadySent(personal).length,1);
  check('Projects size feedback, explicit save, Files link and reopening the authorized project preserve the private conversation locally.');
  await page.getByRole('link',{name:'All builds'}).click();
  await picker.selectOption(physics);
  await page.locator('.sb-source').filter({hasText:'Physics'}).waitFor();
  await shot('build-subject');
  const subject = 'Make a counter for experiments in this subject';
  await send(subject);
  await verified();
  assert.match(alreadySent(subject)[0].context,/Physics/);
  assert.equal(alreadySent(subject)[0].messages.length,1);
  assert.equal(await page.evaluate(()=>window.plannerCalls),0);
  check('Fresh personal and subject projects keep separate histories and only the selected subject is shared.');
  await writeFile(resolve(dir,'report.json'),JSON.stringify({
    scope:'Isolated student screens with synthetic identity, model responses, curriculum and speech devices',
    checks,screenshots,
  },null,2));
} catch (error) {
  console.error('Agent turns',requests.map(row=>[row.mode,row.messages.at(-1)?.content,row.feedback]));
  console.error('Route',page?.url(),await page?.evaluate(()=>({
    draft:document.querySelector('textarea')?.value, plannerCalls:window.plannerCalls,
    status:document.querySelector('.student-live')?.dataset.stateLive,
    storage:Object.keys(localStorage),
  })).catch(()=>null));
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText({timeout:2500}).catch(()=>'' )).slice(-1200));
  throw error;
} finally {
  for (const task of delays.values()) task.resolve();
  await browser.close();
}
