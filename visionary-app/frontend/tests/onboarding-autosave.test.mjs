import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { findElement as find, screenRoot, screenServer } from './helpers/reactScreen.mjs';

// Run the real setup page, field handlers and autosave hook. Only the account
// boundary and layout shell are replaced. No credentials or browser required.
let server, Onboarding, auth, firebaseAuth, screen;
before(async () => {
  server = await screenServer({
    'lib/AuthContext.jsx': 'export const auth = {}, useAuth = () => auth;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'components/onboarding/OnboardingLayout.jsx': 'export const screen = {}; export default props => {screen.current = props; return null;}',
  });
  ({ default: Onboarding } = await server.ssrLoadModule('/src/pages/Onboarding.jsx'));
  ({ auth } = await server.ssrLoadModule('/src/lib/AuthContext.jsx'));
  ({ firebaseAuth } = await server.ssrLoadModule('/src/api/firebase/authAdapter.js'));
  ({ screen } = await server.ssrLoadModule('/src/components/onboarding/OnboardingLayout.jsx'));
});
after(() => server.close());

const school = { identity: 'student', age_band: 'adult', full_name: 'Learner', education_stage: 'school' };
const failed = status => Object.assign(new Error('Save failed'), { status });
async function setup(t, data, responses = []) {
  const commands = [];
  const step = data.identity === 'teacher' ? 'preferences' : 'context';
  auth.account = { id: 'demo', onboarding_draft: { revision: 1, value: { step, data } } };
  auth.checkUserAuth = async () => structuredClone(auth.account);
  firebaseAuth.saveOnboardingDraft = async command => {
    commands.push(structuredClone(command));
    const response = responses.shift();
    if (response) throw response;
    const revision = command.expectedRevision + 1;
    auth.account.onboarding_draft = { revision, value: structuredClone(command.value) };
    return { revision };
  };
  const root = screenRoot(t);
  const router = createMemoryRouter([{ path: '/', Component: Onboarding }]);
  t.after(() => router.dispose());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reopen = () => act(async () => root.render(createElement(RouterProvider, { router, key: commands.length })));
  await reopen();
  return {
    commands, reopen,
    change: (label, value) => act(async () => {
      const fields = find(screen.current.children, child => child.props?.updateData);
      const form = fields.type(fields.props);
      find(form, child => child.props?.label === label).props.onChange(value);
    }),
    rendered: () => renderToStaticMarkup(screen.current.children),
    save: () => act(async () => t.mock.timers.tick(650)),
    next: () => act(async () => screen.current.onContinue()),
    retry: () => act(async () => {
      const status = find(screen.current.children, child => child.props?.draft);
      await status.props.draft.save();
    }),
  };
}

for (const [board, grade] of [['NIOS', 'Class 10'], ['Assam State Open School', 'Class 12'], ['BOSSE', 'Class 10']]) {
  test(board + ' saves an incomplete board choice, then reopens the reviewed class', async t => {
    const page = await setup(t, school);
    await page.change('School board', board);
    await page.save();
    assert.equal(page.commands[0].value.data.board, board);
    assert.equal(Object.hasOwn(page.commands[0].value.data, 'grade_level'), false);
    assert.equal(screen.current.canContinue, false);
    await page.reopen();
    assert.ok(page.rendered().includes('value="' + board + '" selected'));
    await page.change('Class', grade);
    assert.equal(screen.current.canContinue, true);
    await page.next();
    await page.save();
    await page.reopen();
    assert.equal(screen.current.canContinue, true);
    assert.ok(page.rendered().includes(board) && page.rendered().includes(grade));
    assert.equal(auth.account.onboarding_draft.value.step, 'review');
  });
}

test('switching boards drops an unsupported class and state but keeps a compatible class', async t => {
  const page = await setup(t, { ...school, board: 'State', state: 'Assam', grade_level: 'Class 10' });
  await page.change('School board', 'NIOS');
  await page.save();
  assert.equal(page.commands[0].value.data.grade_level, 'Class 10');
  assert.ok(!page.commands[0].value.data.state);
  await page.change('School board', 'Assam State Open School');
  await page.save();
  assert.equal(Object.hasOwn(page.commands[1].value.data, 'grade_level'), false);
  assert.equal(screen.current.canContinue, false);
});

