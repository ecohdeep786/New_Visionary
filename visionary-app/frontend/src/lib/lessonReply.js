import { lessonApplication } from './lessonApplications.js';
import { exampleContent } from './chapterExamples.js';

// Rank just the authored readings of the open model. Keep measurements such
// as C/2 and 6 V distinct: a number alone must not match an unrelated unit.
function words(text) {
  return text.normalize('NFC').toLowerCase()
    .replace(/[०-९০-৯]/gu, digit => String('०१२३४५६७८९০১২৩৪৫৬৭৮৯'.indexOf(digit) % 10))
    .replace(/वोल्ट|ভোল্ট/gu, 'volts')
    .replace(/(\d)\s*(volts?|v|amperes?|a|ohms?|ω)(?![\p{L}\p{M}\p{N}])/gu,
      (_, n, unit) => n + (unit.startsWith('ohm') ? 'ω' : unit[0]))
    .replace(/\b(fall|double|triple|rise|increase|decrease|change|breathe|plate|particle|frog)s\b/g, '$1')
    .replace(/\bhalve[ds]?\b/g, 'half')
    .match(/[\p{L}\p{M}\p{N}]+(?:[/.]\d+)?/gu) ?? [];
}
const vocabulary = text => new Set(words(text));
const intent = Object.entries({
  practice: 'practice practise quiz exercise question अभ्यास सवाल प्रश्न অনুশীলন প্রশ্ন',
  predict: 'predict prediction hint अनुमान संकेत অনুমান ইঙ্গিত',
  example: 'example उदाहरण উদাহরণ',
  compare: 'compare difference differs comparison तुलना अंतर फर्क তুলনা পার্থক্য',
  idea: 'idea concept summary summarize principle विचार अवधारणा सार ধারণা ভাব সারাংশ',
  next: 'next forward अगला अगले आगे পরের পরবর্তী সামনে',
  back: 'previous back पिछला पिछले पीछे আগের পূর্ববর্তী পিছনে',
  repeat: 'repeat again दोहराओ दोहराएँ फिर दोबारा আবার পুনরায়',
  explain: 'why explain how happens क्यों समझाओ समझाएँ कैसे क्या কেন বোঝাও বুঝিয়ে কীভাবে কিভাবে কী কি',
}).map(([kind, text]) => [kind, vocabulary(text)]);
const filler = vocabulary(
  'a an the it its this that these those to of for in and at on from with when between here there if ' +
  'what is are was do does did should can could would you i please tell me us say show give go take have ask about ' +
  'main key real world life practical step steps reading now simpler simple terms words happen become ' +
  'यह यहाँ ऐसा इस इसे ये इन का की के को पर में और से मुझे आप है हैं होता होती करो करें बताओ बताइए ' +
  'एक दो कराओ मुख्य चरण चरणों कदम कृपया दीजिए जीवन असली व्यावहारिक लगाना चाहिए होगा मुझसे पूछो ' +
  'এটা এখানে এমন এই এর হয় হচ্ছে হয়েছিল করে করো করুন বলো বলুন দাও দিন আমি আমাকে এ হবে ' +
  'একটি একটা করি করব মূল ধাপ ধাপগুলোর মধ্যে বাস্তব জীবনের'
);
const commands = new Set(intent.flatMap(([, tokens]) => [...tokens]));

function rank(content, frames, focus, clues) {
  const passages = frames.slice(1, -1).map((frame, i) => ({
    frame, i, score: 0, terms: vocabulary([frame.name, frame.text, content.results[i]].join(' ')),
  }));
  const topic = vocabulary([content.name, content.input, content.note].join(' '));
  for (const term of clues) {
    const hits = passages.filter(p => p.terms.has(term));
    if (!hits.length && !topic.has(term)) return null;
    // A clue unique to one reading outweighs words common to every step.
    for (const p of hits) p.score += 1 / hits.length;
  }
  return passages.sort((a, b) => b.score - a.score ||
    Math.abs(a.i - focus) - Math.abs(b.i - focus));
}

