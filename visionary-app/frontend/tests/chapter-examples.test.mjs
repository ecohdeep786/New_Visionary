import { composeQuestion, questionAttempt } from '../src/lib/firstQuestion.js';
import { guideContinuityCopy } from '../src/lib/guideContinuityCopy.js';
import { exampleCopy } from '../src/lib/chapterExamples.js';
import { homeCopy } from '../src/lib/homeCopy.js';
import { projectCopy } from '../src/lib/projectCopy.js';
import { connectedSurfaceCopy } from '../src/lib/connectedSurfaceCopy.js';
import { notesFor, notesTemplate } from '../src/lib/chapterNotes.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleFor, exampleContent, exampleSettings, suggestedProjectBrief, exampleModels, teachingModel, exampleInstructions } from '../src/lib/chapterExamples.js';
import { curriculumAskLink, curriculumLinkKind, requestedCurriculum, resolvedCurriculum, studyDestination,
  examplePath, exampleParams } from '../src/lib/curriculumLinks.js';
import { guideSelection, resolvedGuideSelection } from '../src/services/guideClient.js';
import { teachingSlides } from '../src/lib/teachingSlides.js';
import { chapterDiagram } from '../src/lib/courseOutline.js';
import { studyArt } from '../src/lib/studyArt.js';
import { readingContext } from '../src/lib/learningSessionPresentation.js';

const id = 'release:physics:chapter:3';
const ask = { key: 'ask', to: '/dashboard/ask' };
const params = href => new URL(href, 'https://example.test').searchParams;
test('the reading preview keeps the subject and chapter without repeating the heading or publisher', () => {
  const chapter = 'Mathematics › Grade IX textbook › Number System';
  assert.equal(readingContext({ title: 'Number System', subtitle: chapter }), 'Mathematics');
  assert.equal(readingContext({ title: 'Fractions', subtitle: chapter + ' › Fractions' }), 'Mathematics › Number System');
  assert.equal(readingContext({ title: 'Fractions', subtitle: chapter }), chapter);
  assert.equal(readingContext({ title: 'Fractions', subtitle: 'Mathematics' }), 'Mathematics');
});

test('the saved Ask destination names its last outline level, including a topic inside a chapter', () => {
  const chapter = 'release:subject:maths:book:level9:chapter:numbers';
  const topic = chapter + ':topic:ratio';
  for (const [reference, expected] of [[chapter, 'chapter'], [topic, 'topic'], [topic + ':concept:units', 'concept']]) {
    const selection = requestedCurriculum(params(curriculumAskLink(reference)));
    assert.equal(curriculumLinkKind(selection), expected);
  }
  for (const invalid of [null, '', 'root', 'release:book:9', chapter + ':topic:', topic + '&other=1', topic + ':old:3']) {
    assert.equal(curriculumLinkKind(invalid), null);
  }
});

test('source-only study and the private Build editor have localized guidance', () => {
  for (const lang of ['hi', 'bn']) {
    const t = connectedSurfaceCopy(lang);
    for (const label of ['Read the source and save your place. Some topics include practice questions.',
      'Use the official source for this topic. There are no published questions yet.']) {
      assert.notEqual(t(label), label);
    }
    assert.notEqual(projectCopy(lang)('Document'), 'Document');
    assert.notEqual(projectCopy(lang)('Document'), projectCopy(lang)('Canvas'));
  }
});

const chapters = [
  ['Electric Charges and Fields', 'physics', 'field', 'charge', 1],
  ['Current Electricity', 'physics', 'current', 'circuit', 2],
  ['Electrostatic Potential and Capacitance', 'physics', 'plates', 'capacitor', 0],
  ['Calculus', 'mathematics', 'slope', 'integral', 1],
  ['Probability', 'mathematics', 'chance', 'probability', 1],
];

test('a chapter requires a known subject and a whole matching name to include an example', () => {
  for (const [title, subject, model, art] of chapters) {
    assert.equal(studyArt({ title }), subject);
    assert.equal(chapterDiagram(title, subject), art);
    assert.equal(exampleFor('Chapter 3. ' + title, subject), model);
    assert.equal(exampleFor(title, 'history'), null);
    assert.equal(exampleFor(title + ' in medicine', subject), null);
  }
  assert.equal(exampleFor('विद्युत धारा', 'physics'), 'current');
  assert.equal(exampleFor('সম্ভাবনা', 'mathematics'), 'chance');
  assert.equal(exampleContent('toString', 'en'), null);
});