test('a restored class outside the list cannot be reviewed or carried across boards', async t => {
  const page = await setup(t, { ...school, board: 'CBSE', grade_level: 'Class 13' });
  assert.equal(screen.current.canContinue, false);
  await page.change('School board', 'CISCE');
  await page.save();
  assert.equal(Object.hasOwn(page.commands[0].value.data, 'grade_level'), false);
  await page.change('Class', 'Class 9');
  await page.save();
  assert.equal(screen.current.canContinue, true);
  await page.change('Class', '');
  await page.save();
  assert.equal(Object.hasOwn(page.commands[2].value.data, 'grade_level'), false);
  assert.equal(screen.current.canContinue, false);
});

test('a corrected setup after a rejected write saves with a fresh command at the same revision', async t => {
  const page = await setup(t, { ...school, board: 'NIOS' }, [failed(400)]);
  await page.change('Class', 'Class 10');
  await page.save();
  await page.save();
  assert.equal(page.commands.length, 1, 'do not repeatedly retry unchanged rejected input');
  await page.change('Class', 'Class 12');
  await page.save();
  assert.equal(page.commands.length, 2);
  assert.notEqual(page.commands[1].commandId, page.commands[0].commandId);
  assert.equal(page.commands[1].expectedRevision, 1);
  assert.equal(auth.account.onboarding_draft.value.data.grade_level, 'Class 12');
});

test('an uncertain write retries exactly once with the original command before saving new edits', async t => {
  const page = await setup(t, { ...school, board: 'NIOS' }, [failed(503)]);
  await page.change('Class', 'Class 10');
  await page.save();
  await page.change('Class', 'Class 12');
  await page.retry();
  assert.deepEqual(page.commands[1], page.commands[0]);
  await page.save();
  assert.equal(page.commands[2].expectedRevision, 2);
  assert.equal(auth.account.onboarding_draft.value.data.grade_level, 'Class 12');
});

test('a failed confirmation read does not discard a potentially committed write', async t => {
  const page = await setup(t, { ...school, board: 'NIOS' });
  const read = auth.checkUserAuth;
  let offline = true;
  auth.checkUserAuth = async () => {
    if (offline) throw failed(400);
    return read();
  };
  await page.change('Class', 'Class 10');
  await page.save();
  await page.change('Class', 'Class 12');
  await page.save();
  assert.equal(page.commands.length, 1);
  offline = false;
  await page.retry();
  await page.save();
  assert.equal(page.commands.length, 2);
  assert.equal(page.commands[1].expectedRevision, 2);
  assert.equal(auth.account.onboarding_draft.value.data.grade_level, 'Class 12');
});

test('a correction made while a rejected write is in flight is still saved', async t => {
  const page = await setup(t, { ...school, board: 'NIOS' });
  const save = firebaseAuth.saveOnboardingDraft;
  const pending = Promise.withResolvers();
  firebaseAuth.saveOnboardingDraft = () => pending.promise;
  await page.change('Class', 'Class 10');
  await page.save();
  await page.change('Class', 'Class 12');
  firebaseAuth.saveOnboardingDraft = save;
  await act(async () => pending.reject(failed(400)));
  await page.save();
  assert.equal(auth.account.onboarding_draft.value.data.grade_level, 'Class 12');
});

test('changing teaching context keeps the visible subjects through review and reopening', async t => {
  const page = await setup(t, { identity: 'teacher', age_band: 'adult', full_name: 'Teacher',
    teacher_category: 'school', teacher_subjects: ['Physics', 'Mathematics'] });
  await page.change('Your teaching context', 'independent');
  assert.match(page.rendered(), /value="Physics, Mathematics"/);
  await page.next();
  await page.save();
  await page.reopen();
  assert.match(page.rendered(), /Physics, Mathematics/);
  assert.deepEqual(auth.account.onboarding_draft.value.data.teacher_subjects, ['Physics', 'Mathematics']);
  assert.equal(auth.account.onboarding_draft.value.data.teacher_category, 'independent');
});
