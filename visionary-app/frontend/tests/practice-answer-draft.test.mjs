import assert from 'node:assert/strict';
import test from 'node:test';
import { practiceAnswerDraft, matchesPracticeDraft } from '../src/lib/practiceAnswerDraft.js';

const question = { prompt: 'Which is larger?', options: ['1/3', '1/4'] };
const practice = { round: 0, total: 2, question };
const lesson = {
  session: { id: 'lesson', revision: 7, sourceVersion: 'edition-a' }, resume: { revision: 3 },
  practice, publishedLesson: { locale: 'en' },
};

test('only an unsaved change creates a private selection, including clearing a saved draft', () => {
  assert.equal(practiceAnswerDraft(lesson, null, 'en'), null);
  const saved = { ...lesson, practice: { ...practice, selection: 1 } };
  assert.equal(practiceAnswerDraft(saved, 1, 'en'), null);
  const erased = practiceAnswerDraft(saved, null, 'en');
  assert.equal(erased.selection, null);
  assert.ok(matchesPracticeDraft(erased, saved));
  const chosen = practiceAnswerDraft(lesson, 0, 'en');
  assert.ok(matchesPracticeDraft(chosen, structuredClone(lesson)));
  assert.equal(chosen.question.options[chosen.selection], '1/3');
});

test('another device changing the question or advancing cannot transfer the answer to the new prompt', () => {
  const draft = practiceAnswerDraft(lesson, 1, 'en');
  for (const change of [
    { practice: undefined }, { practice: { ...practice, question: null } },
    { practice: { ...practice, passed: false } }, { practice: { ...practice, passed: true } },
    { practice: { ...practice, round: 1 } }, { practice: { ...practice, question: { ...question, prompt: 'Which is smaller?' } } },
    { practice: { ...practice, question: { ...question, options: ['1/4', '1/3'] } } },
    { session: { ...lesson.session, revision: 8 } }, { session: { ...lesson.session, id: 'another' } },
    { session: { ...lesson.session, sourceVersion: 'edition-b' } }, { resume: { revision: 4 } },
  ]) {
    assert.equal(matchesPracticeDraft(draft, { ...lesson, ...change }), false);
    assert.equal(draft.question.prompt, 'Which is larger?');
    assert.equal(draft.question.options[draft.selection], '1/4');
  }
});

test('an authored question keeps its original localized wording for copying', () => {
  const data = { ...lesson, publishedLesson: undefined, practice: {
    ...practice, question: { ...question, prompt: { en: 'Which is larger?', hi: 'कौन बड़ा है?' } },
  } };
  const draft = practiceAnswerDraft(data, 1, 'hi');
  assert.equal(draft.question.prompt, 'कौन बड़ा है?');
  assert.equal(draft.locale, 'hi');
  assert.ok(matchesPracticeDraft(draft, data));
});
