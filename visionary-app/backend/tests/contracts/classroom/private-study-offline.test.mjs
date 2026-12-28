// Run against the compiled service without a socket. These fixtures exercise
// service decisions and query boundaries. They cannot prove database grants.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ClassworkStudyService } from '../../../upstream/backend/dist/src/classroom/classwork-study.service.js';

const learner = { uid: 'student', workspaceId: 'home', role: 'learner' };
const teacher = { uid: 'teacher', workspaceId: 'school', role: 'teacher' };
const submission = Object.freeze({ id: 'submission', classroom_id: 'class', assignment_id: 'assignment', assignment_version: 3,
  learner_uid: learner.uid, learner_workspace_id: learner.workspaceId, current_revision: 2, state: 'graded' });
const command = { commandId: '1ad31181-bc88-439a-b838-aa7b8c51be03', expectedRevision: 6, position: 0, round: 1, assignmentVersion: 3 };

function fixture({ enrolled = true, checked = false, lifecycle = 'open', visible = true } = {}) {
  const reads = [], writes = [];
  const room = { id: 'class', teacher_uid: teacher.uid, workspace_id: teacher.workspaceId };
  const draft = { mode: 'practice', choice: 1, position: 0, question: 'Private note', round: 1,
    revision: checked ? 7 : 6, editorPosition: null, updatedAt: new Date() };
  const practice = [{ id: 'field', prompt: 'At the midpoint?', options: ['Cancel', 'Reinforce'],
    answerIndex: 1, explanation: 'The fields point in the same direction.' }];
  const tx = {
    async $queryRaw(strings) {
      const sql = strings.join('?').replace(/\s+/g, ' ').trim();
      reads.push(sql);
      if (sql.includes('AS "activeVersion"')) return visible ? [{ classId: room.id, assignmentId: submission.assignment_id,
        assignmentVersion: 3, activeVersion: 3, title: 'Fields', curriculumReference: null }] : [];
      if (sql.includes('FROM assignments a')) return visible ? [{ id: submission.assignment_id, classroom_id: room.id,
        current_version: 3, released: true, lifecycle_state: lifecycle, lifecycle_revision: 1 }] : [];
      if (sql.includes('FROM submissions')) return [submission];
      if (sql.includes('FROM classrooms')) return [room];
      if (sql.includes('FROM persons')) return [learner, teacher];
      if (sql.includes('FROM workspaces')) return [learner, teacher].map(({ uid, workspaceId }) => ({ id: workspaceId, uid }));
      if (sql.includes('FROM workspace_memberships')) return [];
      if (sql.includes('AS allowed')) return [{ allowed: true }];
      if (sql.includes('FROM classroom_enrollments')) return enrolled ? [{ id: 'active' }] : [];
      if (sql.includes('FROM assignment_versions')) return [{ title: 'Fields', instructions: 'Compare directions.', practice, curriculum: null }];
      if (sql.includes('FROM classwork_studies')) return sql.includes(' AS version') ? [{ version: 3 }] : [draft];
      if (sql.includes('FROM classwork_study_attempts'))
        return checked ? [{ position: 0, choice: 1, round: 1, correct: true, attemptedAt: new Date() }] : [];
      if (sql.includes('FROM classroom_commands')) return [];
      throw Error('Unexpected read in private study');
    },
    async $executeRaw(strings, ...values) {
      writes.push({ table: /(?:INSERT INTO|UPDATE) (\w+)/.exec(strings.join('?'))?.[1], values });
      return 1;
    },
  };
  const service = new ClassworkStudyService({ transaction: fn => fn(tx) }, { get: () => 'false' });
  return { service, reads, writes, tx };
}

test('teacher, peer, another workspace and removed learner cannot read or answer private study after grading', async () => {
  for (const actor of [teacher, { ...learner, uid: 'peer' }, { ...learner, workspaceId: 'other' }, learner]) {
    const { service, reads, writes } = fixture({ enrolled: actor !== learner });
    for (const request of [() => service.read(actor, submission.id, null), () => service.answer(actor, submission.id, command)])
      await assert.rejects(async () => request(), error => error.getStatus?.() === 404);
    assert.equal(reads.some(sql => sql.includes('classwork_stud')), false);
    assert.deepEqual(writes, []);
  }
});

test('a private check writes only practice and its receipt, and the explanation is withheld until a recorded answer', async () => {
  const { service, writes } = fixture();
  const before = await service.read(learner, submission.id, null);
  assert.equal(before.result, null);
  assert.doesNotMatch(JSON.stringify(before.questions), /answerIndex|explanation|same direction/);
  const receipt = await service.answer(learner, submission.id, command);
  assert.equal(receipt.revision, 7);
  assert.deepEqual(writes.map(write => write.table), ['classwork_study_attempts', 'classwork_studies', 'classroom_commands']);
  assert.doesNotMatch(JSON.stringify(receipt), /Private note|answerIndex|correct|choice/);
  const resumed = await fixture({ checked: true }).service.read(learner, submission.id, null);
  assert.equal(resumed.draft.question, 'Private note');
  assert.equal(resumed.draft.revision, 7);
  assert.equal(resumed.result.explanation, 'The fields point in the same direction.');
  assert.equal(resumed.result.correct, true);
  assert.equal(submission.current_revision, 2);
});

test('a closed response still permits private practice, but losing access stops it before any write', async () => {
  const closed = fixture({ lifecycle: 'closed' });
  assert.equal((await closed.service.answer(learner, submission.id, command)).revision, 7);
  assert.deepEqual(closed.writes.map(write => write.table), ['classwork_study_attempts', 'classwork_studies', 'classroom_commands']);
  const hidden = fixture({ lifecycle: 'archived', visible: false });
  await assert.rejects(hidden.service.answer(learner, submission.id, command), error => error.getStatus?.() === 404);
  assert.deepEqual(hidden.writes, []);
});

test('a learner can reopen and save a private Guide draft for a visible closed assignment', async t => {
  const { GuideService } = await import('../../../upstream/backend/dist/src/guide/guide.service.js');
  const { tx, writes } = fixture({ lifecycle: 'closed' });
  const conversation = { id: 'conversation', contextKind: 'classwork', contextId: submission.id, sourceRevision: '3' };
  tx.guideConversation = { findFirst: async () => conversation, update: async () => ({ id: conversation.id }) };
  tx.guideDraft = { findUnique: async () => null, upsert: async ({ create }) => writes.push({ table: 'guide_drafts', create }) };
  tx.commandResult = { findUnique: async () => null, create: async () => writes.push({ table: 'command_results' }) };
  const guide = new GuideService(null, null, null, null, { get: key => key === 'DATA_CLASSROOM_ENABLED' ? 'true' : 'false' });
  t.mock.method(guide, 'scoped', (_actor, run) => run(tx));
  const opened = await guide.openClasswork(learner, submission.id, command);
  assert.equal(opened.id, conversation.id);
  const saved = await guide.save({ uid: learner.uid, workspaceId: learner.workspaceId }, opened.id, {
    commandId: '57432d52-27ab-4fc0-80e3-a3670091b144', expectedRevision: 0, text: 'Private question',
    selectionStart: 0, selectionEnd: 0, scrollTop: 0,
  });
  assert.equal(saved.revision, 1);
  assert.deepEqual(writes.map(write => write.table), ['classroom_commands', 'guide_drafts', 'command_results']);
  assert.doesNotMatch(JSON.stringify(saved), /Private question/);
});