// Local, ungraded transfer. Compare the entire choice including its unit.
// A standalone number, another question or a negated answer is not a match.
function choiceKey(value) {
  return value.normalize('NFC').trim().toLowerCase().replace(/[.!?।]+$/u, '')
    .replace(/[०-९০-৯]/gu, digit => String('०१२३४५६७८९০১২৩৪৫৬৭৮৯'.indexOf(digit) % 10))
    .replace(/^(three|तीन|তিন)\s/u, '3 ').replace(/^(four|चार|চার)\s/u, '4 ')
    .replace(/^(nine|नौ|নয়)\s/u, '9 ').replace(/^(\d+)\s*(a|amps?|amperes?|एम्पियर|অ্যাম্পিয়ার)$/u, '$1a')
    .replace(/\s*\/\s*/gu, '/').replace(/\s+/gu, ' ');
}

export function lessonReply({ text, content, frames, step, locale, previous, model, pending }) {
  if (typeof text !== 'string' || text.length > 500 || !['en', 'hi', 'bn'].includes(locale) ||
      !Number.isInteger(step) || !frames?.[step] || !content?.question || !content.hint ||
      !Array.isArray(content.settings) || frames.length !== content.settings.length + 2) return null;
  const task = lessonApplication(model, locale);
  const application = task && exampleContent(model, locale).question === content.question ? task : null;
  const asked = pending ?? previous;
  const target = asked?.kind === 'predict' && asked.lines?.[0] === content.question
    ? content : application && ['example', 'retry'].includes(asked?.kind) &&
      asked.lines?.at(-1) === application.question ? application : null;
  if (target) {
    const choices = target.choices.map(choiceKey);
    const choice = choices.indexOf(choiceKey(text));
    if (choice !== -1 && choices.lastIndexOf(choices[choice]) === choice) return choice === target.correct
      ? { kind: 'feedback', lines: [target.why] }
      : { kind: 'retry', lines: [target.hint, target.question] };
  }
  if (/[−+-]\s*\p{N}/u.test(text)) return null;
  const query = vocabulary(text);
  const actions = intent.filter(([, terms]) => [...query].some(word => terms.has(word)));
  const action = actions[0]?.[0];
  if (actions.some(([kind]) => kind !== action && kind !== 'explain')) return null;
  const clues = [...query].filter(word => !commands.has(word) && !filler.has(word));
  if (!action && !clues.length) return null;
  // A bare "why?" can refer to the reading just retrieved. Match it back
  // to this lesson instead of trusting text passed from a prior turn.
  const earlier = action === 'explain' && query.size === 1 && previous?.kind === 'explain'
    ? frames.find(f => f.text === previous.lines?.[0]) : null;
  const ranked = rank(content, frames, (earlier ?? frames[step]).setting, clues);
  if (!ranked?.length) return null;
  const current = ranked[0].frame.text;
  const example = application?.question ?? content.brief;
  switch (action) {
    case 'next':
    case 'back': {
      const target = step + (action === 'next' ? 1 : -1);
      return frames[target] ? { kind: 'step', step: target, lines: [frames[target].text] } : null;
    }
    case 'repeat': {
      if (!previous) return { kind: 'repeat', lines: [current] };
      const allowed = new Set([...frames.map(f => f.text), content.question, content.hint, example]);
      if (!Array.isArray(previous.lines) || !previous.lines.length || previous.lines.length > 2 ||
          !previous.lines.every(line => typeof line === 'string' && allowed.has(line))) return null;
      return { kind: 'repeat', lines: [...previous.lines] };
    }
    case 'compare':
      return { kind: action, lines: ranked.slice(0, 2).sort((a, b) => a.i - b.i).map(p => p.frame.text) };
    case 'predict': return { kind: action, lines: [content.question] };
    case 'practice': return { kind: action, lines: [content.question] };
    case 'idea': return { kind: action, lines: [content.note] };
    case 'example': return { kind: action, lines: [example] };
    default: return { kind: 'explain', lines: [current] };
  }
}
