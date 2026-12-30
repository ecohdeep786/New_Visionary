import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { blueprints, planSketch, sketchDocument, validSketch } from '../src/lib/buildSketch.js';
import { builderCopy } from '../src/lib/studentBuildCopy.js';

const runtime=readFileSync(new URL('../src/lib/buildRuntime.js',import.meta.url),'utf8');

// The trusted runtime is the same file used by the opaque iframe. No student
// text or downloaded document is evaluated by this test.
function runPreview(spec,locale) {
  const html=sketchDocument(spec,runtime,locale);
  const json=html.match(/<script type="application\/json" id="project">(.+?)<\/script>/s)[1];
  class Control {
    constructor(tag) { this.tag=tag; }
    children=[];
    classList={toggle(){}};
    style={setProperty(name,value){ this[name]=value; }};
    selectedIndex=0;
    get firstElementChild(){return this.children[0];}
    get valueAsNumber(){return this.value==='' ? NaN : Number(this.value);}
    append(child){this.children.push(child);child.parentElement=this;}
    replaceChildren(){this.children=[];}
    setAttribute(key,value){this[key]=value;}
    dispatchEvent(event){this['on'+event.type]?.();}
    click(){
      if(this.tag==='summary') this.parentElement.open=true;
      if(this.type==='checkbox'){ this.checked=!this.checked; this.onchange(); }
      this.onclick?.();
    }
    find(tag){return this.children.flatMap(child=>[...(child.tag===tag?[child]:[]),...child.find(tag)]);}
  }
  const root=new Control('main');
  const messages=[];
  const document={ documentElement:{lang:locale},head:new Control('head'),body:new Control('body'),
    getElementById:()=>({textContent:json}), querySelector:()=>root, createElement:tag=>new Control(tag) };
  const window={parent:{postMessage:value=>messages.push(value)}};
  runInNewContext(runtime,{document,window,Event});
  assert.equal(messages.find(message=>message.type==='visionary-project-tested')?.ok,true,spec.kind+' '+locale);
  assert.equal(document.title,spec.title);
  return root;
}

for(const locale of ['en','hi','bn']) {
  test(locale+' project choices render, pass their control checks and accept a reset change',()=>{
    const t=builderCopy(locale);
    for (const [kind,[title]] of Object.entries(blueprints)) {
      const initial=planSketch(t(title),{locale}).spec;
      assert.equal(initial.kind,kind);
      assert.ok(validSketch(initial));
      const {spec}=planSketch(t('Try “Add a reset button”'),{locale,previous:initial});
      assert.equal(spec.reset,true);
      assert.equal(initial.reset,false);
      const root=runPreview(spec,locale);
      assert.equal(root.find('button').at(-1).textContent,t('Reset'));
      if(kind==='capacitor'){
        const input=root.find('input')[1];
        const output=root.find('output')[0];
        const value=output.value;
        input.value='3';
        input.dispatchEvent(new Event('input'));
        assert.notEqual(output.value,value);
        assert.equal(root.find('label')[1].textContent,t('Gap'));
        root.find('button').at(-1).click();
        assert.equal(root.find('output')[0].value,value);
        assert.equal(planSketch(t('Try “Make it green”'),{locale,previous:spec}).spec.color,'green');
      }
    }
  });
}

test('preview language is allowlisted and never changes the shared project schema',()=>{
  const spec=planSketch('Calculator').spec;
  assert.ok(sketchDocument(spec,runtime,'hi').includes('<html lang="hi">'));
  assert.ok(sketchDocument(spec,runtime,'invalid').includes('<html lang="en">'));
  assert.equal(spec.words,undefined);
  assert.ok(validSketch(spec));
});
