import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';

let server, StudentPage;
before(async () => {
  server = await screenServer({
    'lib/AuthContext.jsx': 'export const useAuth = () => ({ authChecked: true });',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
    'hooks/useWorkspace.js': 'export const workspace = {}, useWorkspace = () => workspace;',
  });
  ({ default: StudentPage } = await server.ssrLoadModule('/src/pages/landing/StudentPage.jsx'));
});
after(() => server.close());
const render = (child, location = '/student') => renderToStaticMarkup(createElement(StaticRouter, { location }, child));

async function capture(t, Component, props) {
  let output;
  function Scene() {
    output = Component(props);
    return null;
  }
  const root = screenRoot(t);
  await act(async () => root.render(createElement(Scene)));
  return predicate => findElement(output, child => child.props && predicate(child.props));
}

test('school stage dialogs explain guardian eligibility before signup and link to the safety guidance', async t => {
  const journey = findElement(StudentPage(), child => child.type?.name === 'StudentJourneySection');
  const find = await capture(t, journey.type, journey.props);
  const { stages, onOpen } = find(props => props.stages).props;
  for (const title of ['Primary', 'Secondary and higher secondary']) {
    const stage = stages.find(item => item.title === title);
    await act(async () => onOpen(stage));
    const dialog = render(find(props => props.stage));
    assert.ok(/under 18/i.test(dialog) && /guardian/i.test(dialog), stage.title);
    assert.ok(dialog.includes('href="/safety#protections"'));
    assert.equal(dialog.includes('href="/register'), false);
  }
});

test('safety and account notices explain conditional activation and guardian consent consistently', async () => {
  for (const page of ['Safety', 'Terms', 'Privacy']) {
    const { default: Page } = await server.ssrLoadModule('/src/pages/landing/' + page + 'Page.jsx');
    const content = render(findElement(Page(), node => node.type === 'main'), '/' + page.toLowerCase());
    assert.ok(/under 18/i.test(content) && /guardian/i.test(content) && /consent/i.test(content), page);
    assert.doesNotMatch(content, /guardian setup is still in development|under-18 workspace activation is currently unavailable/i);
  }
});

test('community preview and partnership enquiries do not offer joining or a partner directory', async t => {
  const journey = findElement(StudentPage(), child => child.type?.name === 'StudentJourneySection');
  const find = await capture(t, journey.type, journey.props);
  const { stages, onOpen } = find(props => props.stages).props;
  for (const [title, path, action] of [['Learning on your own', '/community', /preview/i], ['Vocational and skills', '/partners', /enquir/i]]) {
    await act(async () => onOpen(stages.find(item => item.title === title)));
    const dialog = render(find(props => props.stage));
    const link = dialog.split('href="' + path + '"')[1].split('</a>')[0];
    assert.match(link, action);
  }
});

test('registration describes under-18 activation before the first identity choice', async () => {
  const { default: Register } = await server.ssrLoadModule('/src/pages/Register.jsx');
  for (const location of ['/register', '/register?setupRole=student']) {
    const form = render(createElement(Register), location);
    const beforeChoice = form.slice(0, form.indexOf('<button'));
    assert.ok(/under 18/i.test(beforeChoice) && /guardian/i.test(beforeChoice));
    assert.ok(beforeChoice.includes('href="/safety#protections"'));
  }
});

test('selecting a language translates the same student example, including Hindi in its own script', async t => {
  const { default: Dial } = await server.ssrLoadModule('/src/components/landing/persona/premium/PremiumLanguageSection.jsx');
  const { props } = findElement(StudentPage(), child => child.props?.questions);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const find = await capture(t, Dial, props);
  const question = () => find(item => item.lang);
  assert.equal(question().props.lang, 'hi');
  assert.match(render(question()), /\p{Script=Devanagari}/u);
  for (const [code, prompt] of [['en', 'Why do objects fall?'], ['bn', 'বস্তু কেন পড়ে?']]) {
    await act(async () => find(item => item['aria-label'] === 'Next language').props.onClick());
    assert.equal(question().props.lang, code);
    assert.ok(render(question()).includes(prompt));
  }
  await act(async () => t.mock.timers.tick(3200));
  assert.equal(question().props.lang, 'bn', 'manual choice pauses autoplay');
});

