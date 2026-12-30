import { examplePath } from './curriculumLinks.js';
import { exampleContent, exampleFor, subjectExample } from './chapterExamples.js';
import { studyArt } from './studyArt.js';
import { findReleasedTopic, topicIntent } from './topicFinder.js';
import { onlyKeys, validText } from './livePlan.js';
import { readLessonEvidence } from './lessonEvidence.js';

const learn = '/dashboard/learn';
const learningActions = new Set(['where', 'choose', 'resume', 'progress', 'subjects']);
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_:.~-]{1,600}$/u.test(id);
const title = value => value?.trim().slice(0,160);
const copy = locale => (en,hi,bn) => locale === 'hi' ? hi : locale === 'bn' ? bn : en;

// The original lesson reader needs a published chapter. A subject URL
// carrying a lab parameter would just reopen the book list.
async function motionChapter(overview,readNode,active) {
  for (const subject of overview.subjects.filter(row=>studyArt({subject:row.title}) === 'physics')) {
    const data = await readNode(subject.id);
    if (!active() || data.status !== 'ready' || data.node?.id !== subject.id ||
        data.release?.manifestDigest !== overview.release.manifestDigest) return null;
    for (const book of data.children) {
      const contents = await readNode(book.id);
      if (!active() || contents.status !== 'ready' || contents.node?.id !== book.id ||
          contents.trail?.[0]?.id !== subject.id || contents.release?.manifestDigest !== overview.release.manifestDigest) return null;
      const chapter = contents.children.find(row=>row.kind === 'chapter' && exampleFor(row.title,'physics') === 'trolley');
      if (chapter) return chapter;
    }
  }
  return null;
}

