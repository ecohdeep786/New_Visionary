import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, Draft, Delivery;
const originalZone = process.env.TZ;
before(async () => {
  process.env.TZ = 'America/New_York';
  server = await screenServer({
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({ ctx: {} });',
    'components/dashboard/ClassroomCurriculumLibrary.jsx': 'export const AssignedCurriculum = () => null, CurriculumPicker = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  ({ AssignmentDraftPanel: Draft } = await server.ssrLoadModule('/src/components/dashboard/ClassroomWorkPanels.jsx'));
  ({ DeliveryControls: Delivery } = await server.ssrLoadModule('/src/components/dashboard/AssignmentPlan.jsx'));
});
after(async () => {
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
  await server?.close();
});

const original = '2032-04-25T15:00:00.000Z';
async function mount(t, releaseAt = original) {
  const root = screenRoot(t);
  const scope = { personId: 'teacher', workspaceId: 'school', role: 'teacher' };
  const assignment = {
    assignmentId: crypto.randomUUID(), classroom: { classId: crypto.randomUUID(), archived: false },
    role: 'teacher', published: null, draft: {
      title: 'Forces', instructions: 'Draw both forces.', maxPoints: 10, dueDate: null, checks: [], rubric: [], practice: [],
      revision: 5, plan: { recipients: [], releaseAt, topic: '', dueTime: null },
    },
  };
  let tree, delivery, saved = assignment;
  const writes = [];
  const client = {
    async saveAssignment(id, job) {
      assert.equal(id, assignment.assignmentId);
      assert.equal(job.expectedRevision, saved.draft.revision);
      writes.push(job.plan.releaseAt);
      saved = { ...assignment, draft: { ...job, revision: job.expectedRevision + 1 } };
      return { revision: saved.draft.revision };
    },
    async assignment() { return saved; },
  };
  function Harness() {
    tree = Draft({ scope, assignment, client, locale: 'en', t: key => key, reload() {} });
    delivery = Delivery(findElement(tree, el => el.type === Delivery).props);
    return null;
  }
  const router = createMemoryRouter([{ path: '/', element: createElement(Harness) }]);
  t.after(() => router.dispose());
  await act(async () => root.render(createElement(RouterProvider, { router })));
  const field = () => findElement(delivery, el => el.props?.type === 'datetime-local')?.props;
  const button = label => findElement(delivery, el => el.props?.onClick && [].concat(el.props.children).includes(label))?.props;
  const editor = () => findElement(tree, el => el.props?.draft?.save)?.props.draft;
  return {
    writes, field, editor,
    action: () => findElement(tree, el => ['Schedule assignment', 'Publish version'].includes(el.props?.label)).props,
    warning: () => findElement(delivery, el => el.props?.role === 'alert')?.props,
    change: value => act(async () => field().onChange({ target: { value } })),
    click: label => act(async () => button(label).onClick()),
    save: () => act(async () => editor().save()),
  };
}

for (const value of ['', '2032-03-14T02:30', '2000-01-01T12:30']) {
  test('a saved release survives an incomplete or invalid edit ' + (value || '(empty)'), async t => {
    const view = await mount(t);
    assert.equal(view.action().label, 'Schedule assignment');
    assert.equal(view.action().disabled, false);
    await view.change(value);
    await view.save();
    assert.deepEqual(view.writes, []);
    assert.equal(view.editor().value.plan.releaseAt, original);
    assert.equal(view.field().value, value);
    assert.equal(view.field()['aria-invalid'], true);
    assert.ok(view.warning()?.id);
    assert.equal(view.field()['aria-describedby'], view.warning().id);
    assert.equal(view.action().disabled, true);
    await view.change('2032-04-30T15:45');
    assert.equal(view.action().disabled, true);
    await view.save();
    assert.deepEqual(view.writes, ['2032-04-30T19:45:00.000Z']);
    assert.equal(view.action().label, 'Schedule assignment');
    assert.equal(view.action().disabled, false);
    assert.equal(view.warning(), undefined);
  });
}

test('a title edit can save without removing a pending release or enabling publish', async t => {
  const view = await mount(t);
  await view.change('');
  await act(async () => view.editor().setValue(current => ({ ...current, title: 'Balanced forces' })));
  await view.save();
  assert.deepEqual(view.writes, [original]);
  assert.equal(view.action().disabled, true);
  assert.equal(view.field().value, '');
  await act(async () => view.editor().resolve(false));
  assert.equal(view.field().value, '2032-04-25T11:00');
  assert.equal(view.action().disabled, false);
  assert.equal(view.action().label, 'Schedule assignment');
});

test('only Clear schedule removes the saved release and enables immediate publication after saving', async t => {
  const view = await mount(t);
  await view.change('');
  await view.click('Clear schedule');
  assert.equal(view.field(), undefined);
  assert.equal(view.action().disabled, true);
  await view.save();
  assert.deepEqual(view.writes, [null]);
  assert.equal(view.action().label, 'Publish version');
  assert.equal(view.action().disabled, false);
});

test('opening the schedule on an unscheduled draft requires a choice without writing', async t => {
  const view = await mount(t, null);
  await view.click('Schedule');
  assert.equal(view.field().value, '');
  assert.equal(view.action().disabled, true);
  assert.equal(view.warning(), undefined);
  await view.click('Clear schedule');
  assert.equal(view.action().disabled, false);
  assert.deepEqual(view.writes, []);
});
