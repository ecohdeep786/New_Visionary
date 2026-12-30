// Paired development fallback. Run the already installed Visionary models in
// this process, with no network access, transcript logging or per-user cache.
import { fileURLToPath } from 'node:url';
import { liveAreas, validLivePlan } from '../src/lib/livePlan.js';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { topicIntent } from '../src/lib/topicFinder.js';
import { validLiveInput } from './worktree-live-model.mjs';

const catalog = {
  home: 'Home is your starting point. Continue a saved chapter, see your subjects, and review classwork and teacher feedback.',
  learn: 'Learn opens your syllabus. Choose a subject and chapter to study with a reading, 3D examples, a transcript and understanding checks.',
  practice: 'Practice lets you answer questions on a topic and review earlier attempts. Use it to check your understanding after a lesson.',
  build: 'Build turns an idea or a lesson into a private project. Describe what to make, preview it and ask for changes by voice or text.',
  ask: 'Ask lets you ask a question, get an explanation and follow up by voice or text in the same conversation.',
  classes: 'Classes contains your enrolled classes, assignments, submissions and released teacher feedback. Join class is in the top bar.',
  progress: 'Progress shows learning history, saved lessons and practice evidence. A saved reading position does not mean you passed a check.',
  notifications: 'Notifications shows your workspace updates. Use the bell in the top bar to see unread items.',
  connections: 'Connections is for managing the people connected to your workspace.',
  personalization: 'Personalization is where you adjust how Visionary looks and works for you.',
  privacy: 'Privacy contains your account privacy controls. Review a setting there before making changes.',
  subscription: 'Plans & usage shows account limits and subscription details. Check that page for your current allowance.',
  files: 'Files organizes your saved files. Use workspace search to find a file by name.',
  notes:'Notes keeps your written notes together.', projects:'Projects holds saved work you can reopen.',
  messages:'Messages is for conversations with your connections.', meetings:'Meetings is for your calls.',
  calendar:'Calendar shows scheduled activities.', tasks:'Tasks keeps track of work to do.',
  documents:'Documents opens your written documents.', sheets:'Sheets is for spreadsheets and data.',
  slides:'Slides is for presentations.', forms:'Forms is for questionnaires.', canvas:'Canvas provides a drawing workspace.',
  profile:'Profile shows your account details.', support:'Support is for product help.', workspaces:'Workspaces lets you switch between available workspaces.',
};
const product = 'Visionary is a student workspace. Connect opens workspace apps. Search at the top finds apps, files, and classes.';
const voice = 'Live answers questions while you work. Use Start voice to enable the microphone or type a message. Mute stops listening. Pause suspends Live. End clears the Live transcript and keeps your saved conversations.';
const row = (action, description, data={}) => ({action,description,...data});
const documents = [
  ...liveAreas.flatMap(area=>[
    row('navigate','Open the '+area+' page and take me there now.',{target:area}),
    row('answer',catalog[area],{area}),
  ]),
  row('answer',product),row('answer',voice),
  row('answer','What is Live and how does voice conversation work?',{guide:voice}),
  row('answer','A description of this app and what I can do in it.',{guide:product}),
  row('answer','Where can I find my saved work?',{area:'projects'}),
  row('navigate','Return to the main screen, back home.',{target:'home'}),
  row('navigate','Go home.',{target:'home'}),
  row('answer','How to get started making something in Build and save my projects.',{area:'build'}),
  row('answer','Finding where to review topics and work through practice questions.',{area:'practice'}),
  row('answer','Using this app. What are you able to help with?',{area:'home'}),
  row('navigate','Go over to the place where I can practise questions.',{target:'practice'}),
  row('answer','A question about how Visionary works or how to use and compare its features.'),
  row('answer','A greeting or a friendly chat with my teacher.'),
  row('answer','A request to explain the difference between two things and how they work.'),
  row('answer','A clarification, cancellation, or a question about what we were talking about.'),
  row('where','Identifying my current location, screen, subject or lesson.'),
  row('choose','I would like to start learning or study something. Help me decide what to learn.'),
  row('subjects','Exploring different subjects, choosing a new topic in my syllabus.'),
  row('resume','Return to where I left off studying and continue my last saved lesson.'),
  row('resume','Pick up my previous chapter from the exact place I stopped.'),
  row('progress','Report how I am doing, my learning progress so far, what I have completed.'),
  row('progress','My progress, scores and the number of checks I passed.'),
  row('due','What homework or class assignments are due next and when are my deadlines?'),
  row('feedback','Which of my submissions have grades or feedback from a teacher?'),
  row('classes','What classes am I enrolled in? List my classes.'),
  row('openDue','Take me directly to the next assignment I need to submit.'),
  row('openFeedback','Open the most recent feedback from my teacher.'),
  row('practiceTopic','Practising a specific topic with a quiz or test.'),
  row('topic','Teach me about a particular school subject or concept.'),
  row('activity','Use this activity, change the current project, submit my answer or start the practice exercise.'),
  row('resume','Yes, please.',{agreement:true}),
  row('resume','Yes.',{agreement:true}),
  row('subjects','No, thanks.',{agreement:true}),
  row('resume','Yes, please do that. Sure, let’s carry on.',{agreement:true}),
  row('subjects','No thanks, something different instead.',{agreement:true}),
];
const player = [
  row('replay','Playing the same animation over again.'),
  row('pause','Stopping the demonstration to give me some time.'),
  row('restore','Return to the original lesson after this example.'),
  row('restore','Go back to how it was before.'),
  row('answer','Explanation of the plates and why they matter.'),
  row('answer','The reason behind this result and how the example works.'),
  row('compare','The gap increases.',{delta:1}),
  row('compare','The gap decreases.',{delta:-1}),
  row('compare','Increasing the gap or making the distance between plates wider and further apart.',{delta:1}),
  row('compare','Decreasing the gap or bringing the plates nearer, closer together.',{delta:-1}),
  row('quiz','Test my understanding with a question.'),
  row('hint','Give a hint without revealing the answer.'),
  row('assess','My answer or prediction to the question you asked.'),
  row('move','Move forward to the next step of this lesson.',{delta:1}),
  row('move','Go backwards one step to the previous part.',{delta:-1}),
  row('compare','Show the effect of increasing the gap, separation, voltage or load. Double the setting.',{delta:1}),
  row('compare','Show the effect of reducing the gap, distance, voltage or load to a smaller value.',{delta:-1}),
];
const settings = {device:'cpu',dtype:'q8',local_files_only:true,session_options:{intraOpNumThreads:2,interOpNumThreads:1}};
let indexPromise, generatorPromise, sequence=Promise.resolve();
async function runtime() {
  const {env,pipeline} = await import('@huggingface/transformers');
  env.allowRemoteModels=false;
  env.allowLocalModels=true;
  env.useFSCache=false;
  env.localModelPath=fileURLToPath(new URL('../lesson-ai.local/models/',import.meta.url));
  return pipeline;
}
async function vectors(embed, texts) {
  const tensor=await embed(texts,{pooling:'mean',normalize:true});
  try {return tensor.tolist();} finally {tensor.dispose?.();}
}
async function makeIndex() {
  const create=await runtime();
  const embed=await create('feature-extraction','Xenova/all-MiniLM-L6-v2',settings);
  const items=[...documents,...player];
  const index=[];
  for(let i=0;i<items.length;i+=12) {
    const batch=items.slice(i,i+12);
    const embeddings=await vectors(embed,batch.map(r=>r.description));
    batch.forEach((item,j)=>index.push({...item,vector:embeddings[j]}));
  }
  return {embed,index};
}
const similarity=(a,b)=>a.reduce((total,x,i)=>total+x*b[i],0);
function namedAreas(text) {
  return [...new Set(text.toLowerCase().split(/[^a-z]+/u).filter(word=>liveAreas.includes(word)))].slice(0,3);
}
export async function rankLocal(input) {
  indexPromise ??= makeIndex().catch(error=>{indexPromise=null;throw error;});
  const {embed,index}=await indexPromise;
  const topic=topicIntent(input.text);
  const name = !input.lesson && topic.model && lessonContent(topic.model,input.locale).name;
  const context = name ? [
    row('topic','Begin a lesson about '+name+'.'),
    row('topic','Teach me '+name+'.'),
    row('answer','What is '+name+' and why does it happen?'),
    row('practiceTopic','Practice questions about '+name+'.'),
  ] : [];
  // Rank a comparison of the named features alongside individual actions.
  // Reuse the feature descriptions for the answer, even inside a lesson.
  const areas = namedAreas(input.text);
  if (areas.length > 1) {
    const features = areas.join(' and ');
    context.push(row('answer','How do '+features+' differ and what can I do in each?', {comparison:true}));
    context.push(row('answer','Choosing between '+features+' for my needs.', {comparison:true}));
  }
  const [question,...extra]=await vectors(embed,[input.text.slice(0,1024),...context.map(r=>r.description)]);
  const offered=input.history.at(-1)?.content === 'Asked whether to resume saved learning or choose a new topic.';
  const rows=index.filter((item,i)=>(input.lesson || i<documents.length) &&
    (!item.agreement || offered) && (item.action!=='activity'|| input.activity));
  rows.push(...context.map((r,i)=>({...r,vector:extra[i]})));
  return rows.map(({vector,...item})=>({...item,score:similarity(question,vector)})).sort((a,b)=>b.score-a.score);
}