// Only the topic label is used to search the released catalogue locally.
// Private readers receive account, workspace and issued node IDs, never chat history.
export async function executeLiveLearning(intent,{
  accountId, workspaceId, locale='en', location, signal, current, navigate, curriculum, recent, evidence=readLessonEvidence,
}) {
  const active = () => Boolean(accountId && workspaceId && !signal?.aborted && current());
  if (!active()) return null;
  if (intent?.kind === 'topic') {
    if (!onlyKeys(intent, ['kind', 'request', 'practice']) || !validText(intent.request, 120) ||
        (intent.practice !== undefined && typeof intent.practice !== 'boolean')) return null;
  } else if (!onlyKeys(intent, ['kind']) || !learningActions.has(intent.kind)) return null;
  const t = copy(locale);
  const go = (to,message) => {
    if (!active()) return null;
    if (location.pathname + (location.search || '') !== to) navigate(to);
    return message;
  };
  const unavailable = t('I couldn’t check your saved learning. Check your connection and try again.',
    'आपकी पढ़ाई नहीं खुली। कनेक्शन जाँचें और फिर कोशिश करें।','পড়ার তথ্য খোলা যায়নি। সংযোগ দেখে আবার চেষ্টা করো।');
  const opening = name => t('Opening '+name+'.',name+' खोल रहा हूँ।',name+' খুলছি।');
  const choose = t('What would you like to learn?', 'आप क्या सीखना चाहते हैं?', 'কী শিখতে চাও?');
  const params = new URLSearchParams(location.search);
  const selected = location.pathname === learn && params.getAll('node').length === 1 && params.get('node');
  const areas = {
    home:t('Home','होम','হোম'), learn:t('Learn','सीखें','শেখা'),
    progress:t('Progress','प्रगति','অগ্রগতি'), practice:t('Practice','अभ्यास','অনুশীলন'),
    ask:t('Ask','पूछें','প্রশ্ন'), build:t('Build','बनाएँ','তৈরি'),
  };
  const area = areas[location.pathname.split('/')[2] || 'home'] || t('your workspace','आपका कार्यक्षेत्र','তোমার কাজের জায়গা');
  const here = t('You’re in '+area+'. ', 'आप '+area+' में हैं। ', 'তুমি এখন '+area+' বিভাগে আছ। ');
  const readNode = id => {
    if (!active() || !validId(id)) throw Error('The lesson is unavailable.');
    return curriculum.node(accountId,workspaceId,id,signal);
  };
  if (intent.kind === 'where' && !selected) return here.trim();
  try {
    if (intent.kind === 'subjects' || intent.kind === 'topic' || intent.kind === 'choose') {
      const overview = await curriculum.overview(accountId,workspaceId,signal);
      if (!active()) return null;
      if (overview?.status !== 'ready' || !overview.subjects?.length) {
        return go(learn,t('Your syllabus isn’t available yet. Open Learn to check your selection.',
          'पाठ्यक्रम अभी उपलब्ध नहीं है। अपना चयन देखें।','পাঠ্যক্রম এখনও পাওয়া যায়নি। নিজের নির্বাচন দেখে নাও।'));
      }
      if (intent.kind !== 'topic') {
        const subjects = [...overview.subjects].sort((a,b)=>Number(b.preferred)-Number(a.preferred));
        const names = subjects.slice(0,3).map(row=>title(row.title)).join(', ');
        if (intent.kind === 'choose') {
          const reading = (await curriculum.progress(accountId,workspaceId,signal))?.progress;
          if (!active()) return null;
          const subject = subjects.find(row => row.id === reading?.trail?.[0]?.id);
          const last = subject && validId(reading.nodeId) && title(reading.title);
          if (!last) return go(learn,choose);
          return go(learn,t('Would you like to continue '+last+' in '+title(subject.title)+', or learn something new?',
            'क्या आप '+last+' जारी रखना चाहते हैं या कुछ नया सीखना चाहेंगे?',
            last+' চালিয়ে যেতে চাও, নাকি নতুন কিছু শিখতে চাও?'));
        }
        return go(learn,t('Your subjects include '+names+'. ', 'आपके विषयों में '+names+' हैं। ', 'তোমার বিষয়গুলোর মধ্যে আছে '+names+'। ')+choose);
      }
      if (topicIntent(intent.request).model === 'trolley') {
        const motion = await motionChapter(overview,readNode,active);
        if (!active()) return null;
        return motion ? go(examplePath(intent.practice?'practice':'learn',motion.id,{teach:locale}),opening(title(motion.title)))
          : go(learn,t('I couldn’t find a forces lesson in this syllabus. Which topic would you like instead?',
            'इस पाठ्यक्रम में बल का पाठ नहीं मिला। कौन सा विषय सीखना चाहेंगे?',
            'এই পাঠ্যক্রমে বলের অধ্যায়টি খুঁজে পাইনি। কোন বিষয় শিখতে চাও?'));
      }
      const {selected, choices, uncertain} = await findReleasedTopic({
        request:intent.request, locale, overview, readNode, signal,
      });
      if (!active()) return null;
      if (selected) {
        let destination = selected.to;
        if (intent.practice) {
          const found = new URLSearchParams(destination.split('?')[1]);
          if (found.get('explore') !== '1' || !validId(found.get('node'))) return go('/dashboard/practice',choose);
          destination = examplePath('practice',found.get('node'),{teach:locale});
        }
        return go(destination,opening(title(selected.title)));
      }
      const names = choices.map(item=>title(item.title)).join(', ');
      return uncertain || !names
        ? t('I couldn’t match a chapter. Try a subject or a more specific title.',
          'अध्याय नहीं मिला। विषय या पूरा नाम बताएं।','অধ্যায়টি খুঁজে পাইনি। বিষয় বা পুরো নাম বলো।')
        : t('Which one do you mean? ', 'आपका मतलब कौन सा है? ', 'কোনটি বোঝাতে চেয়েছ? ')+names+'.';
    }

    const saved = selected ? null : (await curriculum.progress(accountId,workspaceId,signal)).progress;
    if (!active()) return null;
    const nodeId = selected || saved?.nodeId;
    if (!nodeId) {
      const page = await recent(accountId,{workspaceId,signal});
      if (!active()) return null;
      const session = page.items.find(item=>item.status === 'active' && !item.archivedExample && validId(item.id));
      if (!session) {
        if (intent.kind === 'resume') return go(learn,choose);
        return t('I don’t see a saved reading place yet. You can choose a topic in Learn.',
          'अभी कोई सहेजा हुआ पाठ नहीं मिला। आप कोई विषय चुन सकते हैं।','এখনও কোনো পড়ার জায়গা সেভ করা নেই। একটি বিষয় বেছে নিতে পারো।');
      }
      const label = title(session.title) || t('your saved lesson','आपका सहेजा पाठ','তোমার সেভ করা পাঠ');
      if (intent.kind === 'resume') return go(learn+'?'+new URLSearchParams({session:session.id}),opening(label));
      return t('You have a lesson in progress. ', 'एक पाठ जारी है। ', 'একটি পাঠ চলছে। ')+label+'.';
    }
    const outline = await readNode(nodeId);
    if (!active()) return null;
    const {node, trail, release} = outline;
    if (outline.status !== 'ready' || node?.id !== nodeId || !trail?.length ||
        (saved && saved.trail?.[0]?.id !== trail[0].id)) return unavailable;
    const name = title(node.title);
    if (intent.kind === 'where') {
      const context = [...new Set([title(trail[0].title),title(trail[2]?.title),name])].filter(Boolean).join(', ');
      return here+context+'.';
    }
    const visual = subjectExample(outline,node.id)?.model ||
      (['topic','concept','chapter'].includes(node.kind) && exampleFor(node.title,studyArt({subject:trail[0].title})));
    const state = visual && evidence(accountId,workspaceId,node.id);
    const matched = state && state.model === visual && state.version === (release?.manifestDigest ?? release?.id ?? node.id);
    const language = matched && ['en','hi','bn'].includes(state.locale) ? state.locale : locale;
    const total = visual && exampleContent(visual,language).settings.length + 2;
    if (intent.kind === 'resume') {
      const frame = matched && Number.isInteger(state.step) && state.step >= 0 && state.step < total ? String(state.step) : undefined;
      const route = visual ? examplePath('learn',node.id,{ teach:language, frame })
        : learn+'?'+new URLSearchParams({node:node.id});
      return go(route,opening(name));
    }
    const label = selected ? t('You’re viewing ', 'आप अभी देख रहे हैं ', 'তুমি এখন দেখছ ')
      : t('Your last saved reading was ', 'आपका पिछला सहेजा हुआ पाठ था ', 'শেষবার পড়া সেভ করেছিলে ');
    if (!matched) return label+name+'.';
    const count = new Set(state.passed.filter(i=>Number.isInteger(i) && i >= 0 && i < total)).size;
    return label+name+'. '+t('On this device, you’ve passed '+count+' of '+total+' lesson checks.',
      'इस डिवाइस पर आपने '+total+' में से '+count+' जाँच पूरी की हैं।',
      'এই ডিভাইসে তুমি '+total+'টির মধ্যে '+count+'টি যাচাইয়ে সফল হয়েছ।');
  } catch (error) {
    if (!active() || error?.name === 'AbortError') return null;
    return [401,403,404,409].includes(error?.status)
      ? t('I can’t open that lesson here. Check your account and workspace.',
        'यहाँ वह पाठ नहीं खुल रहा। अपना खाता और कार्यक्षेत्र जाँचें।','এখানে পাঠটি খোলা যাচ্ছে না। অ্যাকাউন্ট ও কাজের জায়গা দেখে নাও।')
      : unavailable;
  }
}