test('diagrams, prompts and project ideas agree across languages at every control position', () => {
  for (const [, , model, , answer] of chapters) {
    const en = exampleContent(model, 'en');
    for (const locale of ['en', 'hi', 'bn']) {
      const item = exampleContent(model, locale);
      assert.equal(item.correct, answer);
      assert.equal(new Set(item.choices).size, 3);
      assert.equal(item.results.length, item.settings.length);
      for (const field of ['hint', 'why', 'name', 'input', 'question', 'note', 'project', 'brief']) {
        assert.ok(item[field]?.trim());
        if (locale !== 'en') assert.notEqual(item[field], en[field], model + ' ' + field);
      }
      item.settings.forEach((_, index) => {
        assert.equal(exampleSettings(model, index), index);
        assert.ok(item.results[index]);
      });
      for (const invalid of [99, -1, NaN, 1.2, null]) {
        assert.equal(exampleSettings(model, invalid), en.initial ?? 0);
      }
    }
  }
  assert.deepEqual(exampleContent('current', 'en').results, ['3 V ÷ 3 Ω = 1 A', '6 V ÷ 3 Ω = 2 A', '9 V ÷ 3 Ω = 3 A']);
  assert.deepEqual(exampleContent('slope', 'en').results, ['Slope = −2', 'Slope = 0', 'Slope = 2', 'Slope = 4']);
});

test('direct chapter questions never inherit the previously viewed conversation', () => {
  const link = studyDestination(ask, { pathname: '/dashboard/learn', search: '?node=' + id });
  assert.equal(link, curriculumAskLink(id));
  const query = params(link);
  assert.equal(requestedCurriculum(query), id);
  const list = { view: { revision: 3, position: { conversationId: 'unrelated' } } };
  assert.equal(resolvedGuideSelection(guideSelection(query), list).id, null);
  assert.equal(resolvedGuideSelection(guideSelection(new URLSearchParams()), list).id, 'unrelated');
  assert.equal(studyDestination(ask, { pathname: '/dashboard/learn', search: '?session=lesson1' }), '/dashboard/ask?learning=lesson1');
  assert.equal(studyDestination(ask, { pathname: '/dashboard/learn', search: '?node=release:book:9' }), ask.to);
  assert.equal(studyDestination(ask, { pathname: '/dashboard/home', search: '?node=' + id }), ask.to);
});

test('a chapter link needs an exact, authorized reading from the current outline', () => {
  const data = { status: 'ready', source: { medium: 'en' }, trail: [{ kind: 'subject', id: 'physics' }, { kind: 'book' }],
    node: { kind: 'chapter', title: 'Current Electricity', id } };
  assert.deepEqual(resolvedCurriculum(data, id), { nodeId: id, title: 'Current Electricity', kind: 'chapter',
    locale: 'en', subject: 'physics', trail: [data.trail[0]] });
  assert.equal(resolvedCurriculum(null, id), null);
  assert.equal(resolvedCurriculum(data, 'other'), null);
  assert.equal(resolvedCurriculum({ ...data, status: 'denied' }, id), null);
  assert.equal(resolvedCurriculum({ ...data, node: { ...data.node, kind: 'book' } }, id), null);
  for (const query of ['curriculum=root', 'curriculum=x&curriculum=y', 'curriculum=', 'curriculum=..%2Fbad']) {
    assert.equal(requestedCurriculum(new URLSearchParams(query)), '');
  }
  assert.equal(requestedCurriculum(new URLSearchParams('conversation=abc&curriculum=x')), null);
});

test('return links preserve the diagram and step without leaking answers or accepting extra parameters', () => {
  const unsafe = { setting: '2', check: '1', answer: 'private', score: '4', curriculum: 'other', draft: 'notes' };
  const expected = { explore: '1', setting: '2', check: '1' };
  for (const section of ['ask', 'learn', 'build']) {
    const query = params(examplePath(section, id, unsafe));
    assert.deepEqual(Object.fromEntries(query), { [section === 'learn' ? 'node' : 'curriculum']: id, ...expected });
    assert.deepEqual(exampleParams(query), expected);
  }
  const from = new URL(examplePath('learn', id, unsafe), 'https://example.test');
  assert.equal(studyDestination(ask, from), examplePath('ask', id, expected));
  assert.deepEqual(exampleParams(new URLSearchParams('check=1&setting=3')), {});
  assert.deepEqual(exampleParams(new URLSearchParams('explore=1&setting=10&check=x')), { explore: '1' });
});

