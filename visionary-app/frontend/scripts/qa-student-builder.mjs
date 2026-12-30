// Isolated interaction check for the *same* standalone files used in Build.
// No alternate product origin, account, network listener or workspace writes.
import { chromium, firefox, webkit } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { blueprints, planSketch, sketchDocument } from '../src/lib/buildSketch.js';

const runtime=await readFile(new URL('../src/lib/buildRuntime.js',import.meta.url),'utf8');
const engine=process.argv[2] || 'chromium';
const browser=await ({chromium,firefox,webkit})[engine].launch(
  engine==='chromium' && process.platform==='win32' ? {channel:'msedge',headless:true} : {headless:true});
try {
  for(const width of [320,650,1000]) {
    const page=await browser.newPage({viewport:{width,height:680},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const shell='<style>body{margin:0}iframe{border:none;width:100%;height:600px}</style><script>window.addEventListener("message",e=>{if(e.origin==="null"&&e.data?.type==="visionary-project-tested") document.body.dataset.test=String(e.data.ok)})</script><iframe sandbox="allow-scripts"></iframe>';
    const url='http://student.localhost:5197/__test__/builder-file';
    await page.route(url,route=>route.fulfill({contentType:'text/html',body:shell}));
    await page.goto(url);
    for (const [kind,[title]] of Object.entries(blueprints)) {
      const spec=planSketch('make it green and add a reset button',{previous:planSketch(title).spec}).spec;
      const doc=sketchDocument(spec,runtime);
      await page.evaluate(html=>{delete document.body.dataset.test;document.querySelector('iframe').srcdoc=html;},doc);
      await page.waitForFunction(()=>document.body.dataset.test,undefined,{timeout:30000});
      assert.equal(await page.locator('body').getAttribute('data-test'),'true',kind);
      const frame=page.frameLocator('iframe');
      const heading=frame.getByRole('heading',{name:spec.title,exact:true});
      await heading.waitFor({timeout:30000});
      assert.equal(await heading.evaluate(el=>el.ownerDocument.documentElement.scrollWidth<=el.ownerDocument.documentElement.clientWidth),true,kind);
      if (kind==='capacitor') {
        const output=frame.locator('output');
        assert.match(await output.innerText(),/^44\.271 pF/);
        await frame.getByRole('slider',{name:/Gap/}).press('ArrowRight');
        assert.match(await output.innerText(),/^29\.514 pF/);
      }
      if (kind==='formula') {
        await frame.getByRole('spinbutton',{name:'speed'}).fill('15');
        await frame.getByRole('spinbutton',{name:'time'}).fill('4');
        assert.equal(await frame.locator('output').innerText(),'distance = 60');
      }
      await frame.getByRole('button',{name:'Reset'}).click();
      if (kind==='capacitor') assert.match(await frame.locator('output').innerText(),/^44\.271 pF/);
    }
    assert.deepEqual(errors,[]);
    console.log(engine,width+'px',Object.keys(blueprints).length,'apps checked');
    await page.close();
  }
} finally {await browser.close();}
