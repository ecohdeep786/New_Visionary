// Render synthetic Home states with the production styles. Run after vite build.
// No server or real account is needed. All browser requests stay in process.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createElement as el } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { chromium } from 'playwright-core';
import { screenServer } from '../tests/helpers/reactScreen.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(root, process.argv[2] || 'artifacts/student-home-layout');
fs.mkdirSync(output, { recursive: true });
const assets = path.join(root, 'dist/assets');
const css = fs.readdirSync(assets).filter(f => /^(?:index|DashboardLayout|StudyArt|SubjectProgress|WorkspaceFeedback|AccountRoleHome|LessonFeature)-.*\.css$/.test(f))
  .sort((a, b) => Number(b.startsWith('index-')) - Number(a.startsWith('index-')))
  .map(f => fs.readFileSync(path.join(assets, f), 'utf8')).join('\n');
assert.ok(css.includes('.lesson-feature'), 'Build the client first');

const modules = await screenServer({
  'hooks/usePracticeQueue.js': 'export const usePracticeQueue = () => ({due: []});',
  'hooks/useClassroomHome.js': 'export const room={};export const useClassroomHome=()=>room.current;',
  'hooks/useCurriculumProgress.js': 'export const state={};export const useCurriculumOutline=()=>state.outline;export const useCurriculumProgress=()=>state.place;',
  'hooks/useSubjectProgress.js': 'export const useSubjectProgress=()=>({positions:new Map()});',
  'hooks/useCareerAction.js': 'export const useCareerAction=()=>({});',
  'hooks/useHomeActivity.js': 'export const useHomeActivity=()=>({});',
  'hooks/ConnectedWorkspaceProvider.jsx': 'export const useConnectedWorkspace=()=>({workspaces:[]});',
  'hooks/useWorkspace.js': 'export const useWorkspace=()=>({});',
  'lib/AuthContext.jsx': 'export const useAuth=()=>({});',
  'components/dashboard/HomeWorkspace.jsx': 'export const HomeUpdates=()=>null;export const HomeSearch=()=>null;',
  'api/firebase/authAdapter.js': 'export const firebaseAuth={};',
});
const names = {
  en: ['Environmental science and sustainable development', 'Electrostatic Potential and Capacitance in a System of Parallel Conducting Plates'],
  hi: ['पर्यावरण अध्ययन और सतत विकास', 'समांतर प्लेटों के बीच विद्युत क्षेत्र और धारिता का संबंध'],
  bn: ['পরিবেশ বিজ্ঞান ও টেকসই উন্নয়ন', 'সমান্তরাল পাতের মধ্যবর্তী বৈদ্যুতিক ক্ষেত্র এবং ধারকত্বের সম্পর্ক'],
};
const scope = { uid: 'reader', workspaceId: 'personal' };
const reports = [];
let browser;
try {
  const { default: Home } = await modules.ssrLoadModule('/src/components/student/StudentHome.jsx');
  const { state } = await modules.ssrLoadModule('/src/hooks/useCurriculumProgress.js');
  const { room } = await modules.ssrLoadModule('/src/hooks/useClassroomHome.js');
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const executablePath = process.env.CHROME_PATH || (fs.existsSync(edge) ? edge : undefined);
  browser = await chromium.launch({ executablePath, headless: true, timeout: 90000 });
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const origin = 'http://student.localhost:5197';
  let html;
  await page.route('**/*', route => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host !== origin) return route.abort();
    if (pathname === '/dashboard/home') return route.fulfill({ contentType: 'text/html', body: html });
    if (pathname === '/review.css') return route.fulfill({ contentType: 'text/css', body: css });
    if (/^\/fonts\/[A-Za-z0-9_./-]+\.woff2$/.test(pathname) && !pathname.includes('..')) {
      const file = path.join(root, 'public', pathname);
      if (fs.existsSync(file)) return route.fulfill({ path: file, contentType: 'font/woff2' });
    }
    return route.abort();
  });
  const cases = [
    ['en', 1366, 'saved'], ['en', 390, 'saved'], ['hi', 820, 'saved'], ['bn', 320, 'saved'], ['hi', 390, 'saved'],
    ['bn', 390, 'first'], ['en', 390, 'empty'], ['en', 820, 'pending'], ['en', 390, 'retry'], ['hi', 390, 'stale'],
    ['hi', 320, 'due'], ['en', 390, 'completed'], ['en', 390, 'approval'],
  ];
  for (const [locale, width, status] of cases) {
    const id = [status, locale, width].join('-');
    const [subjectName, chapterName] = names[locale];
    const subjects = [subjectName, 'Physics', 'Mathematics', 'Biology'].map((title, i) => ({
      title, id: 'subject' + i, kind: 'subject', chapterCount: 24, source: { medium: locale }
    }));
    const chapter = { id: 'chapter2', title: chapterName, kind: 'chapter' };
    const saved = {
      ...chapter, nodeId: chapter.id, updatedAt: '2026-10-10T00:00:00Z',
      trail: [subjects[0], { id: 'book', title: 'Part I' }, chapter]
    };
    const data = { ...scope, status: 'ready', release: { manifestDigest: 'revision' }, subjects: status === 'empty' ? [] : subjects };
    const error = { status: 503 };
    const uid = n => 'bd39f99b-9990-409c-941e-1c00be456d0' + n;
    const row = { classId: uid(1), name: 'Grade 12 · Section B', subject: subjectName, assignments: [] };
    const assigned = { assignmentId: uid(2), title: chapterName, dueDate: new Date().toLocaleDateString('sv-SE') };
    if (status === 'due') row.assignments.push({ ...assigned, state: 'draft', submissionId: uid(3) });
    if (status === 'completed') row.assignments.push(
      { ...assigned, state: 'graded', submissionId: uid(4) },
      { ...assigned, assignmentId: uid(5), state: 'graded', workMark: 'excused', submissionId: uid(6) },
      { ...assigned, assignmentId: uid(7), state: 'submitted', submissionId: uid(8) },
    );
    const member = ['due', 'completed', 'approval'].includes(status);
    const pending = status === 'approval' ? [{ classId: uid(9), name: 'Biology · Section A' }] : [];
    room.current = member
      ? { classes: { isSuccess: true, data: { items: [row], pending } }, rows: [row] }
      : { classes: {}, rows: [] };
    state.outline = status === 'pending' ? { isPending: true }
      : status === 'retry' ? { isError: true, error } : { data, isSuccess: true };
    const progress = status === 'saved' || member ? saved : null;
    state.place = status === 'stale' ? { isError: true, error } : { isSuccess: true, data: { ...scope, progress } };
    const props = {
      account: { id: scope.uid }, active: { id: scope.workspaceId }, locale,
      recommendation: status === 'first' ? { data: { kind: 'FIRST_STEP', route: '/dashboard/learn' } } : { disabled: true }
    };
    const body = renderToStaticMarkup(el(StaticRouter, { location: '/dashboard/home' }, el(Home, props)));
    html = '<!doctype html><html lang="' + locale + '"><meta charset="utf-8">' +
      '<link rel="stylesheet" href="/review.css">' +
      '<div class="visionary-workspace workspace-shell" data-role="student" data-area="home" data-motion="reduced">' +
      '<main id="main"><div class="workspace-surface">' + body + '</div></main></div></html>';
    await page.setViewportSize({ width, height: 880 });
    await page.goto(origin + '/dashboard/home');
    await page.evaluate(() => document.fonts.ready);
    if (status === 'completed') {
      const summary = page.getByText('Feedback ready', { exact: true });
      const feedback = page.locator('details').filter({ has: summary });
      assert.equal(await feedback.locator('.home-collection-count').textContent(), '1');
      assert.equal(await page.locator('.sp-due').count(), 0);
      await feedback.locator('summary').press('Space');
      await page.keyboard.press('Tab');
      assert.equal(await feedback.locator('a:focus').count(), 1);
    }
    if (status === 'due') {
      assert.equal(await page.locator('.sp-due a.sp-row:visible').count(), 1);
      assert.ok(await page.locator('.sp-due').evaluate(e => e.getBoundingClientRect().top <
        document.querySelector('.sp-subjects').getBoundingClientRect().top));
    }
    const result = await page.evaluate(() => {
      const root = document.querySelector('main');
      const clipped = [...root.querySelectorAll('h1,h2,.sp-subject-card,.sp-reading,.sp-subject-name,summary,.sp-row,.sp-row-due,.v-product-action')]
        .filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 2).map(e => e.className);
      const feature = root.querySelector('.lesson-feature');
      return {
        overflow: root.scrollWidth - root.clientWidth, clipped, headers: root.querySelectorAll('h1').length,
        links: feature?.querySelectorAll('a').length, open: !!root.querySelector('details.home-collection[open]')
      };
    });
    await page.screenshot({ path: path.join(output, id + '.png'), fullPage: true });
    reports.push({ id, ...result });
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(reports, null, 2));
    assert.equal(result.headers, 1, id);
    assert.ok(result.overflow <= 1, id);
    assert.deepEqual(result.clipped, [], id);
    if (progress) assert.equal(result.links, 1, id);
    if (['stale', 'approval', 'completed'].includes(status)) assert.equal(result.open, true, id);
  }
  console.log('Home browser layouts verified', reports.length);
} finally {
  await browser?.close();
  await modules.close();
}
