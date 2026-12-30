import { lessonReply } from './lessonReply.js';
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

export function groundedTurn(lesson, selection) {
  const rows = lessonEvidence(lesson);
  if (!Number.isInteger(selection?.index) || !rows[selection.index]) return null;
  const row = rows[selection.index];
  // Teacher presentations withhold the solution. Teachers reveal the
  // answer explicitly in the existing class prediction panel.
  if (lesson.teacher && row.kind === 'reason') return null;
  return { kind: row.kind, lines: [row.text], step: row.step };
}

export function directedTurn(lesson, text, previous) {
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
  const result = lessonReply({ content, frames, step, model, previous, text, locale: 'en' });
  if (!result) return null;
  // Voice never submits work, selects a class answer or writes an assessment.
  if (['feedback', 'retry'].includes(result.kind)) return null;
  if (teacher && result.lines?.includes(content.why)) return null;
  return result;
}

// Refer back only to the last approved passage, never to a transcript.
export function followUpQuery(text, previous, rows, step) {
  const phrase = text.trim().toLowerCase().replace(/[.!?]+$/, '');
  const follow = /^(?:why(?: is that| does (?:it|that) happen| so)?|how (?:so|come)|say (?:it|that) (?:more )?simply|(?:can you )?explain (?:it |that )?(?:again|another way|in simpler words))$/.test(phrase);
  if (!follow) return null;
  const index = Number.isInteger(previous) && rows[previous] ? previous : rows.findIndex(row => row.step === step);
  const prior = rows[index];
  return prior && { text: prior.text, index };
}

const common = new Set('what when where which does would could that this will each happens happen please explain about have same with from show between relationship there then them their into'.split(' '));
function terms(text) {
  return new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(word => !common.has(word)));
}

export function rankEvidence(scores, step, previous, lecture, question = '', follow = null) {
  if (!Array.isArray(scores) || scores.length !== lecture.length || scores.some(x => !Number.isFinite(x))) return [];
  const rows = scores.map((score, index) => {
    const row = lecture[index];
    const bias = follow ? (['reason', 'idea'].includes(row.kind) ? .14 : 0) :
      (row.step === step ? .035 : 0) + (index === previous ? .015 : 0);
    return { index, score, adjusted: score + bias, terms: terms(row.text) };
  }).filter(row => row.index !== follow?.index && row.score >= .25);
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
