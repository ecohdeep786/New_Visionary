import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { navigationFor, secondaryNavigation, canAccessDashboardPath } from '../src/lib/dashboardNavigation.js';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { collectReviews, reviewGroups, studentGrades, gradeSummary, filterAssignments } from '../src/lib/teacherReview.js';
import { collect } from '../src/lib/teacherCalendar.js';
import { firstQuestion } from '../src/lib/firstQuestion.js';

const signal = new AbortController().signal;
const room = { classId: 'a' };
const submission = { submissionId: 's', enrollmentId: 'person', learnerName: 'Sam', assignmentId: 'x',
  title: 'Field strength', revision: 1, state: 'submitted', maxPoints: 10, points: null };
const graded = { ...submission, submissionId: 'g', enrollmentId: 'other', state: 'graded', points: 8 };

test('all five roles have one entry for each shared tool in every interface language', () => {
  for (const locale of ['en', 'hi', 'bn']) {
    for (const role of ['student','teacher','parent','professional','organization']) {
      const items = [...navigationFor(role, locale), ...secondaryNavigation(role, locale)];
      for (const section of ['ask', 'build']) {
        const links = items.filter(item => item.to === '/dashboard/' + section);
        assert.equal(links.length, 1, role + ' ' + section);
        assert.ok(links[0].label);
        assert.ok(canAccessDashboardPath(role, links[0].to));
      }
    }
  }
  assert.equal(canAccessDashboardPath('parent', '/dashboard/classes'), false);
});

test('help routes and the SSR loader do not request or display the case inbox', () => {
  for (const path of ['entry-server.jsx', 'pages/dashboard/Support.jsx']) {
    const content = readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(content, /support_cases|SupportCases|casesSelection|loadSupportPage|supportKey|support\/cases/);
  }
});

test('assignment search combines topic and Unicode text without changing the source order', () => {
  const list = [{ title: 'Café', topic: 'Writing' }, { title: 'Current', topic: 'Electricity' }, { title: 'Charge', topic: 'Electricity' }];
  assert.deepEqual(filterAssignments(list,'cafe\u0301 ', '', 'en'), list.slice(0,1));
  assert.deepEqual(filterAssignments(list,'current', 'Writing', 'en'), []);
  assert.deepEqual(filterAssignments(list,'elec', 'Electricity', 'en'), list.slice(1));
});

test('review pages deduplicate submissions and retain assignment boundaries', async () => {
  const second = { ...graded, assignmentId: 'y', state: 'submitted' };
  const client = { reviewQueue: async (id, filters) => {
    assert.equal(id, 'a');
    return filters.after === 'b' ? { items: [submission, second], nextAfter: null } :
      { items: [submission], nextAfter: 'b' };
  } };
  const groups = await reviewGroups(client, room, false, signal);
  assert.deepEqual(groups.map(group => group.items), [[submission],[second]]);
});

test('reviewed work includes released grades and returns, never pending submissions or default inbox filters', async () => {
  const returned = { ...submission, submissionId: 'z', state: 'returned' };
  const client = { gradebook: async (id, after, token, filters) => {
    assert.deepEqual(filters, { status:'all', assignmentId:null });
    assert.equal(token, signal);
    return { items:[submission, graded, returned], nextAfter: null };
  } };
  const groups = await reviewGroups(client, room, true, signal);
  assert.deepEqual(groups[0].items, [graded, returned]);
});

test('empty classes take no space, read failures remain visible, and aborts propagate', async () => {
  const rooms = [room, {classId:'b'}, {classId:'c'}];
  const client = { reviewQueue: async id => {
    if (id === 'c') throw Error();
    return { items:id === 'a' ? [] : [submission], nextAfter:null };
  } };
  const groups = await collectReviews(client, rooms, false, signal);
  assert.deepEqual(groups.map(result => result.room.classId), ['b','c']);
  assert.equal(groups[1].failed, true);
  await assert.rejects(collectReviews(client, rooms, false, AbortSignal.abort()), {name:'AbortError'});
});

test('gradebook never merges students by their names or matches data after a revision change', () => {
  const rows = [submission, graded];
  const table = studentGrades(rows, rows, 'en');
  assert.equal(table.students.length, 2);
  assert.equal(table.assignments.length, 1);
  assert.equal(studentGrades(rows,[submission], 'en'), null);
  assert.equal(studentGrades(rows,[{ ...submission, revision: 2 },graded], 'en'), null);
  assert.equal(studentGrades(rows,[{ ...submission, enrollmentId: 'other' },graded], 'en'), null);
});

test('average counts actual graded percentages and respects a real zero', () => {
  assert.deepEqual(gradeSummary([submission]), { count: 0, average: null });
  assert.deepEqual(gradeSummary([submission, graded, { ...graded, points: 0, maxPoints: 40 }]), { count: 2, average: .4 });
});

test('the landing composer never sends a saved draft or an empty new conversation', async () => {
  const detail = { draft: { text: 'Question', revision: 1 } };
  assert.equal(await firstQuestion({}, {text:'Question',send:false}, detail, signal), detail);
  assert.equal(await firstQuestion({}, {text:'',send:true}, detail, signal), detail);
});

