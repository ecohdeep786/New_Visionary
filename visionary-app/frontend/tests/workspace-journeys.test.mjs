import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recoveryText } from '../src/lib/readRecovery.js';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { guideContinuityCopy } from '../src/lib/guideContinuityCopy.js';
import { connectedSurfaceCopy } from '../src/lib/connectedSurfaceCopy.js';
import { personalCurriculumCopy } from '../src/lib/personalCurriculumCopy.js';
import { supportCopy } from '../src/lib/supportCopy.js';
import { careerCopy } from '../src/lib/careerCopy.js';

const component = name => readFileSync(new URL('../src/components/dashboard/' + name + '.jsx', import.meta.url), 'utf8');

test('Learn distinguishes lesson sessions from a saved reading position in Progress', () => {
  for (const locale of ['en', 'hi', 'bn']) {
    const t = connectedSurfaceCopy(locale);
    assert.notEqual(t('Saved learning'), t('Lesson sessions'));
    const emptyHistory = 'No saved chapters or lesson sessions yet';
    assert.notEqual(t('No lesson sessions yet'), t(emptyHistory));
    if (locale !== 'en') assert.notEqual(t(emptyHistory), emptyHistory);
  }
  const history = component('ConnectedLearningHistory');
  assert.match(history, /'Saved learning'\) : 'Lesson sessions'/);
  assert.match(history, /'No lesson sessions yet'/);
});

test('the landing question saves a draft and does not promise that it was sent', () => {
  const composer = component('GuideLanding');
  assert.match(composer, /aria-label=\{t\('Save question'\)\}/);
  assert.doesNotMatch(composer, /Send question|Changes save automatically/);
  assert.match(composer, /!event.nativeEvent.isComposing/);
  for (const locale of ['en', 'hi', 'bn']) {
    const t = guideContinuityCopy(locale);
    assert.ok(t('Save question').includes(t('Save')));
  }
});

test('teacher goals use classroom language while other career labels stay intact', () => {
  assert.equal(careerCopy('en', true)('Skill track'), 'Skill to improve');
  assert.equal(careerCopy('en', false)('Skill track'), 'Skill track');
  for (const locale of ['en', 'hi', 'bn']) {
    const { roles } = supportCopy(locale);
    assert.equal(roles.teacher.length, 3);
    assert.equal(roles.student.length, 3);
    assert.notEqual(roles.teacher[2], roles.student[2]);
  }
});

test('the instruction preview uses the same formatted content as the student and has a named dismissal', () => {
  const editor = component('AssignmentInstructions');
  assert.match(editor, /aria-haspopup="dialog"/);
  assert.match(editor, /<dialog [^>]+aria-labelledby/);
  assert.match(editor, /<Instructions text=\{text\} \/>/);
  assert.match(editor, /aria-label=\{t\('Close preview'\)\}/);
  assert.match(editor, /preview.current.close\(\)/);
});

for (const locale of ['hi', 'bn']) {
  test('workspace actions have localized labels in ' + locale, () => {
    const groups = [
      [classroomCopy(locale), ['Student directory', 'Close preview', 'Student preview', 'Awaiting review',
        'Across all classes', 'Turn this lesson into an assignment', 'Teacher connections are unavailable here']],
      [key => recoveryText(locale, key), ['connections', 'support']],
      [connectedSurfaceCopy(locale), ['Lesson sessions', 'No lesson sessions yet', 'You can still use your learning tools.']],
      [personalCurriculumCopy(locale), ['This chapter has no separate topics in Visionary yet.']],
      [guideContinuityCopy(locale), ['Save', 'Save question', 'Save to start a conversation.']],
    ];
    for (const [t, labels] of groups) for (const label of labels) {
      assert.ok(t(label)?.trim());
      assert.notEqual(t(label), label);
      assert.match(t(label), locale === 'hi' ? /\p{Script=Devanagari}/u : /\p{Script=Bengali}/u);
    }
  });
}
