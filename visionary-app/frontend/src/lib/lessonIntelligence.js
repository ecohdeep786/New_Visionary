import { hintReadings, lessonReply } from './lessonReply.js';
import { lessonApplication } from './lessonApplications.js';

// This finite answer space is shared by inference and the player. A model
// never supplies a URL, a grade, an instruction to run, or an unreviewed fact.
export function lessonEvidence({ content, frames, model, teacher }) {
  const rows = [{ kind: 'idea', text: content.note }];
  frames.slice(1, -1).forEach((frame, i) => rows.push({ kind: 'explain', step: i + 1, text: frame.text }));
  rows.push({ kind: 'hint', text: content.hint });
  if (!teacher) rows.push({ kind: 'reason', text: content.why, match: content.question });
  const application = lessonApplication(model, 'en');
  rows.push({ kind: 'example', text: application?.question ?? content.brief });
  return rows.filter(row => typeof row.text === 'string' && row.text.length && row.text.length < 600);
}

export function groundedTurn(lesson, selection, question = '') {
  const rows = lessonEvidence(lesson);
  if (!Number.isInteger(selection?.index) || !rows[selection.index]) return null;
  const row = rows[selection.index];
  if (!matchesReadings(electricalReadings(question), row.text)) return null;
  // Teacher presentations withhold the solution. Teachers reveal the
  // answer explicitly in the existing class prediction panel.
  if (lesson.teacher && row.kind === 'reason') return null;
  return { kind: row.kind, lines: [row.text], step: row.step };
}

// A guided explanation stays in the existing example. The last scene in
// the source is a project brief, so finish with a spoken check instead.
export function teachingStep(lesson, position) {
  const { frames, model, content } = lesson;
  if (!Number.isSafeInteger(position) || position < 0 || position >= frames.length) return null;
  if (position === frames.length - 1) {
    const application = lessonApplication(model, 'en');
    return application ? { kind: 'example', lines: [application.question] }
      : { kind: 'predict', lines: [content.question] };
  }
  return { kind: position === 0 ? 'idea' : 'explain', lines: [frames[position].text], step: position };
}

export function teachingCommand(text) {
  const phrase = text.toLowerCase().replace(/[.!?,]+/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(?:please |(?:could|can|would) you )/, '').replace(/ please$/, '');
  if (/^(?:teach (?:me|us)(?: this)?|(?:start|begin) (?:the |a )?(?:lesson|demo|explanation)|(?:talk|walk) (?:me|us) through (?:this|it)|show (?:me |us )?(?:how (?:this|it) works|the steps)|explain (?:this |it )?step by step)$/.test(phrase)) return 'teach';
  if (/^(?:continue(?: the lesson)?|keep going|go on|carry on|resume(?: the lesson)?)$/.test(phrase)) return 'resume';
  if (/^(?:pause|hold on|wait|stop(?: speaking| talking)?)$/.test(phrase)) return 'pause';
  if (/^(?:end (?:the )?(?:conversation|session)|(?:turn|switch) off (?:the |my )?(?:mic|microphone)|stop listening)$/.test(phrase)) return 'stop';
  return null;
}

export function lessonCheck(lesson, turn) {
  if (lesson.teacher) return null;
  const target = turn?.kind === 'predict' ? lesson.content :
    turn?.kind === 'example' ? lessonApplication(lesson.model, 'en') : null;
  return target?.question && turn.lines?.at(-1) === target.question && Array.isArray(target.choices) ? target : null;
}

// Use the first reading mentioned by a hint, including when comparing
// in reverse order. The user's words never become scene coordinates.
export function withHintScene(lesson, turn) {
  if (!['hint', 'retry'].includes(turn?.kind)) return turn;
  const [step] = hintReadings(lesson.model, lesson.content.settings, turn.lines[0]);
  return step ? { ...turn, step } : turn;
}

// Only a selected, visible option can trigger a local ungraded retry.
export function checkChoice(lesson, question, index) {
  const target = lessonCheck(lesson, question);
  if (!target || !Number.isInteger(index) || !target.choices[index]) return null;
  return index === target.correct ? { kind: 'feedback', lines: [target.why] }
    : withHintScene(lesson, { kind: 'retry', lines: [target.hint, target.question] });
}

export function directedTurn(lesson, text, previous, pending) {
  const { content, frames, step, model, teacher } = lesson;
  const phrase = text.trim().replace(/[.!?]+$/, '').toLowerCase();
  if (/^(?:please )?(?:repeat(?: that)?|say (?:it|that) again|once more)$/.test(phrase) && previous) {
    const allowed = new Set([...lessonEvidence(lesson).map(row => row.text), content.question]);
    if (previous.lines?.length && previous.lines.length <= 2 && previous.lines.every(line => allowed.has(line)))
      return { kind: 'repeat', lines: [...previous.lines] };
  }
  if (/^(?:what (?:can|should) i ask(?: (?:my|the) (?:students|class))?|quiz me|ask me(?: a question)?|can you test me)$/.test(phrase)) {
    return { kind: 'predict', lines: [content.question] };
  }
  const result = lessonReply({ content, frames, step, model, previous, pending, text, locale: 'en' });
  if (!result) return null;
  // A rejected semantic match must not fall through to a similar but
  // incompatible scene selected by the local lesson commands.
  if (!matchesReadings(electricalReadings(text), result.lines.join(' '))) return null;
  // Voice never submits work, selects a class answer or writes an assessment.
  if (['feedback', 'retry'].includes(result.kind)) {
    const target = lessonCheck(lesson, pending);
    return target ? { kind: 'hint', lines: [target.hint] } : null;
  }
  if (teacher && result.lines?.includes(content.why)) return null;
  return withHintScene(lesson, result);
}