test('presenting a lesson includes only visible paragraphs and question prompts', () => {
  const lesson = { title: ' Forces ', instructions: 'Predict.\r\n  \r\nDraw.\nExplain.\n\n',
    checks: [{ prompt: 'What changes?', answer: 'hidden', score: 10 }, { prompt: '   ' }],
    notes: 'private', students: ['someone'], workspace: 'private' };
  const pages = teachingSlides(lesson);
  assert.deepEqual(pages, [{ kind: 'title', text: 'Forces' }, { kind: 'instruction', text: 'Predict.' },
    { kind: 'instruction', text: 'Draw.\nExplain.' }, { kind: 'question', text: 'What changes?' }]);
  assert.deepEqual(teachingSlides({ instructions: '   ' }), []);
  const formatted = '**Goal**\n\n- Read\n- Compare';
  assert.deepEqual(teachingSlides({ instructions: formatted }, true), [{ kind: 'instruction', text: formatted }]);
});

test('only a newly created empty project can offer an example brief, never an existing draft or version', () => {
  const seed = { id: 'new', model: 'current' };
  const record = { project: { projectId: seed.id }, head: null };
  const draft = { status: 'draft', body: '' };
  assert.equal(suggestedProjectBrief(seed, record, draft, 'hi'), exampleContent('current', 'hi').brief);
  assert.equal(suggestedProjectBrief(seed, record, { ...draft, body: 'work' }, 'en'), null);
  assert.equal(suggestedProjectBrief(seed, { ...record, head: {} }, draft, 'en'), null);
  assert.equal(suggestedProjectBrief(seed, { project: { projectId: 'other' } }, draft, 'en'), null);
  assert.equal(suggestedProjectBrief(seed, { project: { projectId: seed.id, learningOrigin: {} } }, draft, 'en'), null);
  assert.equal(suggestedProjectBrief(null, record, draft, 'en'), null);
  assert.equal(suggestedProjectBrief(seed, null, null, 'en'), null);
  assert.equal(draft.body, '');
});

const labChecks = [
  ['Moving Charges and Magnetism', 'physics', 'tracks', '4r'],
  ['Magnetism and Matter', 'physics', 'torque', '0'],
  ['Electromagnetic Induction', 'physics', 'flux', '1 V'],
  ['Alternating Current', 'physics', 'ac', '0 V'],
  ['Electromagnetic Waves', 'physics', 'spectrum', '50 MHz'],
  ['Ray Optics and Optical Instruments', 'physics', 'mirror', '40°'],
  ['Wave Optics', 'physics', 'waves', '0'],
  ['Dual Nature of Radiation and Matter', 'physics', 'photon', 'E / 2'],
  ['Atoms', 'physics', 'atom', '16a₀'],
  ['Nuclei', 'physics', 'decay', '5 g'],
  ['Semiconductor Electronics', 'physics', 'gate', '11'],
  ['Relations and Functions', 'mathematics', 'map', '11'],
  ['Algebra', 'mathematics', 'balance', '6'],
  ['Vectors and Three - Dimensional Geometry', 'mathematics', 'vector', '10'],
  ['Linear Programming', 'mathematics', 'region', '8'],
  ['Inverse Trigonometric Functions', 'mathematics', 'arcsin', '−30°'],
  ['Matrices', 'mathematics', 'matrix', '12'],
  ['Determinants', 'mathematics', 'area', '10'],
];

test('both outlines resolve exact chapter activities without using keywords or leaking between subjects', () => {
  assert.equal(exampleFor('Unit-I: Relations and Functions','mathematics'), 'map');
  assert.equal(exampleModels.length, 176);
  assert.equal(exampleFor('Laws of Motion','physics'), 'trolley');
  assert.equal(new Set(exampleModels).size, exampleModels.length);
  for (const [title, subject, key, answer] of labChecks) {
    assert.equal(exampleFor(title, subject), key);
    assert.equal(teachingModel(title), key);
    assert.equal(exampleFor(title, 'history'), null);
    assert.equal(exampleFor(title + ' and more', subject), null);
    const lab = exampleContent(key, 'en');
    assert.equal(lab.choices[lab.correct], answer);
    assert.equal(exampleSettings(key, -1), lab.initial);
    assert.equal(exampleSettings(key, 100), lab.initial);
    assert.equal(exampleSettings(key, lab.settings.length), lab.initial);
  }
  assert.equal(exampleSettings('__proto__', 1), 0);
  assert.equal(teachingModel('Atoms and moments'), undefined);
});