test('KAN-65 overlapping language layers pass clicks to each dot and keep the selected prompt', async t => {
  const { default: Dial } = await server.ssrLoadModule('/src/components/landing/persona/premium/PremiumLanguageSection.jsx');
  const { props } = findElement(StudentPage(), child => child.props?.questions);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const find = await capture(t, Dial, props);
  const ring = () => find(item => item.chips && item.onSelect);
  // The full-size rotated wrappers overlap. A later sibling used to cover
  // every earlier dot, even though keyboard and next/previous still worked.
  const layers = [...render(ring()).matchAll(/<div class="([^"]+)"[^>]*><button [^>]*aria-label="Show ([^"]+)"[^>]*class="([^"]+)"/g)];
  assert.deepEqual(layers.map(m => m[2]), ['Hindi', 'English', 'Bengali']);
  for (const [, layer, language, button] of layers) {
    assert.ok(layer.split(' ').includes('pointer-events-none'), language);
    assert.ok(button.split(' ').includes('pointer-events-auto'), language);
  }
  for (const i of [2, 0, 1]) {
    await act(async () => ring().props.onSelect(i));
    await act(async () => t.mock.timers.tick(3200));
    assert.equal(find(item => item.lang).props.lang, ring().props.chips[i].code);
    assert.equal(ring().props.activeIndex, i);
  }
});

test('autoplay advances the question after showing each language', async t => {
  const { default: Dial } = await server.ssrLoadModule('/src/components/landing/persona/premium/PremiumLanguageSection.jsx');
  const { props } = findElement(StudentPage(), child => child.props?.questions);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const find = await capture(t, Dial, props);
  await act(async () => t.mock.timers.tick(3200 * 3));
  const question = find(item => item.lang);
  assert.equal(question.props.lang, 'hi');
  assert.match(render(question), /पायथन/);
});

test('all public prompt examples pair the Hindi and Bengali language tags with their scripts', async () => {
  for (const page of ['Teacher', 'Parent', 'College', 'Organization', 'Student']) {
    const { default: Page } = await server.ssrLoadModule('/src/pages/landing/' + page + 'Page.jsx');
    const { questions } = findElement(Page(), child => child.props?.questions).props;
    for (const question of questions) {
      assert.match(question.hi, /\p{Script=Devanagari}/u, page);
      assert.match(question.bn, /\p{Script=Bengali}/u, page);
    }
  }
});

test('Help links directly to the localized interface language setting in each workspace', async () => {
  const { default: Support } = await server.ssrLoadModule('/src/pages/dashboard/Support.jsx');
  const { workspace } = await server.ssrLoadModule('/src/hooks/useWorkspace.js');
  const { workspaceSettingsCopy } = await server.ssrLoadModule('/src/lib/workspaceSettingsCopy.js');
  for (const locale of ['en', 'hi', 'bn']) {
    const t = workspaceSettingsCopy(locale);
    for (const role of ['student', 'teacher', 'parent']) {
      workspace.ctx = { role, locale };
      workspace.data = { preferences: { interfaceLocale: locale } };
      const page = render(createElement(Support), '/dashboard/support');
      assert.ok(page.includes('href="/dashboard/personalization?section=language#settings-language"'));
      const path = t('Personalization') + ' → ' + t('Language & Region');
      assert.ok(page.replaceAll('&amp;', '&').includes(path));
      if (role === 'parent') assert.doesNotMatch(page, /shared projects|साझा प्रोजेक्ट|ভাগ করা প্রকল্প/);
    }
  }
});
