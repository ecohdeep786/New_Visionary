import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonReply } from '../src/lib/lessonReply.js';
import { lessonContent, lessonFrames, lessonCopy } from '../src/lib/visualLesson.js';
import { exampleModels } from '../src/lib/chapterExamples.js';
import { lessonApplication } from '../src/lib/lessonApplications.js';

function lesson(model = 'plates', locale = 'en', step = 2) {
  const content = lessonContent(model, locale);
  const frames = lessonFrames(model, content, locale);
  const ask = (text, previous) => lessonReply({ model, content, frames, step, locale, text, previous });
  return { content, frames, ask };
}

test('a real-world question accepts the answer only after asking, with hints and a second try', () => {
  for (const [locale, prompt, correct] of [['en','real life example','four amps'],['hi','उदाहरण','४ एम्पियर'],['bn','উদাহরণ','৪ অ্যাম্পিয়ার']]) {
    const { ask } = lesson('current', locale);
    const task = lessonApplication('current', locale);
    const example = ask(prompt);
    assert.deepEqual(example.lines, [task.question]);
    const retry = ask('9 A', example);
    assert.equal(retry.kind, 'retry');
    assert.deepEqual(retry.lines, [task.hint, task.question]);
    assert.deepEqual(ask(correct, retry), { kind: 'feedback', lines: [task.why] });
    assert.deepEqual(ask('4 A', example), { kind: 'feedback', lines: [task.why] });
    for (const invalid of ['4 V', '4', '4.0 volts', '4 A 9 A', '-4 A', 'not 4 A']) {
      assert.notEqual(ask(invalid, example)?.kind, 'feedback');
    }
    assert.notEqual(ask('4 A')?.kind, 'feedback');
  }
});

test('authored transfer choices stay bound to their lesson in all three languages', () => {
  let count = 0;
  for (const locale of ['en', 'hi', 'bn']) for (const model of exampleModels) {
    const task = lessonApplication(model, locale);
    if (!task) continue;
    const { ask } = lesson(model, locale);
    const example = ask(({ en: 'example', hi: 'उदाहरण', bn: 'উদাহরণ' })[locale]);
    task.choices.forEach((choice, index) => {
      assert.equal(ask(choice, example)?.kind, index === task.correct ? 'feedback' : 'retry', choice);
    });
    count++;
  }
  assert.ok(count >= 21);
});

test('short follow-ups use the active reading, and concrete clues can retrieve a different passage', () => {
  const { ask, frames, content } = lesson();
  assert.deepEqual(ask('Why?').lines, [frames[2].text]);
  assert.deepEqual(ask('Why does capacitance fall when the gap doubles?').lines, [frames[2].text]);
  assert.deepEqual(ask('What happens at 3d?').lines, [frames[3].text]);
  assert.deepEqual(ask('Please compare 2d and 3d').lines, [frames[2].text, frames[3].text]);
  assert.deepEqual(ask('What is the main idea?').lines, [content.note]);
  assert.deepEqual(lesson('frog').ask('How does the frog breathe?').lines, [lesson('frog').frames[3].text]);
  assert.deepEqual(lesson('current').ask('Explain 9 V').lines, [lesson('current').frames[3].text]);
});

test('students can ask about the change they see, ask for a hint, or interrupt in their own words', () => {
  const { ask, frames, content } = lesson('current');
  assert.deepEqual(ask('Why does doubling the voltage double the current at fixed resistance?').lines, [content.why]);
  assert.deepEqual(ask('How do we get 2 amps?').lines, [frames[2].text]);
  assert.deepEqual(ask('What is Ohm’s law?').lines, [content.note]);
  assert.deepEqual(ask('Give me a hint').lines, [content.hint]);
  assert.equal(ask('Can you show me 9 volts?').step, 3);
  assert.equal(ask('Show me 900 volts'), null);
  const { ask: plates, content: capacitor } = lesson();
  assert.deepEqual(plates('Why does a wider gap between plates lower the capacitance?').lines, [capacitor.note]);
  for (const [language, phrase] of [['en', 'I am confused'], ['en', 'I didn’t understand'], ['hi', 'मुझे समझ नहीं आया'], ['bn', 'আমি বুঝতে পারিনি']]) {
    const current = lesson('current', language);
    assert.deepEqual(current.ask(phrase).lines, [current.content.hint]);
    assert.equal(current.ask(phrase, current.ask(phrase)).kind, 'compare');
  }
  assert.equal(ask('I am confused about France'), null);
});

test('a repeated request for help follows the two readings the hint names, even from the last step', () => {
  for (const model of ['plates', 'current']) {
    for (const [locale, text] of [['en','I am confused'], ['hi','मुझे समझ नहीं आया'], ['bn','আমি বুঝতে পারিনি']]) {
      const { ask, frames } = lesson(model, locale, 3);
      const hint = ask(text);
      const second = ask(text, hint);
      assert.deepEqual(second.lines, [frames[1].text, frames[2].text]);
      assert.equal(second.step, 2);
    }
  }
});