// Refer back only to the last approved passage, never to a transcript.
export function followUpQuery(text, previous, rows, step) {
  const phrase = text.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/,?\s+please$/, '')
    .replace(/^(?:please,? )?(?:(?:could|can|would) you )?/, '');
  const follow = /^(?:why(?: is that| does (?:it|that) happen| so)?|how (?:so|come)|say (?:it|that) (?:more )?simply|explain (?:it |that |this )?(?:again|differently|(?:in )?another way|in simpler words))$/.test(phrase);
  if (!follow) return null;
  const index = Number.isInteger(previous) && rows[previous] ? previous : rows.findIndex(row => row.step === step);
  const prior = rows[index];
  return prior && { text: prior.text, index };
}

// Use the last passage as the subject of a short follow-up. Two scenes
// from one lesson can cover different ideas (e.g. breathing and jumping).
// Keep the tutor's order among related passages, without a second encode.
export function relatedMove(previous, order, vectors, recent, classroomRows) {
  const anchor = vectors[previous];
  if (!anchor) return null;
  const start = order.indexOf(previous) + 1;
  const options = [...order.slice(start), ...order.slice(0, start)].filter(i => i !== previous)
    .map(index => ({ index, score: vectors[index].reduce((sum, n, i) => sum + n * anchor[i], 0) }))
    .filter(move => move.score >= .30);
  if (!options.length) return null;
  const best = Math.max(...options.map(move => move.score));
  const close = options.filter(move => move.score >= best - .08);
  const fresh = close.filter(move => move.index !== recent);
  // When a teacher asks again during a demonstration, offer a relevant
  // discussion cue before changing the experiment. Never force a weak match.
  if (classroomRows?.[previous]?.kind === 'explain') {
    for (const kind of ['hint', 'idea']) {
      const cue = fresh.find(move => classroomRows[move.index].kind === kind);
      if (cue) return cue.index;
    }
  }
  return (fresh[0] ?? close[0]).index;
}

const common = new Set('what when where which does would could that this will each happens happen please explain about have same with from show between relationship there then them their into'.split(' '));
function terms(text) {
  return new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(word => !common.has(word)));
}

// Semantic similarity alone cannot distinguish nearby numeric settings.
// Keep each value attached to its unit. Never use a suffix of a signed,
// compound or fractional reading as a positive whole number.
const smallNumbers = ('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen ' +
  'fifteen sixteen seventeen eighteen nineteen').split(' ');
const readingPattern = new RegExp('\\b(\\d+(?:\\.\\d+)?|' + smallNumbers.join('|') +
  '|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion)' +
  '[ -]*(kilo|mega|milli|micro|k|m|µ)?(volts?|v|amps?|amperes?|a|ohms?|ω)(?![\\p{L}\\p{N}])', 'gu');
function electricalReadings(text) {
  const readings = [];
  for (const match of text.toLowerCase().matchAll(readingPattern)) {
    const before = match.input.slice(0, match.index);
    const spoken = smallNumbers.indexOf(match[1]);
    const number = spoken >= 0 ? spoken : Number(match[1]);
    if (match[2] || !Number.isFinite(number) ||
        /[−+/.-]\s*$|\d,\s*$|\b(?:negative|minus|plus|point|hundred|thousand|million|billion|trillion|[a-z]+ty)\s*$/.test(before)) {
      readings.push(null);
      continue;
    }
    const unit = match[3].startsWith('ohm') ? 'ω' : match[3][0];
    readings.push(number + unit);
  }
  return readings;
}

export function hasCircuitReading(text) {
  return electricalReadings(text).some(value => value !== null);
}

function matchesReadings(readings, text) {
  if (!readings.length) return true;
  const values = electricalReadings(text);
  return readings.every(value => value !== null && values.includes(value));
}

export function rankEvidence(scores, step, previous, lecture, question = '', follow = null) {
  if (!Array.isArray(scores) || scores.length !== lecture.length || scores.some(x => !Number.isFinite(x))) return [];
  const readings = electricalReadings(question);
  if (readings.includes(null)) return [];
  const rows = scores.map((score, index) => {
    const row = lecture[index];
    const bias = follow ? (['reason', 'idea'].includes(row.kind) ? .14 : 0) :
      (row.step === step ? .035 : 0) + (index === previous ? .015 : 0);
    return { index, score, adjusted: score + bias, terms: terms(row.text) };
  }).filter(row => {
    if (row.index === follow?.index || row.score < .25) return false;
    if (!readings.length) return true;
    const evidence = lecture[row.index];
    return evidence.kind === 'explain' && matchesReadings(readings, evidence.text);
  });
  if (!rows.some(row => row.score >= .3)) return [];
  // When multiple scenes concern the same object, a distinctive detail
  // (e.g. stored charge) is more useful than a repeated title or the active scene.
  if (!follow) for (const word of terms(question)) {
    const hits = rows.filter(row => row.terms.has(word));
    for (const row of hits) row.adjusted += .21 / hits.length;
  }
  rows.sort((a, b) => b.adjusted - a.adjusted);
  return rows.filter(x => x.adjusted >= rows[0].adjusted - .1).slice(0, 3)
    .map(({ index, score }) => ({ index, score }));
}

export function verifySpokenText(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 0 && text.length <= 400 && /[a-z0-9]/i.test(text) &&
    !/^\[.*\]$|^\(.*\)$|[\u0000-\u001f\u007f]/.test(text) ? text : '';
}

export function needsReadback(text) {
  return /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/i.test(text)
    || /\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion)\b/i.test(text)
    || /[0-9%Ω°]|\b(?:negative|positive|volts?|watts?|amps?|amperes?|ohms?|metres?|centimetres?|kilograms?|grams?|percent|point|minus|plus|times|divided)\b/i.test(text);
}