test('an activity can start a lesson in each language without including answer feedback', () => {
  for (const key of exampleModels) for (const language of ['en', 'hi', 'bn']) {
    const lab = exampleContent(key, language);
    assert.equal(teachingModel(lab.name), key);
    assert.equal(lab.results.length, lab.settings.length);
    assert.ok(lab.results.length >= 2 && lab.results.length <= 4);
    assert.ok(lab.choices[lab.correct]);
    assert.ok(lab.project && lab.brief && lab.note && lab.hint && lab.why);
    for (const [i, setting] of lab.settings.entries()) {
      const instructions = exampleInstructions(lab, i);
      assert.ok(instructions.includes(setting) && instructions.includes(lab.results[i]));
      assert.ok(instructions.endsWith(lab.question));
      assert.ok(instructions.length <= 3000);
      assert.ok(!instructions.includes('undefined'));
      assert.equal(exampleSettings(key, i), i);
    }
  }
});

test('teaching language is optional and may travel with the example but the answer may not', () => {
  for (const language of ['en','hi','bn']) {
    const options = { setting: '2', teach: language, check: '1', answer: '12', text: 'private' };
    for (const page of ['learn', 'ask', 'build']) {
      const query = params(examplePath(page, id, options));
      assert.deepEqual(exampleParams(query), { explore:'1', setting:'2', teach:language, check:'1' });
      assert.ok(!query.has('answer') && !query.has('text'));
    }
  }
  assert.deepEqual(exampleParams(new URLSearchParams('explore=1&teach=invalid')), { explore: '1' });
});

test('a numbered teacher topic can open the corresponding demonstration', () => {
  assert.equal(teachingModel('Chapter–3: Current Electricity'), 'current');
  assert.equal(teachingModel('Chapter 3: Current Electricity and other issues'), undefined);
});

test('notes offer three authored prompts only for a new private document', () => {
  const record = { project: { projectId: 'abc' } };
  const draft = { body: '', status: 'draft' };
  for (const subject of ['history','chemistry','literature','psychology','accountancy','other']) {
    const guide = notesFor(subject, 'en');
    const seed = { model: guide.model, id: 'abc' };
    assert.equal(guide.prompts.length, 3);
    assert.equal(suggestedProjectBrief(seed, record, draft, 'en'), guide.brief);
    assert.equal(suggestedProjectBrief(seed, record, { ...draft, body: 'My notes' }, 'en'), null);
    assert.equal(suggestedProjectBrief(seed, record, { ...draft, status: 'completed' }, 'en'), null);
    assert.notEqual(notesTemplate(guide.model, 'bn').brief, guide.brief);
    assert.notEqual(notesTemplate(guide.model, 'hi').brief, guide.brief);
  }
  assert.equal(notesTemplate('notes-__proto__', 'en'), null);
  assert.equal(notesTemplate('notes-missing', 'en'), null);
});

test('a reading is opt-in, removable, and never edits a typed question', () => {
  const text = 'At 9 V, why does the current triple?';
  const reading = { line: 'Current in a circuit · Voltage 9 V → 9 V ÷ 3 Ω = 3 A' };
  assert.equal(composeQuestion(text, null), text);
  assert.equal(composeQuestion(text, reading), text + '\n\n' + reading.line);
  assert.equal(composeQuestion('', reading), '');
  assert.equal(composeQuestion('  ', reading), '');
  assert.equal(composeQuestion(text, null), text);
  assert.ok(composeQuestion('a'.repeat(4000), reading).length > 4000);
  const context = { kind: 'curriculum', id };
  const withReading = questionAttempt(null, composeQuestion(text, reading), false, context);
  assert.notEqual(questionAttempt(withReading, text, false, context).commandId, withReading.commandId);
  assert.equal(withReading.send, false);
});

test('the new study and project controls have translations and a reason for each answer', () => {
  for (const lang of ['hi', 'bn']) {
    for (const [copy, keys] of [
      [guideContinuityCopy, ['Question ideas', 'Remove example', 'Example added',
        'Shorten your question to include the example.', 'AI replies are unavailable. You can save a private draft.']],
      [exampleCopy, ['How it works', 'Check understanding', 'Show answer']],
      [homeCopy, ['Your child’s progress', 'Sharing settings', 'What can I see?', 'Study time',
        'What skill would you like to learn?', 'Invite your team', 'Once people join, you can group them into cohorts.',
        'Setting a goal helps you choose what to learn and build. It doesn’t share your personal work with your employer.']],
      [projectCopy, ['Search and filter', 'Start with a private document or choose an idea.']],
    ]) {
      for (const key of keys) assert.notEqual(copy(lang)(key), key);
    }
  }
  for (const lang of ['en', 'hi', 'bn']) {
    for (const key of exampleModels) {
      const { choices, correct, why } = exampleContent(key, lang);
      assert.ok(choices[correct] && why, key + ' ' + lang);
    }
  }
});