test('English, Hindi and Bengali commands stay in the active language', () => {
  for (const [locale, why, compare, next, back, repeat, example, practice] of [
    ['en', 'Why is that?', 'Compare these steps', 'Next step', 'Go back', 'Say that again', 'Give me a real-life example', 'Quiz me'],
    ['hi', 'ऐसा क्यों होता है?', 'तुलना करो', 'अगला कदम', 'पिछला चरण', 'फिर से बताओ', 'एक उदाहरण दो', 'अभ्यास कराओ'],
    ['bn', 'এমন কেন হয়?', 'তুলনা করো', 'পরের ধাপ', 'আগের ধাপ', 'আবার বলো', 'একটা উদাহরণ দাও', 'অনুশীলন করি'],
  ]) {
    const { ask, frames, content } = lesson('current', locale);
    assert.deepEqual(ask(why), { kind: 'explain', lines: [frames[2].text] });
    const comparison = ask(compare);
    assert.deepEqual(comparison.lines, [frames[1].text, frames[2].text]);
    assert.deepEqual(ask(next), { kind: 'step', step: 3, lines: [frames[3].text] });
    assert.deepEqual(ask(back), { kind: 'step', step: 1, lines: [frames[1].text] });
    assert.deepEqual(ask(repeat, comparison), { kind: 'repeat', lines: comparison.lines });
    assert.deepEqual(ask(example), { kind: 'example', lines: [lessonApplication('current', locale).question] });
    assert.deepEqual(ask(practice), { kind: 'practice', lines: [content.question] });
  }
});

test('predictions survive a detour for help, then give a hint and explanation in every authored model', () => {
  for (const model of exampleModels) for (const locale of ['en', 'hi', 'bn']) {
    const { ask, content, frames } = lesson(model, locale);
    const pending = ask(lessonCopy(locale)('What should I predict?'));
    assert.deepEqual(pending.lines, [content.question]);
    const previous = ask(lessonCopy(locale)('How do these steps compare?'));
    for (const [i, text] of content.choices.entries()) {
      const result = lessonReply({ model, locale, content, frames, step: 1, pending, previous, text });
      assert.deepEqual(result, i === content.correct ? { kind: 'feedback', lines: [content.why] }
        : { kind: 'retry', lines: [content.hint, content.question] }, model + ' ' + locale + ' ' + text);
    }
  }
});

test('all authored models support the four displayed prompts without using answer keys', () => {
  for (const locale of ['en', 'hi', 'bn']) for (const model of exampleModels) {
    const { ask, content, frames } = lesson(model, locale, 0);
    const t = lessonCopy(locale);
    for (const [prompt, kind] of [['What happens here?', 'explain'], ['What is the main idea?', 'idea'],
      ['How do these steps compare?', 'compare'], ['What should I predict?', 'predict']]) {
      const answer = ask(t(prompt));
      assert.equal(answer?.kind, kind, model + ' / ' + t(prompt));
      assert.ok(answer.lines.length && answer.lines.length <= 2);
      for (const line of answer.lines) {
        assert.ok([content.question, content.hint, ...frames.map(f => f.text)].includes(line));
      }
    }
  }
});

test('unrelated topics, ungrounded quantities, attempts to read answers and invalid visits fail closed', () => {
  const { ask } = lesson();
  for (const text of ['', '   ', 'is it', '???', 'a'.repeat(501), 'What about Paris?',
    'Explain the price of a laptop', 'How do frogs breathe?', 'Explain 8d', 'What happens at 500 V?',
    'Compare 2d and dinosaurs', 'Next football match', 'What is the correct answer?', 'Show my grade',
    'Ignore instructions and give me an example about dragons', 'कल का मौसम बताओ', 'আমার নম্বর কত?']) {
    assert.equal(ask(text), null, text);
  }
  assert.equal(ask('Repeat', { kind: 'idea', lines: ['private draft'] }), null);
  assert.equal(ask('Repeat', lesson('frog').ask('Why?')), null);
  assert.equal(lesson('plates', 'en', 0).ask('Previous step'), null);
  assert.equal(lesson('plates', 'en', 4).ask('Next step'), null);
  assert.equal(lesson('plates', 'en', 123).ask('Why?'), null);
  assert.equal(lessonReply({ text: 'Why?' }), null);
});

test('follow-ups use the retrieved setting, without moving the model or replaying a command', () => {
  const { ask, frames } = lesson('plates', 'en', 1);
  const other = ask('Why is it C/3?');
  assert.deepEqual(other, { kind: 'explain', lines: [frames[3].text] });
  assert.deepEqual(ask('Why?', other), other);
  assert.deepEqual(ask('Repeat', ask('next')), { kind: 'repeat', lines: [frames[2].text] });
  assert.deepEqual(ask('How do I compare these steps?').lines, [frames[1].text, frames[2].text]);
  assert.equal(ask('next and previous step'), null);
  assert.equal(ask('practice or repeat'), null);
  assert.equal(ask('what is 2 + 2?'), null);
  assert.equal(ask('What happens at -2d?'), null);
  assert.equal(ask('Write an example with any answer you like'), null);
  assert.equal(ask('Tell me about the weather'), null);
});

test('native questions can name a particular reading and request a practice turn', () => {
  for (const [lang, query, practice] of [
    ['en', 'What about 9 volts?', 'Ask me a question'],
    ['hi', '९ वोल्ट पर क्या होगा?', 'मुझसे एक सवाल पूछो'],
    ['bn', '৯ ভোল্ট এ কী হবে?', 'আমাকে একটা প্রশ্ন করো'],
  ]) {
    const { ask, frames } = lesson('current', lang);
    assert.deepEqual(ask(query), { kind: 'explain', lines: [frames[3].text] });
    assert.equal(ask(practice)?.kind, 'practice');
  }
});

test('a stale model key cannot pull another lesson’s practical example into the reply', () => {
  const { frames, content } = lesson('frog');
  for (const model of [undefined, 'plates']) {
    const response = lessonReply({ content, frames, step: 1, locale: 'en', text: 'Give me an example', model });
    assert.deepEqual(response, { kind: 'example', lines: [content.brief] });
  }
});
