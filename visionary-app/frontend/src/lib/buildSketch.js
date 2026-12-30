import { compileFormula, requestedFormula } from './buildFormula.js';
import { builderCopy, previewLabels } from './studentBuildCopy.js';

// A constrained plan can be generated on the device. A provider may propose
// the same data contract. Neither a prompt nor a saved file is executable.
export const blueprints = {
  capacitor: ['Capacitor lab', 'Change the plate area, gap and voltage. Compare capacitance, charge and stored energy.'],
  trolley: ['Trolley lab', 'Change the mass and force. See how far a trolley starting at rest moves in three seconds.'],
  circuit: ['Circuit lab', 'Change the voltage and resistance. Calculate current and power.'],
  list: ['Study planner', 'Add tasks, mark them complete and track how much is left.'],
  calculator: ['Calculator', 'Enter two numbers and try addition, subtraction, multiplication and division.'],
  formula: ['Formula tool', 'Choose the input values to see how the output changes.'],
  counter: ['Goal tracker', 'Count your progress towards a goal and undo a step.'],
  cards: ['Study cards', 'Flip cards to check an explanation and move between questions.'],
  page: ['My website', 'Make a one-page site with an introduction and expandable sections.'],
};

export const palette = {
  blue: '#1558ba', teal: '#077168', green: '#177042', purple: '#703eb6',
  pink: '#ad326f', red: '#ba3844', orange: '#ad4d0d', yellow: '#916000',
};
const defaults = { capacitor: [100,2,6], trolley: [4,8], circuit: [9,3], counter: [10] };
const variables = {
  capacitor: [['area',1,500],['gap',1,10],['voltage',1,100]],
  trolley: [['mass',1,50],['force',1,100]],
  circuit: [['voltage',1,100],['resistance',1,100]],
  counter: [['goal',1,1000]],
};
const text = (s,n=100) => typeof s==='string' && s.trim() && s.length<=n;
export function validSketch(value) {
  if (value?.version!==1 || typeof value.kind!=='string' || !Object.hasOwn(blueprints,value.kind) ||
      typeof value.color!=='string' || !Object.hasOwn(palette,value.color) || !text(value.title,90) ||
      typeof value.dark!=='boolean' || typeof value.reset!=='boolean' || !text(value.description,500) ||
      Object.keys(value).some(key=>!['version','kind','title','description','color','dark','reset','values','items','formula'].includes(key))) return false;
  if (value.kind==='formula' ? !compileFormula(value.formula) : value.formula!==undefined) return false;
  const ranges=variables[value.kind] || [];
  return Array.isArray(value.values) && value.values.length===ranges.length &&
    value.values.every((v,i)=>Number.isFinite(v) && (value.kind!=='counter' || Number.isInteger(v)) && v>=ranges[i][1] && v<=ranges[i][2]) &&
    Array.isArray(value.items) && value.items.length<=24 &&
    (['list','cards','page'].includes(value.kind) ? value.items.length>=1 : value.items.length===0) &&
    value.items.every(pair=>Array.isArray(pair) && pair.length===2 && text(pair[0],240) && text(pair[1],600));
}

export function lessonBlueprint(model,topic='') {
  if (model==='plates' || /capacit|संधारित्र|ধারক/i.test(topic)) return 'capacitor';
  if (model==='current' || /ohm|electric current/i.test(topic)) return 'circuit';
  if (model==='trolley' || /force|trolley|newton/i.test(topic)) return 'trolley';
  return 'cards';
}

function blueprintFor(message) {
  if (/formula|equation|सूत्र|সূত্র/i.test(message)) return 'formula';
  if (/flash\s*cards?|quiz|study cards|revision cards|questions|प्रश्न|कार्ड|কুইজ|কার্ড/i.test(message)) return 'cards';
  if (/website|web page|portfolio|blog|landing page|वेबसाइट|ওয়েবসাইট/i.test(message)) return 'page';
  if (/capacit|plates?|संधारित्र|ধারক/i.test(message)) return 'capacitor';
  if (/trolley|newton|force|acceleration|गाड़ी|ट्रॉली|ট্রলি/i.test(message)) return 'trolley';
  if (/ohm|resist(or|ance)|electric current|circuit|परिपथ|বর্তনী/i.test(message)) return 'circuit';
  if (/plan(ner)?\b|task|to[- ]?do|checklist|shopping list|schedule|timetable|सूची|योजना|তালিকা|পরিকল্পনা/i.test(message)) return 'list';
  if (/calculator|calculate|गणक|कैलकुलेटर|ক্যালকুলেটর/i.test(message)) return 'calculator';
  if (/counter|tally|tracker|goal|लक्ष्य|লক্ষ্য/i.test(message)) return 'counter';
}

