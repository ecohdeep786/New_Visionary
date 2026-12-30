import { exampleContent, exampleFor, exampleSubject, teachingModel } from './chapterExamples.js';
import { topicLabel } from './authoredExplorations.js';
import { studyArt } from './studyArt.js';
import { examplePath } from './curriculumLinks.js';

// Search only the signed-in student's released subjects, then follow the
// book identifiers returned by those subjects. A model name is never a URL.
const aliases = [
  ['trolley', /^(?:force|forces|forces? and motion|force and acceleration|force mass and acceleration|newton'?s second law|newton'?s laws? of motion|mass and acceleration)$|\btrolley\b|बल तथा गति|বল ও গতি/iu],
  ['plates', /\b(?:capacitance|capacitors?|parallel plates?)\b|धारिता|ধারকত্ব/iu],
  ['field', /\b(?:electric (?:charges?|fields?)|electrostatic fields?|coulomb'?s law)\b|विद्युत क्षेत्र|তড়িৎ ক্ষেত্র/iu],
  ['current', /\b(?:ohm'?s law|current electricity|electric current|voltage and (?:current|resistance))\b|विद्युत धारा|তড়িৎ প্রবাহ/iu],
  ['slope', /\b(?:calculus|differentiation|derivatives?)\b|अवकलज|ক্যালকুলাস/iu],
  ['chance', /\bprobabilit(?:y|ies)\b|प्रायिकता|সম্ভাবনা/iu],
  ['frog', /\bfrogs?\b|मेंढक|ব্যাঙ/iu],
  ['matter', /\bstates of matter\b|पदार्थ की अवस्था|পদার্থের অবস্থা/iu],
];

function clean(text) {
  return topicLabel(text)
    .replace(/[?!.।,]+$/gu,'')
    .replace(/^(?:(?:hey|hi|visionary|please|can you|could you|would you|let's|i'd like to|i want to|i need to|i want|help me|help me with|show me|teach me|tell me|explain to me|give me|teach|learn|understand|explain|about|a lesson on|the topic of|how do|how does|what is|what are|the|मुझे|আমাকে)[\s,]+)+/iu,'')
    .replace(/^(?:class|grade)\s+\d+\s+/u,'')
    .replace(/(?:\s+(?:to me|in simple terms|please|works?|in 3d|in physics|in maths?|समझाओ|के बारे में बताओ|सिखाओ|বোঝাও|শেখাও))+$/iu,' ')
    .replace(/[^\p{L}\p{M}\d']+/gu,' ').trim();
}
export function topicIntent(request) {
  const label = clean(request);
  const model = label && (teachingModel(label) || aliases.find(([,pattern]) => pattern.test(label))?.[0]);
  return { label, model, course: model ? exampleSubject(model) : studyArt({ subject:label }) };
}

function choice(subject, row, locale, lab) {
  const subjectIndex = row.kind === 'subject' && !lab;
  const to = subjectIndex ? '/dashboard/learn?' + new URLSearchParams({ node: row.id })
    : examplePath('learn',row.id,{ teach:locale, lab });
  return { title: lab ? exampleContent(lab,locale).name : row.title, subject:subject.title, to };
}

function score(row, course, { label, model }) {
  const title = clean(row.title);
  if (label === title) return 100;
  if (model && exampleFor(row.title,course) === model) return 95;
  if (label.length < 3) return 0;
  if ((' '+title+' ').includes(' '+label+' ')) return 84;
  if (title.length > 4 && (' '+label+' ').includes(' '+title+' ')) return 82;
  const tokens = label.split(' ').filter(token=>token.length > 2 && !['and','for','with','the'].includes(token));
  if (!tokens.length) return 0;
  const overlap = tokens.filter(token=>title.split(' ').includes(token)).length;
  return overlap === tokens.length ? 78 : overlap > 1 ? 60 : 0;
}

export async function findReleasedTopic({ request, locale, overview, saved, readNode, signal }) {
  signal?.throwIfAborted();
  if (overview?.status !== 'ready' || !overview.subjects?.length) return { choices:[] };
  const intent = topicIntent(request);
  const { label, model, course } = intent;
  if (!label) return { choices:[] };
  const subjects = overview.subjects.map(subject => ({ ...subject, course: studyArt({subject:subject.title}) }));
  const recent = subjects.find(row=>row.id === saved?.trail?.[0]?.id);
  if (recent && saved.nodeId && /^(?:(?:my |the )?(?:last |previous |current )?(?:chapter|lesson|topic)|continue|resume)$/iu.test(label)) {
    const current = await readNode(saved.nodeId);
    signal?.throwIfAborted();
    if (current?.node?.id === saved.nodeId && current?.trail?.[0]?.id === recent.id &&
        current.release?.manifestDigest === overview.release?.manifestDigest) {
      return { selected:choice(recent,current.node,locale), choices:[] };
    }
  }
  const exact = subjects.find(row=>clean(row.title) === label || (/^(math|maths)$/u.test(label) && row.course === 'mathematics'));
  if (exact) return { selected:choice(exact,exact,locale), choices:[] };
  const related = subjects.filter(subject=>course !== 'library' && subject.course === course);
  if (model === 'trolley' && related.length === 1 && related[0].course === 'physics') {
    return { selected:choice(related[0],related[0],locale,'trolley'), choices:[] };
  }
  const ranked = related.length ? related : subjects.slice().sort((a,b) =>
    Number(b === recent) - Number(a === recent) || Number(b.preferred) - Number(a.preferred));
  const shortlist = (ranked.length ? ranked : subjects).slice(0, 4);
  const candidates = [];
  async function children(id, parentId) {
    const data = await readNode(id);
    signal?.throwIfAborted();
    if (data?.status !== 'ready' || data.node?.id !== id || data.release?.manifestDigest !== overview.release?.manifestDigest ||
        data.trail?.[0] && data.trail[0].id !== parentId)
      throw Error('The curriculum changed.');
    return data.children;
  }
  for (const subject of shortlist) {
    const books = await children(subject.id,subject.id);
    const matches = await Promise.all(books.slice(0,4).map(async book => {
      const chapters = await children(book.id,subject.id);
      return chapters.map(row => ({
        score:score(row,subject.course,intent), link:choice(subject,row,locale),
      })).filter(item=>item.score > 0);
    }));
    candidates.push(...matches.flat());
    if (candidates.some(item=>item.score === 100)) break;
  }
  candidates.sort((a,b)=>b.score-a.score);
  if (candidates[0]?.score >= 78 && candidates[0].score > (candidates[1]?.score ?? 0)) {
    return { selected:candidates[0].link, choices:[] };
  }
  const choices = candidates.length ? candidates.map(item=>item.link) : subjects.map(row=>choice(row,row,locale));
  return { choices:choices.slice(0,4), uncertain:!candidates.length };
}
