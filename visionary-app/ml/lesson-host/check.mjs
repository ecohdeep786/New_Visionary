// In-process smoke check against the real pinned native inference engine.
import assert from 'node:assert/strict';
import { tutor } from './serve.mjs';
const root = process.argv[2] || '/srv';
const tutors = ['student', 'teacher'].map(role => tutor(role, root));
try {
  await Promise.all(tutors.map(t => t.ready));
  const [student, teacher] = await Promise.all(tutors.map(t => t.prepare('current')));
  assert.equal(student.role, 'student');
  assert.equal(teacher.role, 'teacher');
  assert.notEqual(student.digest, teacher.digest);
  assert.equal(student.vectors.length, teacher.vectors.length + 1);
  for (const t of tutors) {
    const [a, b] = await Promise.all([t.prepare('plates'), t.prepare('plates')]);
    assert.ok(a && a.digest === b.digest);
    assert.notDeepEqual(a.vectors[0], student.vectors[0]);
    assert.equal(await t.prepare('unknown-lesson'), null);
  }
  console.log('Role-specific native inference and example checks passed.');
} finally { for (const t of tutors) t.close(); }
