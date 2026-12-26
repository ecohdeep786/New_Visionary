import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startCurriculumRealm } from './curriculum-realm.mjs';
import { fileSessions } from './file-sessions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const databaseUrl = process.env.DATA_TEST_DATABASE_URL;
assert.ok(databaseUrl && ['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) && new URL(databaseUrl).pathname === '/visionary_data_test_kan42', 'Use the disposable PostgreSQL test database.');
process.env.DATA_WORKSPACE_SETTINGS_ENABLED = 'true';
process.env.DATA_CLASSROOM_ENABLED = 'true';
const evidence = join(root, 'artifacts/research/product-spacing');
const workDir = await mkdtemp(join(tmpdir(), 'visionary-spacing-qa-'));
await mkdir(evidence, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const password = 'Spacing-' + randomBytes(12).toString('hex');
const desktop = { width: 1440, height: 950 };
const report = { commit, checks: [], screenshots: [], viewports: [], issues: [] };
const note = message => { report.checks.push(message); console.log(message); };
let realm, browser;

try {
  realm = await startCurriculumRealm({ root, workDir, databaseUrl, note, config: {
    base: 'http://127.0.0.1:5054', apiPort: 3854,
    authHost: '127.0.0.1:60054', firestoreHost: '127.0.0.1:59054',
    hubPort: 45054, isolatedFrontendBuild: true, productionDocumentsCommit: commit,
  } });
  const ownerEmail = randomUUID() + '@example.test';
  const friendEmail = randomUUID() + '@example.test';
  for (const address of [ownerEmail, friendEmail]) await realm.admin.createUser({ email: address, password, emailVerified: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--no-proxy-server'] });
  const { capture, signIn, signInRole } = fileSessions({ evidence, report, password, browser, realm });
  const [teacher, student] = await Promise.all([
    signInRole(desktop, ownerEmail, 'Maths Teacher', 'I am a Teacher'),
    signIn(desktop, friendEmail, 'Maths Learner'),
  ]);
  const request = async (actor, path, data, expected = 200) => {
    const headers = { Accept: 'application/json', 'X-Visionary-Account': actor.identity.personId };
    const url = realm.base + '/api/workspaces/' + actor.identity.workspaceId + path;
    const api = actor.page.request;
    const response = data === undefined ? await api.get(url, { headers })
      : await api.post(url, { headers: { ...headers, Origin: realm.base, 'X-CSRF-Token': (await (await api.get(realm.base + '/api/auth/csrf')).json()).token },
          data: { version: 1, commandId: randomUUID(), ...data } });
    assert.ok([expected].flat().includes(response.status()), path.replace(/[a-f0-9-]{36}/g, '[id]') + ' returned ' + response.status());
    return response.json();
  };
  const room = '/classes/' + (await request(teacher, '/classes', { name: 'Class 9 Mathematics', subject: 'Mathematics' })).id;
  await request(student, '/classes/join', { code: (await request(teacher, room)).classroom.joinCode });
  const pending = await request(teacher, room + '/join-requests');
  assert.equal(pending.items.length, 1);
  assert.equal((await request(teacher, room + '/join-requests', { enrollmentIds: [pending.items[0].enrollmentId] })).approved, 1);
  const assignment = '/assignments/' + (await request(teacher, room + '/assignments', {
    title: 'Linear Equations', instructions: 'Explain each step.', maxPoints: 10,
  })).id;
  const { draft } = await request(teacher, assignment);
  await request(teacher, assignment + '/publish', { expectedRevision: draft.revision });
  const libraryPath = '/classroom/library';
  const release = (await request(teacher, libraryPath)).releases[0];
  const selected = libraryPath + '?' + new URLSearchParams({ release: release.id });
  const source = (await request(teacher, selected)).topics[0];
  const material = (await request(teacher, selected + '&' + new URLSearchParams({ topic: source.id }))).material;
  const lessonTitle = 'Discussion plan';
  await request(teacher, '/classroom/preparations', {
    title: lessonTitle, instructions: 'Start with a question.', curriculum: material.reference, editorPosition: null,
  });

  const common = ['home', 'ask', 'classes', 'build', 'progress', 'connections', 'notifications',
    'personalization', 'profile', 'privacy', 'subscription', 'support', 'workspaces', 'learn/sources'];
  const classroom = room.replace('/classes/', 'class/');
  const task = classroom + '?assignment=' + assignment.split('/').at(-1);
  const layouts = [1440, 1280, 1024, 768, 600, 390, 375, 320];
  async function run({ page }, role, extra) {
    page.setDefaultTimeout(10000);
    let current;
    page.on('pageerror', error => report.issues.push([role, current, error.message.slice(0, 160)]));
    async function check(name) {
      await page.locator('.visionary-workspace[data-role="' + role + '"] #main .workspace-surface').waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const width of layouts) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : width < 768 ? 844 : 950 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const measurement = await page.evaluate(() => {
          const shell = document.querySelector('.visionary-workspace');
          const surface = shell.querySelector('#main .workspace-surface');
          const sheet = document.querySelector('dialog[open]');
          const page = surface.querySelector('.v-page') || surface.firstElementChild;
          const boxes = [document.documentElement, surface.parentElement, surface, page, sheet].filter(Boolean);
          const overflow = boxes.flatMap(el => el.scrollWidth > el.clientWidth + 1
            ? [[el.classList[0] || el.tagName, el.scrollWidth - el.clientWidth]] : []);
          const extraScroll = document.documentElement.scrollHeight - innerHeight;
          if (extraScroll > 1) overflow.push(['document-height', extraScroll]);
          const rect = sheet?.getBoundingClientRect();
          // Ask renders edge to edge, with the common inset on its header.
          const frame = page.querySelector('.v-ask-header') || page;
          const style = getComputedStyle(frame);
          const inset = [parseFloat(style.paddingInlineStart), parseFloat(style.paddingInlineEnd)];
          const art = page.querySelector('.class-context-heading .class-context-art');
          const banner = art?.querySelector('.class-banner');
          const classCover = banner && art.getBoundingClientRect().width > 0 &&
            Math.abs(banner.getBoundingClientRect().width - art.getBoundingClientRect().width) <= 1 &&
            Math.abs(banner.getBoundingClientRect().left - art.getBoundingClientRect().left) <= 1;
          // Measure rendered boxes so margins and local theme overrides count.
          const sections = [];
          const distance = (parent, kind) => {
            const children = [...parent.children].filter(el => el.getBoundingClientRect().height > 1);
            for (const [index, child] of children.entries()) {
              if (!index || (kind === 'heading' && index > 1)) continue;
              const previous = children[index - 1];
              const a = previous.getBoundingClientRect();
              const b = child.getBoundingClientRect();
              if (a.right <= b.left || b.right <= a.left) continue; // Parallel columns.
              if (previous.matches('.sp-home-header,.v-home-header,.v-preparation-heading,.v-project-heading')) continue;
              sections.push({ kind, group: parent.classList[0], gap: Math.round(b.top - a.bottom) });
            }
          };
          if (shell.dataset.area === 'home') {
            distance(page, 'section');
            for (const group of page.querySelectorAll('.sp-home-lower,.teaching-day,.teaching-plans')) distance(group, 'section');
            for (const group of page.querySelectorAll('.sp-subjects,.teaching-subjects,.sp-home-lower > section,.teaching-day .v-home-collection,.hw-updates')) {
              distance(group, 'heading');
            }
          }
          for (const stack of page.querySelectorAll('.settings-groups,.board-shelf,.v-preparation-list')) distance(stack, 'section');
          return {
            sections, inset, classCover, area: shell.dataset.area, root: page?.classList[0], overflow,
            gutter: getComputedStyle(shell).getPropertyValue('--space-gutter').trim(),
            sheet: rect && [Math.round(rect.x), Math.round(innerWidth - rect.right), Math.round(innerHeight - rect.bottom)],
          };
        });
        report.viewports.push({ role, name, width, ...measurement });
        const expected = width >= 1440 ? '3rem' : width >= 1200 ? '2.5rem' : width >= 960 ? '2rem' : width >= 640 ? '1.5rem' : width >= 384 ? '1.25rem' : '1rem';
        const section = width >= 1440 ? 56 : width >= 1200 ? 48 : width >= 960 ? 44 : width >= 640 ? 40 : width >= 384 ? 36 : 32;
        const heading = width >= 640 ? 16 : 12;
        const misaligned = measurement.sections.some(item => Math.abs(item.gap - (item.kind === 'heading' ? heading : section)) > 1);
        if (misaligned || (name === 'home' && !measurement.sections.some(item => item.kind === 'heading')) ||
            measurement.overflow.length || measurement.gutter !== expected ||
            measurement.inset.some(px => Math.abs(px - parseFloat(expected) * 16) > 1) ||
            (name === 'assignment' && !measurement.classCover) ||
            (name === 'preview' && width <= 600 && !measurement.sheet?.every(gap => Math.abs(gap) <= 1))) {
          report.issues.push([role, name, width, measurement]);
        }
        if ([1440, 320].includes(width)) await capture(page, role + '-' + name + '-' + width + '.png');
      }
      await page.setViewportSize(desktop);
    }
    for (const route of [...common, ...extra, classroom, task]) {
      const name = route === task ? 'assignment' : route === classroom ? 'class' : route.replace('/', '-');
      try {
        current = name;
        await page.goto(realm.base + '/dashboard/' + route);
        await page.locator('#main .workspace-surface :is(h1, .v-ask, .v-class-main):visible').first().waitFor();
        if (route === 'home') {
          await page.locator(role === 'student' ? '.sp-subject-card' : '.teaching-subject-card').first().waitFor();
          await page.locator('#workspace-home-search input').waitFor();
        }
        if (route === task) await page.getByRole('heading', { name: 'Linear Equations', exact: true }).waitFor();
        if (route === classroom) await page.locator('a').filter({ hasText: 'Linear Equations' }).first().waitFor();
        await delay(200);
        assert.equal(new URL(page.url()).pathname, '/dashboard/' + route.split('?')[0]);
        await check(name);
        if (route === 'support') {
          const topic = page.locator('.v-support-topics details summary').first();
          await topic.press('Enter');
          await page.locator('.v-support-topics details[open]').waitFor();
          await check('support-expanded');
        }
        if (route === task && role === 'student') {
          await page.getByRole('button', { name: 'Open classwork' }).click();
          const write = page.getByRole('button', { name: 'Write a response', exact: true });
          await write.waitFor();
          await check('understand');
          await write.click();
          await page.locator('.v-response-editor textarea').first().waitFor();
          await check('classwork');
        }
        if (route === 'prepare') {
          await page.locator('a.v-preparation-row').filter({ hasText: lessonTitle }).click();
          const preview = page.getByRole('button', { name: 'Preview lesson' });
          await preview.waitFor();
          await check('lesson');
          await preview.click();
          await page.locator('dialog.v-lesson-preview[open]').waitFor();
          await check('preview');
          await page.keyboard.press('Escape');
          await page.locator('dialog.v-lesson-preview[open]').waitFor({ state: 'hidden' });
        }
        if (route === 'learn') {
          await page.locator('.pc-subject-card').filter({ hasText: 'Science' }).first().press('Enter');
          await page.locator('.pc-rows a').first().waitFor();
          await check('subject');
          await page.locator('.pc-rows a').first().click();
          const topics = page.locator('.pc-rows a:has(.course-progress)');
          await topics.first().waitFor();
          await check('chapter');
          await topics.first().click();
          await page.locator('#published-study-position .course-progress').waitFor();
          await check('topic');
        }
        console.log(role, name, 'checked');
      } catch (error) {
        console.log(role, name, error.message.slice(0, 130));
        report.issues.push([role, name, error.message.slice(0, 210)]);
        await capture(page, role + '-' + name + '-error.png');
      }
    }
  }
  await Promise.all([
    run(student, 'student', ['learn', 'practice']),
    run(teacher, 'teacher', ['prepare', 'library', 'learners', 'growth', 'insights']),
  ]);
  note(report.viewports.length + ' Student and Teacher viewport observations, ' + report.issues.length + ' issues.');
  assert.deepEqual(report.issues, []);
  report.passed = true;
} catch (error) {
  for (const [i, context] of (browser?.contexts() ?? []).entries()) {
    const target = context.pages()[0];
    if (target && new URL(target.url()).pathname.startsWith('/dashboard')) {
      await target.screenshot({ path: join(evidence, 'debug-' + i + '.png') }).catch(() => undefined);
    }
  }
  throw error;
} finally {
  await writeFile(join(evidence, 'spacing.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await realm?.close();
  if (realm) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
}
