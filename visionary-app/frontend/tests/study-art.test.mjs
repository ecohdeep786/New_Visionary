import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { roleMentorCopy } from '../src/lib/roleMentorCopy.js';
import { studyArt } from '../src/lib/studyArt.js';

test('subjects use distinct subject symbols without depending on curriculum order', () => {
  const names = ['mathematics', 'physics', 'accountancy', 'biology', 'business-studies', 'chemistry',
    'economics', 'english', 'geography', 'history', 'home-science', 'political-science', 'psychology', 'sociology'];
  const artwork = names.map(name => studyArt({ subject: 'release:subject:' + name }));
  assert.equal(new Set(artwork).size, names.length);
  const symbols = readFileSync(new URL('../src/components/ui/StudyArt.jsx', import.meta.url), 'utf8');
  for (const art of [...artwork, 'prepare', 'ask', 'build', 'insights', 'practice', 'classes', 'growth', 'language', 'library']) {
    assert.match(symbols, new RegExp('\\b' + art + ': '));
  }
});

test('subject selection follows supported scripts and falls back to the activity without emitting record text', () => {
  assert.equal(studyArt({ title: 'Electric field lines', activity: 'build' }), 'physics');
  assert.equal(studyArt({ title: 'Superposition of electric fields' }), 'physics');
  assert.equal(studyArt({ title: 'Electric Charges and Fields', subject: 'Physics' }), 'physics');
  assert.equal(studyArt({ subject: 'History', title: 'Electric fields' }), 'history');
  assert.equal(studyArt({ subject: 'गणित' }), 'mathematics');
  assert.equal(studyArt({ subject: 'জীববিজ্ঞান' }), 'biology');
  assert.equal(studyArt({ subject: 'বাংলা' }), 'language');
  assert.equal(studyArt({ title: 'My current draft', activity: 'prepare' }), 'prepare');
  assert.equal(studyArt({ title: '../../my-private-work', activity: '__proto__' }), 'library');
});
test('student choices show real chapter counts and class links name their destination', () => {
  for (const path of ['student/StudentHome', 'dashboard/PersonalCurriculum']) {
    const text = readFileSync(new URL('../src/components/' + path + '.jsx', import.meta.url), 'utf8');
    assert.match(text, /item\.chapterCount/);
    assert.doesNotMatch(text, /From your interests/);
  }
  for (const path of ['components/dashboard/ConnectedTeacherHome', 'pages/dashboard/AccountClassroom']) {
    const text = readFileSync(new URL('../src/' + path + '.jsx', import.meta.url), 'utf8');
    assert.match(text, /'Students'/);
    assert.match(text, /'Submissions'/);
    assert.doesNotMatch(text, /'Roster'|'Review queue'/);
  }
  for (const locale of ['hi', 'bn']) {
    for (const label of ['Student', 'Students', 'Edit lesson', 'Edit assignment', 'Find a student', 'Search students', 'Apply filters', 'Submissions', 'Back to submissions', 'Filter submissions']) {
      assert.notEqual(classroomCopy(locale)(label), label);
    }
    for (const label of ['Teaching tools', 'Lesson drafts', 'Teaching goals', 'Ask Guide']) {
      assert.notEqual(roleMentorCopy(locale)(label), label);
    }
  }
});
