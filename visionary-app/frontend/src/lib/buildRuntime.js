// Loaded as trusted text in the isolated preview and the exported HTML file.
// No networking, evaluation, storage access or student-supplied markup.
(() => {
  const spec = JSON.parse(document.getElementById('project').textContent);
  const t = key => spec.words?.[key] ?? key;
  const lang = document.documentElement.lang || 'en';
  const main = document.querySelector('main');
  document.title = spec.title;
  const style = document.createElement('style');
  style.textContent = `
    *{box-sizing:border-box}body{font:1rem/1.5 system-ui,"Noto Sans Devanagari","Noto Sans Bengali",sans-serif;margin:0;color:#18233c;background:#f7f9fd;--panel:white;--edge:#d4deed;--soft:#edf2f9;--accent:${spec.accent}}
    body.dark{color-scheme:dark;color:#f1f5ff;background:#172236;--panel:#222f46;--edge:#50647e;--soft:#2e405c}
    main{margin:0 auto;padding:clamp(16px,4.5vw,32px);max-width:720px;overflow-wrap:anywhere}
    h1{font-size:clamp(22px,5vw,32px);line-height:1.18;letter-spacing:-.03em;margin:0 0 10px}
    h1:lang(hi),h1:lang(bn){line-height:1.42;letter-spacing:normal}
    .embedded h1{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
    p{margin:0 0 14px} h1:before{content:'';display:block;width:36px;height:5px;background:var(--accent);margin-bottom:14px;border-radius:4px}
    button,input,select{font:inherit;color:inherit;border:1px solid var(--edge);border-radius:12px;min-height:44px;background:var(--panel);padding:8px 12px;min-width:0;max-width:100%}
    button,summary,label{cursor:pointer}button{font-weight:500}button:first-of-type{background:var(--accent);color:white;border-color:transparent}
    section,form,label{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-top:10px}label{justify-content:space-between}
    label input[type=range]{width:100%;padding:0;margin:0;height:44px;min-height:44px;accent-color:var(--accent)}
    input[type=checkbox]{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
    input[type=number],section input{flex:1 1 60px;width:3rem}
    label:has(input[type=checkbox]){min-height:44px;justify-content:flex-start;margin-top:0;flex-wrap:nowrap}
    input[type=checkbox]{flex:none}
    .lab-output{display:flex;align-items:center;gap:1rem;background:var(--panel);padding:1rem;border-radius:16px;border:1px solid var(--edge)}
    .lab-output output{flex:1 1 auto;margin:0;padding:0;background:none;min-width:0}
    .plates{display:flex;align-items:stretch;justify-content:center;flex:none;gap:var(--gap);height:var(--plate);width:6rem}
    .plates b{display:grid;place-items:center;background:var(--accent);color:white;width:1rem;border-radius:.25rem}
    .plates b:first-child{background:#b63839}
    @media(max-width:23rem){.lab-output{flex-direction:column;align-items:stretch;gap:.6rem}.plates{align-self:center}}
    article,details{background:var(--panel);border:1px solid var(--edge);border-radius:16px;padding:14px;margin:10px 0}
    details p{margin:12px 0 0}summary{font-weight:600;padding:4px}
    output{display:block;font-weight:600;font-size:1.125rem;background:var(--soft);padding:16px;border-radius:16px;margin-top:14px;font-variant-numeric:tabular-nums;white-space:pre-line}
    small{display:block;font-size:.875rem;margin-top:12px}section.bar{display:grid;grid-template-columns:1fr;height:8px;border-radius:8px;background:var(--edge)}
    .bar i{display:block;background:var(--accent);height:100%;border-radius:8px}
    :focus-visible{outline:3px solid currentColor;outline-offset:3px}`;
  document.head.append(style);
  document.body.classList.toggle('dark',spec.dark);
  document.body.classList.toggle('embedded',window.parent!==window);
  function add(tag,parent=main,text) {
    const element=document.createElement(tag);
    if (text!==undefined) element.textContent=text;
    parent.append(element);
    return element;
  }
  const button=(label,parent,act)=>{
    const element=add('button',parent,label);
    element.type='button';
    element.onclick=act;
    return element;
  };
  const graph=()=>add('i',add('section',main)).parentElement;
  function meter() {
    const bar=graph();
    bar.className='bar';
    return ratio=>{bar.firstElementChild.style.width=Math.min(100,100*ratio)+'%';};
  }
  const format=value=>Number(value.toPrecision(5)).toLocaleString(lang,{maximumSignificantDigits:5});
  function render(check) {
    main.replaceChildren();
    add('h1',main,spec.title);
    add('p',main,spec.description);
    const {kind,values,items}=spec;
    let passed=false;
    if (['capacitor','trolley','circuit'].includes(kind)) {
      const data={
        capacitor:[['Plate area','cm²',500],['Gap','mm',10],['Voltage','V',100]],
        trolley:[['Mass','kg',50],['Net force','N',100]],
        circuit:[['Voltage','V',100],['Resistance','Ω',100]],
      }[kind];
      const display=add('div');
      display.className='lab-output';
      const output=add('output',display);
      const fill=meter();
      let plates;
      if(kind==='capacitor'){
        plates=add('div',display);
        plates.className='plates';
        plates.setAttribute('aria-hidden','true');
        add('b',plates,'+');
        add('b',plates,'−');
      }
      const controls=data.map(([key,unit,max],index)=>{
        const row=add('label',main,t(key));
        const reading=add('strong',row);
        const control=add('input',row);
        Object.assign(control,{type:'range',min:1,max,step:Number.isInteger(values[index])?1:'any',value:values[index]});
        control.oninput=refresh;
        return {control,reading,unit};
      });
      function refresh() {
        const [a,b,v]=controls.map(({control,reading,unit})=>{
          reading.textContent=format(Number(control.value))+' '+unit;
          control.setAttribute('aria-valuetext',reading.textContent);
          return Number(control.value);
        });
        if (kind==='capacitor') {
          const c=0.88541878128*a/b;
          plates.style.setProperty('--gap',(4+b*5)+'px');
          plates.style.setProperty('--plate',(30+Math.sqrt(a)*2)+'px');
          output.value=format(c)+' pF · '+format(c*v)+' pC\n'+t('Stored energy')+' '+format(c*v*v/2)+' pJ';
          fill(c/442.71);
        } else if (kind==='trolley') {
          output.value=format(b/a)+' m/s² · '+format(4.5*b/a)+' m '+t('after 3 s');
          fill(b/a/100);
        } else {
          output.value=format(a/b)+' A · '+format(a*a/b)+' W';
          fill(a/b/100);
        }
      }
      add('small',main,t({
        capacitor:'Ideal plates in vacuum. C = ε₀A / d, Q = CV and U = CV² / 2. The bar shows capacitance.',
        trolley:'Constant net force. The bar shows acceleration, a = F / m. Distance from rest is ½at².',
        circuit:'An ideal resistor at constant temperature. The bar shows current, I = V / R. Power is VI.',
      }[kind]));
      refresh();
      if (check) {
        const before=output.value;
        const test=controls[1].control;
        test.value=test.value==='1'?2:1;
        test.dispatchEvent(new Event('input'));
        passed=before!==output.value && !/NaN|Infinity/.test(output.value);
      }
    } else if (kind==='list') {
      const rows=add('div');
      const output=add('output');
      const fill=meter();
      const tasks=[];
      function refresh(){
        const count=tasks.filter(item=>item.checked).length;
        output.value=t('{done} of {total} complete').replace('{done}',format(count)).replace('{total}',format(tasks.length));
        fill(count/tasks.length);
      }
      function task(text) {
        const label=add('label',add('article',rows));
        const box=add('input',label);
        box.type='checkbox';
        box.onchange=refresh;
        add('span',label,text);
        tasks.push(box);
        refresh();
      }
      items.forEach(([name])=>task(name));
      const form=add('section'), field=add('input',form);
      field.placeholder=t('New task'); field.maxLength=240;
      field.setAttribute('aria-label',t('New task'));
      const submit=button(t('Add'),form,()=>{if(field.value.trim()) task(field.value.trim()); field.value='';});
      field.onkeydown=event=>{if(event.key==='Enter' && !event.isComposing) submit.click();};
      if (check) {
        field.value='Test'; submit.click(); tasks[0].click();
        passed=tasks.length===items.length+1 && tasks[0].checked && output.value.includes(format(1));
      }
    } else if (kind==='formula') {
      const {names,program,result}=spec.calculation;
      add('strong',main,spec.formula);
      const fields=names.map((name,index)=>{
        const input=add('input',add('label',main,name));
        Object.assign(input,{type:'number',step:'any',value:index+2});
        input.oninput=calculate;
        return input;
      });
      const output=add('output');
      function calculate(){
        const stack=[];
        for (const token of program) {
          if(typeof token==='number') stack.push(token);
          else if(typeof token==='object') stack.push(fields[token.input].valueAsNumber);
          else {
            const b=stack.pop(),a=stack.pop();
            stack.push(token==='+'?a+b:token==='-'?a-b:token==='*'?a*b:b===0?NaN:a/b);
          }
        }
        output.value=Number.isFinite(stack[0]) ? result+' = '+format(stack[0]) : t('Use numbers and avoid dividing by zero.');
      }
      calculate();
      if(check){
        fields[0].value='';
        fields[0].dispatchEvent(new Event('input'));
        passed=output.value===t('Use numbers and avoid dividing by zero.');
      }
    } else if (kind==='calculator') {
      const row=add('section');
      const left=add('input',row), op=add('select',row), right=add('input',row), output=add('output');
      for (const [field,name,value] of [[left,'First number',12],[right,'Second number',3]]) {
        Object.assign(field,{type:'number',step:'any',value});
        field.setAttribute('aria-label',t(name)); field.oninput=calculate;
      }
      op.setAttribute('aria-label',t('Operation'));
      for (const symbol of ['+','−','×','÷']) add('option',op,symbol);
      op.onchange=calculate;
      function calculate(){
        const a=left.valueAsNumber,b=right.valueAsNumber;
        const answer=[a+b,a-b,a*b,a/b][op.selectedIndex];
        output.value=op.selectedIndex===3 && b===0?t('Cannot divide by zero'):Number.isFinite(answer)?format(answer):t('Enter two numbers');
      }
      calculate();
      if(check) {
        passed=output.value===format(15);
        op.selectedIndex=3;right.value='0';right.dispatchEvent(new Event('input'));
        passed=passed && output.value===t('Cannot divide by zero');
      }
    } else if (kind==='counter') {
      const output=add('output'),fill=meter(),row=add('section');
      let count=0;
      function refresh(){output.value=format(count)+' / '+format(values[0])+(count>=values[0]?' · '+t('Goal reached!'):'');fill(count/values[0]);}
      const increase=button(t('Add one'),row,()=>{count++;refresh();});
      button(t('Undo'),row,()=>{count=Math.max(0,count-1);refresh();});
      refresh();
      if (check){increase.click();passed=count===1 && output.value.startsWith(format(1)+' /');}
    } else if (kind==='cards'){
      const output=add('output'),row=add('section');
      let index=0, back=false;
      function refresh(){
        output.value=format(index+1)+' / '+format(items.length)+'\n'+items[index][Number(back)];
        flip.textContent=back?t('Show question'):t('Show answer');
      }
      const flip=button(t('Show answer'),row,()=>{back=!back;refresh();});
      button(t('Next card'),row,()=>{index=(index+1)%items.length;back=false;refresh();});
      refresh();
      if(check){flip.click();passed=back && output.value.endsWith(items[0][1]);}
    } else if (kind==='page'){
      for (const [key,value] of items) {
        const details=add('details');
        const title=add('summary',details,key);
        add('p',details,value);
        if(check){title.click();passed=details.open;}
      }
    }
    if(spec.reset) button(t('Reset'),add('section'),()=>render(false));
    return passed;
  }
  const ok=render(true);
  render(false);
  if(window.parent!==window) {
    window.parent.postMessage({type:'visionary-project-tested',ok},'*');
    const reportSize=()=>window.parent.postMessage({type:'visionary-project-size',height:main.offsetHeight},'*');
    reportSize();
    if ('ResizeObserver' in window) new ResizeObserver(reportSize).observe(main);
  }
})();
