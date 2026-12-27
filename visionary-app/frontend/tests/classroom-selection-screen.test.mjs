import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { classroomCopy } from '../src/lib/classroomCopy.js';
import { screenServer, screenRoot, findElement } from './helpers/reactScreen.mjs';

const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher', locale: 'en' };
const classId = crypto.randomUUID();
const ids = Array.from({ length: 21 }, () => crypto.randomUUID()).sort();
const [a, b] = ids;
const item = enrollmentId => ({ enrollmentId, name: 'Mira', device: enrollmentId === a ? 'phone' : 'laptop',
  requestedAt: enrollmentId === a ? '2026-11-03T08:00:00Z' : '2026-11-04T09:15:00Z' });
const page = (ids, nextAfter = null) => ({ version: 1, uid: 'teacher', workspaceId: 'school', role: 'teacher',
  approvalMode: 'reviewed_ids', classId, items: ids.map(item), nextAfter });

for (const surface of ['roster', 'invite']) {
  test(surface + ' shows a quiet, explicit selection and retains the other student after approval', async t => {
    const server = await screenServer({});
    t.after(() => server.close());
    const { default: ClassJoinApproval } = await server.ssrLoadModule('/src/components/dashboard/ClassJoinApproval.jsx');
    const { useClassroomCommand } = await server.ssrLoadModule('/src/hooks/useClassroomCommand.js');
    const root = screenRoot(t);
    let tree, confirmed = 0;
    const writes = [];
    const client = {
      approveJoinRequests: async (id, command) => { writes.push(command); return { id, state: 'joined', approved: 1 }; },
      joinRequests: async () => page([b]), roster: async () => page([a]),
    };
    function Harness({ requests }) {
      const action = useClassroomCommand();
      tree = ClassJoinApproval({ scope, classId, classNameLabel: 'Optics', surface, client, requests, action,
        queries: { resetQueries() {}, invalidateQueries() {} }, t: classroomCopy('en'), onApproved: () => confirmed++ });
      return null;
    }
    const show = (...pages) => act(async () => root.render(createElement(Harness, { requests: {
      isSuccess: true, hasNextPage: Boolean(pages.at(-1).nextAfter),
      data: { pages, pageParams: pages.map((_, i) => pages[i - 1]?.nextAfter ?? null) },
    } })));
    const html = () => renderToStaticMarkup(tree);
    const find = predicate => findElement(tree, child => child?.props && predicate(child.props));
    const master = () => find(p => p.type === 'checkbox' && p['aria-label'] === 'Select shown');
    const first = () => find(p => p.type === 'checkbox' && p['aria-label']?.includes('Mira'));
    const press = async label => {
      const element = find(p => p.children === label && p.onClick);
      assert.ok(element && !element.props.disabled, label);
      await act(async () => { await element.props.onClick(); });
    };
    await show(page([a, b]));
    assert.equal((html().match(/type="checkbox"/g) ?? []).length, 3);
    assert.doesNotMatch(html(), /checked=""|Approve 1 request/);
    assert.match(html(), /0 selected/);
    assert.ok(find(p => p.children === 'Review requests').props.disabled);
    assert.ok(!html().includes(a));
    await act(async () => first().props.onChange());
    const box = {};
    master().ref(box);
    assert.equal(box.indeterminate, true);
    await press('Review 1 request');
    assert.match(html(), /Optics/);
    assert.match(html(), /Phone/);
    assert.doesNotMatch(html(), /Laptop|type="checkbox"/);
    assert.match(html(), /Approve 1 request/);
    await press('Back');
    await press('Review 1 request');
    await act(async () => tree.props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} }));
    master().ref(box);
    assert.equal(box.indeterminate, false);
    assert.equal(writes.length, 0);
    await show(page(ids.slice(0, 20), ids[19]));
    await act(async () => master().props.onChange());
    await show(page(ids.slice(0, 20), ids[19]), page([ids[20]]));
    assert.match(html(), /20 selected/);
    await press('Review 20 requests');
    await press('Cancel');
    await show(page([a, b]));
    await act(async () => first().props.onChange());
    await press('Review 1 request');
    await press('Approve 1 request');
    await show(page([b]));
    assert.equal(confirmed, 1);
    assert.deepEqual(writes.map(write => write.enrollmentIds), [[a]]);
    assert.match(html(), /Laptop/);
    assert.doesNotMatch(html(), /Phone/);
    await show({ ...page([b]), approvalMode: undefined });
    assert.match(html(), /Approvals are temporarily unavailable/);
    assert.doesNotMatch(html(), /type="checkbox"|Approve 1 request|Review requests/);
  });
}

test('both parents supply the class context and a partial approval never closes Invite', () => {
  const source = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
  const invite = source('components/dashboard/WorkspaceInvite.jsx');
  const roster = source('pages/dashboard/AccountClassroom.jsx');
  assert.ok(invite.includes('surface="invite"') && invite.includes('classNameLabel={selected.name}'));
  assert.ok(roster.includes('surface="roster"') && roster.includes('classNameLabel={classroom.name}'));
  assert.ok(!invite.includes('if (!requests.hasNextPage) close()'));
  assert.ok(roster.includes('onApproved={() => setAdditional(null)}'));
});

test('selection, confirmation and recovery are translated with local counts', () => {
  for (const locale of ['hi', 'bn']) {
    const t = classroomCopy(locale);
    for (const key of ['Select shown', '{number} selected', 'Review 1 request', 'Review {number} requests',
      'Check status', 'Still waiting for approval.', 'Class membership confirmed.', 'Join requests are unavailable.',
      'Check whether these students joined before trying again.',
      'You can view requests here. Approvals are temporarily unavailable.']) {
      assert.notEqual(t(key), key);
      assert.doesNotMatch(t(key, { number: 2 }), /\{number\}/);
    }
  }
});
