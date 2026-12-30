import assert from 'node:assert/strict';
import test from 'node:test';
import { readExample, rememberExample, matchesExample, forgetExample } from '../src/lib/lessonVisits.js';
import { examplePath } from '../src/lib/curriculumLinks.js';
import { guideSelection } from '../src/services/guideClient.js';

test('KAN-71 only restores an authorized, current chapter in the original conversation', t => {
  const scope = ['reader', 'home', 'student', 'confirmed-thread'];
  const source = { kind: 'curriculum', node: 'book:chapter:two' };
  const key = rememberExample(...scope, source, { setting: '2', frame: '4', teach: 'bn',
    transcript: '1', check: '1', text: 'sensitive', assessment: 'incorrect' });
  const visit = readExample(key, ...scope);
  assert.equal(examplePath('learn', visit.node, visit.position),
    '/dashboard/learn?node=book%3Achapter%3Atwo&explore=1&setting=2&frame=4&transcript=1&teach=bn');
  const context = { kind: 'curriculum', state: 'ready', id: source.node };
  assert.ok(matchesExample(visit, context));
  for (const other of [undefined, null, { ...context, state: 'unavailable' }, { ...context, kind: 'lesson' },
    { ...context, id: 'different' }, { ...context, historical: true }]) assert.equal(matchesExample(visit, other), false);
  for (const index of scope.keys()) assert.equal(readExample(key, ...scope.with(index, 'other')), null);
  assert.equal(readExample('forged', ...scope), null);
  const later = Date.now() + 1800000;
  t.mock.method(Date, 'now', () => later);
  assert.equal(readExample(key, ...scope), null);
});

test('KAN-71 rehearsal cannot load a saved conversation or resume with an answer, goal record or class', () => {
  const scope = ['teacher-id', 'personal', 'teacher', null];
  const source = { model: 'current', goal: 'mistake', kind: 'rehearsal', classId: 'private' };
  const state = { teach: 'hi', setting: '1', frame: '2', answer: '1', goalId: 'private', check: '1' };
  assert.equal(guideSelection(new URLSearchParams('rehearsal=1')).resume, false);
  assert.equal(rememberExample(...scope.with(2, 'student'), source, state), null);
  const key = rememberExample(...scope, source, state);
  const visit = readExample(key, ...scope);
  assert.deepEqual(visit, { kind: 'rehearsal', model: 'current', goal: 'mistake',
    position: { explore: '1', teach: 'hi', setting: '1', frame: '2' } });
  assert.equal(matchesExample(visit, undefined), false);
  assert.equal(matchesExample(visit, { kind: 'career', state: 'ready' }), false);
  assert.equal(matchesExample(visit, null), true);
  forgetExample(key);
  assert.equal(readExample(key, ...scope), null);
});