for (const [reason, change] of [
  ['missing', { draft: null }],
  ['changed', { draft: { text: 'Another edit', revision: 1 } }],
  ['a different revision', { draft: { text: 'Question', revision: 2 } }],
  ['archived', { conversation: { archivedAt: '2026-11-01T12:00:00Z' } }],
]) {
  test('a private first save stays unconfirmed when the draft is ' + reason, async () => {
    const detail = { conversation: {}, draft: { text: 'Question', revision: 1 }, ...change };
    const attempt = { conversationId: 'c', text: 'Question', send: false, revision: 1 };
    await assert.rejects(firstQuestion({ submit: assert.fail }, attempt, detail, signal), { status: 409 });
  });
}

test('explicit Send uses the confirmed saved draft and retries only the original command', async () => {
  const detail = { conversation: {}, draft: { text: 'Question', revision: 1 } };
  const attempt = { conversationId: 'c', text: 'Question', send: true };
  const commands = [];
  const client = {
    async submit(id, cmd) {
      assert.equal(id, 'c');
      commands.push(cmd);
      if (commands.length === 1) throw Error('Timeout');
      return {runId:cmd.commandId};
    },
    async detail() { return {run:{id:commands[0].commandId, draftRevision:1}}; },
  };
  await assert.rejects(firstQuestion(client, attempt, detail, signal), /Timeout/);
  const result = await firstQuestion(client, attempt, detail, signal);
  assert.equal(result.run.id, commands[0].commandId);
  assert.deepEqual(commands[1], commands[0]);
  assert.equal(commands[0].expectedRevision,1);
  assert.equal(await firstQuestion(client, attempt, result, signal),result);
  assert.equal(commands.length,2);
});

for (const [revision, fields] of [['different', { draftRevision: 2 }], ['null', { draftRevision: null }], ['missing', {}]]) {
  test('a first text send cannot confirm a matching run with a ' + revision + ' draft revision', async () => {
    const detail = { conversation: {}, draft: { text: 'Question', revision: 1 } };
    const attempt = { conversationId: 'c', text: 'Question', revision: 1, send: true };
    let sends = 0;
    const client = {
      async submit(id, command) {
        assert.equal(id, 'c');
        assert.equal(command.expectedRevision, 1);
        sends++;
        return { runId: command.commandId };
      },
      async detail() { return { run: { id: attempt.sendId, ...fields } }; },
    };
    await assert.rejects(firstQuestion(client, attempt, detail, signal), /could not be confirmed/);
    const confirmed = { run: { id: attempt.sendId, draftRevision: 1 } };
    assert.equal(await firstQuestion(client, attempt, confirmed, signal), confirmed);
    assert.equal(sends, 1);
  });
}

test('a changed question, lost context or archived conversation cannot be sent', async () => {
  const detail = { conversation: {}, draft: {text:'Question', revision:1} };
  for (const changed of [{ draft: { text:'Different', revision:2 } }, {context:{state:'unavailable'}}, {conversation:{archivedAt:1}}]) {
    await assert.rejects(firstQuestion({}, {text:'Question',send:true}, { ...detail, ...changed }, signal),{status:409});
  }
});

test('classroom navigation, summaries and review copy are translated', () => {
  for (const locale of ['hi','bn']) {
    const t = classroomCopy(locale);
    for (const label of ['By student','By submission','Class calendar','Upcoming deadlines','Checking submissions…',
      'No upcoming deadlines.', 'No reviewed submissions yet.', 'Average score', 'All topics','Search assignments',
      'All classes', 'Graded submissions', 'Open calendar']) assert.notEqual(t(label), label);
  }
});

test('assignment search continues after the visible page and rejects a repeated cursor', async () => {
  const reads = [];
  const rows = await collect(signal, async cursor => {
    reads.push(cursor);
    return { assignments: [{ title: cursor }], nextAfter: cursor === 'page2' ? 'page3' : null };
  }, 'assignments', 'page2');
  assert.deepEqual(reads, ['page2','page3']);
  assert.equal(filterAssignments(rows, 'page3', '', 'en').length, 1);
  await assert.rejects(collect(signal, async cursor => ({ assignments: [], nextAfter: cursor }), 'assignments', 'page2'));
});

test('Teacher navigation distinguishes question drafts from lesson drafts in every workspace language', () => {
  for (const locale of ['en', 'hi', 'bn']) {
    const t = classroomCopy(locale);
    const links = [...navigationFor('teacher', locale), ...secondaryNavigation('teacher', locale)];
    for (const path of ['prepare', 'insights', 'growth', 'library', 'ask']) {
      assert.equal(links.filter(link => link.to === '/dashboard/' + path).length, 1);
    }
    const ask = links.find(item => item.key === 'ask');
    assert.notEqual(ask.label, t('Lesson drafts'));
    if (locale === 'en') assert.equal(ask.label, 'Question drafts');
    else for (const key of ['Lesson drafts', 'Only you can see these drafts.', 'All drafts', 'Edited {date}']) {
      assert.notEqual(t(key), key);
    }
    assert.ok(t('Edited {date}', { date: '2026' }).includes('2026'));
  }
});