async function respond(input, references, signal) {
  generatorPromise ??= runtime().then(create=>create('text-generation','HuggingFaceTB/SmolLM2-135M-Instruct',settings))
    .catch(error=>{generatorPromise=null;throw error;});
  const generate=await generatorPromise;
  signal.throwIfAborted();
  const hints = references.filter(Boolean).slice(0,3);
  const system='Visionary is a learning app. '+hints.join(' ')+
    ' Answer as the app tutor using these facts in one or two short sentences. Do not invent grades or actions.';
  const messages=[{role:'system',content:system},...input.history.slice(-4).map(r=>({...r,content:r.content.slice(0,200)})),
    {role:'user',content:input.text.slice(0,800)}];
  const {StoppingCriteria} = await import('@huggingface/transformers');
  class Cancelled extends StoppingCriteria {
    _call() {return [signal.aborted];}
  }
  const [response]=await generate(messages,{max_new_tokens:38,do_sample:false,repetition_penalty:1.12,stopping_criteria:new Cancelled()});
  signal.throwIfAborted();
  const raw=response.generated_text.at(-1)?.content?.trim() || '';
  const end=Math.max(raw.lastIndexOf('.'),raw.lastIndexOf('?'),raw.lastIndexOf('!'));
  const reply=end>10 ? raw.slice(0,end+1) : raw;
  if (!reply || /https?:|www\.|<\||\[object Object\]|\b(?:password|credentials|api key)\b/i.test(reply))
    return hints[0] || 'Which part would you like to explore?';
  return reply;
}