function examples(kind,topic,lesson,t) {
  if (kind==='list') return [[t('Review {topic}',{topic:topic || t('my notes')}),t('Task')],[t('Try a practice question'),t('Task')]];
  if (kind==='page') return [[t('About me'),t('Write a short introduction here.')],[t('My work'),t('Describe your first project.')]];
  if (kind!=='cards') return [];
  const rows=lesson?.settings?.map((label,index)=>[lesson.input+' · '+label,lesson.results[index]]) ?? [];
  if (lesson?.question && lesson.choices?.[lesson.correct]) rows.unshift([lesson.question,lesson.choices[lesson.correct]+'. '+(lesson.why || '')]);
  const cards=rows.filter(([a,b])=>text(a,240) && text(b,600));
  return cards.length ? cards : topic ? [[t('What do I know about {topic}?',{topic:topic.slice(0,150)}), t('Edit this card in project.json to add your answer.')]] :
    [[t('Why do shadows form?'),t('An object blocks light travelling towards a surface.')],[t('What is acceleration?'),t('Change in velocity per unit time.')]];
}

export function planSketch(input,{previous,topic='',lesson,model,locale='en'}={}) {
  const message=input.trim().slice(0,500);
  const t=builderCopy(locale);
  const formula=requestedFormula(message);
  if(formula && !compileFormula(formula)) return {question:'Which formula should I use? Try “distance = speed * time”. You can combine numbers and up to six inputs with +, −, *, / and parentheses.'};
  if(formula && previous && !['calculator','formula'].includes(previous.kind))
    return {question:'Start a new build to make a separate tool from that formula.'};
  const selected=Object.keys(blueprints).find(key=>t(blueprints[key][0])===message);
  const kind=formula?'formula':previous?.kind || selected || blueprintFor(message) ||
    (/this (topic|lesson|chapter|example)|what I learned/i.test(message) && topic ? lessonBlueprint(model,topic) : null);
  if (!kind) return { question:'What should someone be able to do? Try a planner, study cards, a website, a physics lab or your own formula, like “distance = speed * time”.' };
  const [base,description]=blueprints[kind].map(label=>t(label));
  const brief=kind==='page' && !previous ? message.match(/\b(?:about|for)\s+(.{1,70})$/i)?.[1] : '';
  const spec=previous ? structuredClone(previous) : {
    version:1, kind, title:brief || (kind==='cards' && topic ? topic.slice(0,70)+' · '+base : base),
    description, color:'blue', dark:false, reset:false, values:[...(defaults[kind] || [])], items:examples(kind,topic,lesson,t),
  };
  if (kind==='formula') {
    spec.kind=kind;
    spec.formula=formula || previous?.formula || 'distance = speed * time';
    const {result}=compileFormula(spec.formula);
    if(!previous || previous.kind==='calculator') {
      spec.title=t('{result} calculator',{result:result[0].toUpperCase()+result.slice(1)});
      spec.description=description;
    }
  }
  const color=message.match(/\b(blue|teal|green|purple|pink|red|orange|yellow|violet)\b/i)?.[1].toLowerCase();
  if (color) spec.color=color==='violet'?'purple':color;
  if(locale==='hi' || locale==='bn') {
    const chosen=Object.keys(palette).find(key=>message.includes(t(key)));
    if(chosen) spec.color=chosen;
  }
  if (/\bdark\b|\bblack background\b/i.test(message)) spec.dark=true;
  if (/\blight (mode|theme|background)\b/i.test(message)) spec.dark=false;
  if (/reset|start over|रीसेट|রিসেট/i.test(message)) spec.reset=!/remove|without|hide|हटाएँ|সরান/i.test(message);
  const title=message.match(/\b(?:call (?:it|this)|called|named|rename(?: it| this)?(?: to)?|(?:title|name)(?: it)?(?: to| is)?)\s+["“]?([^"”\n]{1,90})/i)?.[1];
  if (title) spec.title=title.trim().replace(/[.!]$/,'');
  const caption=message.match(/(?:description|subtitle|introduction|intro|caption)(?: to| is)?\s+(.+)/i)?.[1];
  if (caption) spec.description=caption;
  if (kind==='list' && previous) {
    const task=message.match(/^(?:please )?add(?: a| another)?(?: task| item)?(?: to| called)?\s+(.+)/i)?.[1];
    if (task && !/reset|dark mode|button/i.test(task)) spec.items.push([task,'Task']);
    if (/remove (?:the )?last/i.test(message) && spec.items.length>1) spec.items.pop();
  }
  if(kind==='list' && !previous) {
    const entries=message.match(/(?:tasks?(?: for)?|checklist|list)[: ]+(.+)/i)?.[1];
    if(entries?.includes(',')) {
      spec.items=entries.split(/,|\s+and\s+/).map(row=>row.trim()).filter(Boolean).map(row=>[row,'Task']);
    }
  }
  if (['cards','page'].includes(kind)) {
    const pair=message.match(/add (?:a )?(?:card|section)\s+(.+?)\s*(?:\||:|\s+with (?:answer )?)\s*(.+)/i);
    if (pair) spec.items.push([pair[1],pair[2]]);
  }
  for (const [i,[key,min,max]] of (variables[kind] || []).entries()) {
    const normalized=message.toLowerCase().replace(/distance|spacing|separation/,'gap').replace(/weight|load/,'mass').replace(/target/,'goal');
    if (!normalized.includes(key)) continue;
    const value=normalized.match(new RegExp(key+'(?:\\s+(?:to|of|at|is))?\\s*(-?\\d+(?:\\.\\d+)?)'))?.[1] ??
      normalized.match(new RegExp('(-?\\d+(?:\\.\\d+)?)\\s*(?:\\w+\\s+)?'+key))?.[1];
    const next=value ? Number(value) : /increase|double|larger|more/i.test(message) ? spec.values[i]*2 :
      /reduce|decrease|halve|lower|less/i.test(message) ? Math.max(1,Math.round(spec.values[i]/2)) : null;
    if (next===null) continue;
    if (next<min || next>max || kind==='counter' && !Number.isInteger(next)) return {
      question:locale==='en' ? 'Choose a '+key+' between '+min+' and '+max+(kind==='counter'?' in whole numbers.':'.')
        :t('Choose a value between {min} and {max}.',{min,max}),
    };
    spec.values[i]=next;
  }
  if (!validSketch(spec)) return { question:'Try a shorter title or fewer items. Each project supports up to 24 entries.' };
  if (previous && JSON.stringify(previous)===JSON.stringify(spec)) return {
    question:locale!=='en' ? t('What should change? Try “Make it green” or “Add a reset button”.') :
      'What should change? Try “Make it purple”, “Rename it My experiment” or “Add a reset button”. '+(
      kind==='list'?'You can also say “Add a task to draw a diagram”.':
      kind==='page'?'Try “Add section About: My first project”.':
      kind==='cards'?'Try “Add card 2 + 2: 4”.':
      variables[kind]?'You can also adjust the '+variables[kind].map(([name])=>name).join(' or ')+'.':''),
  };
  const edits=previous ? Object.keys(spec).filter(key=>JSON.stringify(previous[key])!==JSON.stringify(spec[key])) : [];
  const summary=edits.map(key=>({
    kind:'Use your formula',formula:'Calculate '+spec.formula,
    title:'Rename it to “'+spec.title+'”',description:'Update the introduction',color:'Use '+spec.color+' controls',
    dark:'Switch to '+(spec.dark?'dark':'light')+' mode',reset:(spec.reset?'Add':'Remove')+' a reset button',
    items:'Update the '+({list:'tasks',cards:'cards',page:'sections'}[kind] || 'items'),
    values:'Start with '+(variables[kind]||[]).map(([name],i)=>name+' '+spec.values[i]).join(', '),
  })[key]).join('. ');
  const changes=edits.map(key=>t(key)+(key==='title' ? ' · '+spec.title : key==='formula' ? ' · '+spec.formula :
    key==='color' ? ' · '+t(spec.color) : key==='values' ? ' · '+spec.values.join(', ') :
      ['reset','dark'].includes(key) ? ' · '+t(spec[key]?'On':'Off') : '')).join(' · ');
  return {spec,summary:(locale==='en'?summary:changes) || (spec.formula?t('Calculate {formula}',{formula:spec.formula})+'. '+description:description)};
}

// Only the trusted runtime is executable. Serialize validated data as JSON
// with HTML token boundaries escaped, including when exported for offline use.
export function sketchDocument(spec,runtime,locale='en') {
  if (!validSketch(spec)) throw Error('Check the fields in project.json before running.');
  const language=['hi','bn'].includes(locale)?locale:'en';
  const data=JSON.stringify({ ...spec, accent:palette[spec.color], calculation:compileFormula(spec.formula),words:previewLabels(language) })
    .replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
  return '<!doctype html>\n<html lang="'+language+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
    '<title>Student project</title></head><body><main></main><script type="application/json" id="project">'+data+
    '</script>\n<script>\n'+runtime+'\n</script></body></html>';
}