async function infer(input,signal) {
  signal.throwIfAborted();
  if (!validLiveInput(input)) throw Error('Invalid Live request');
  const ranked=await rankLocal(input);
  signal.throwIfAborted();
  const best=ranked[0];
  let action=best.score>=.38 ? best.action : 'answer';
  let target=best.target;
  const refs=ranked.filter(r=>r.action==='answer' && (r.area || r.guide || [voice,product].includes(r.description)));
  const topic=topicIntent(input.text);
  if (!input.lesson && topic.model && ['topic','choose','subjects'].includes(best.action)) action='topic';
  if (action==='practiceTopic' && !topic.model && topic.course==='library') { action='navigate';target='practice'; }
  if (action==='topic'||action==='practiceTopic') target=topic.label?.slice(0,120);
  if (action==='navigate' && best.score<.43) action='answer';
  if (/\b(?:don['’]t|do not|never|cancel|instead of|without)\b/iu.test(input.text)) action='answer';
  if (action==='answer') target=undefined;
  let reply;
  if(input.lesson && !best.comparison) {
    const {model,step,setting,checking}=input.lesson;
    const content=model==='reading'?null:lessonContent(model,input.locale);
    const frames=content && lessonFrames(model,content,input.locale);
    if(action==='compare'||action==='move') {
      if (checking || !content) action='answer';
      else {
        const compare=action==='compare';
        const size=compare?content.settings.length:frames.length;
        target=Math.min(size-1,Math.max(0,(compare?setting:step)+best.delta));
        reply=frames[compare?target+1:target].text;
      }
    }
    if(frames && ['replay','restore','play'].includes(action)) reply=frames[step].text;
    if(content && action==='hint') reply=content.hint;
    if(content && action==='answer' && refs[0]?.score < .46)
      reply=[frames[setting+1].text,content.why].filter(Boolean).join(' ').slice(0,1000);
  }
  if(action==='answer' && !reply) {
    const words = new Set(input.text.toLowerCase().split(/[^a-z]+/u));
    const mentioned = namedAreas(input.text);
    // Small local models can invent product behavior. For workspace answers,
    // retrieve and compose the most relevant verified descriptions instead.
    const reference = refs[0];
    const matched = reference?.guide || catalog[reference?.area] || reference?.description;
    const about = topic.model && lessonContent(topic.model,input.locale);
    if (mentioned.length) reply = mentioned.map(area=>catalog[area]).join(' ');
    else if (words.has('live')) reply=voice;
    else if (about) reply=[about.note,about.why].filter(Boolean).join(' ').slice(0,1000);
    else if (reference?.score >= .37) reply=matched;
    else if (best.score>=.31 && best.description.includes('greeting')) reply='Hi! What would you like to explore together?';
    else reply=await respond(input,[product],signal);
  }
  if(action==='navigate') reply=catalog[target].split('.')[0]+'.';
  const plan={action,reply:reply || 'Let’s take a look together.',...(target!=null && {target})};
  if(!validLivePlan(plan,input)) throw Error('Invalid local plan');
  return {version:1,plan,source:'local'};
}

// Serialize native inference to bound memory on development machines. A
// cancelled turn is discarded before it can read private state or navigate.
export function localLiveTurn(input, signal) {
  const result=sequence.then(()=>infer(input,signal));
  sequence=result.catch(()=>{});
  return result;
}
