import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { subjectGlyphProfile } from '../src/lib/subjectGlyph.js';

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const studentHomeStyles = () => {
  const css = read('styles/workspace-premium.css');
  const marker = css.indexOf('Quiet Continuation (approved 19 Dec 2026)');
  const start = css.lastIndexOf('/*', marker);
  const end = css.indexOf('/* ======', marker);
  return css.slice(start, end > start ? end : undefined);
};

test('subject glyph profiles recognize subjects without changing source truth', () => {
  assert.deepEqual(subjectGlyphProfile('mathematics'), { id: 'mathematics', tone: 'violet' });
  assert.deepEqual(subjectGlyphProfile('physics'), { id: 'physics', tone: 'blue' });
  assert.deepEqual(subjectGlyphProfile('accountancy'), { id: 'accountancy', tone: 'orange' });
  assert.deepEqual(subjectGlyphProfile('biology'), { id: 'biology', tone: 'green' });
  assert.deepEqual(subjectGlyphProfile('business-studies'), { id: 'business', tone: 'rose' });
  assert.deepEqual(subjectGlyphProfile('chemistry'), { id: 'chemistry', tone: 'blue' });
  assert.deepEqual(subjectGlyphProfile('uk-ubse:subject:physics'), { id: 'physics', tone: 'blue' });
  assert.deepEqual(subjectGlyphProfile('Curriculum reading'), { id: 'reading', tone: 'blue' });
  assert.deepEqual(subjectGlyphProfile('practice'), { id: 'practice', tone: 'blue' });
  assert.deepEqual(subjectGlyphProfile('Library studies'), { id: 'book', tone: 'neutral' });
  assert.deepEqual(subjectGlyphProfile(''), { id: 'book', tone: 'neutral' });
});

test('subject glyph component stays a streamlined decorative interface icon', () => {
  const glyph = read('components/ui/SubjectGlyph.jsx');
  assert.match(glyph, /v-subject-glyph/);
  assert.match(glyph, /aria-hidden="true"/);
  assert.match(glyph, /viewBox="0 0 20 20"/);
  assert.match(glyph, /strokeWidth="1\.75"/);
  assert.match(glyph, /focusable="false"/);
  assert.match(glyph, /data-glyph=\{profile\.id\}/);
  assert.doesNotMatch(glyph, /<text|<image|\.png|\.jpg|\.webp|SubjectCover/);
});

test('grouped lists expose one inset surface with honest link semantics', () => {
  const list = read('components/ui/GroupedList.jsx');
  const patterns = read('styles/product-primitives.css');
  assert.match(list, /export default function GroupedList/);
  assert.match(list, /export function GroupedRow/);
  assert.match(list, /className=\{cn\('v-grouped-list', className\)\}/);
  assert.match(list, /<Link to=\{to\} className=\{cn\('v-grouped-row', className\)\}/);
  assert.match(list, /data-leading=\{leading \? 'true' : 'false'\}/);
  assert.match(list, /data-two-line=\{meta \? 'true' : undefined\}/);
  assert.match(list, /ChevronRight className="v-grouped-row-chevron" size=\{16\} strokeWidth=\{1\.75\} aria-hidden="true"/);
  assert.match(patterns, /\.v-grouped-list \{[\s\S]*?border-radius: var\(--hig-list-radius, 18px\);/);
  assert.match(patterns, /\.v-grouped-row-trailing \{[\s\S]*?white-space: nowrap;/);
  assert.match(patterns, /@media \(prefers-contrast: more\)/);
  assert.match(patterns, /@media \(forced-colors: active\) \{[\s\S]*?\.v-subject-glyph \{color: CanvasText; background: Canvas; border: 1px solid CanvasText;\}/);
});

test('HIG foundation tokens are global, dark-aware and forced-colors safe', () => {
  const patterns = read('styles/product-primitives.css');
  assert.match(patterns, /\.visionary-workspace \{[\s\S]*?--hig-page: #f5f5f7;[\s\S]*?--hig-surface: #fff;[\s\S]*?--hig-link: #0066cc;/);
  assert.match(patterns, /\.visionary-workspace\[data-dark="true"\] \{[\s\S]*?--hig-page: #000;[\s\S]*?--hig-surface: #1c1c1e;[\s\S]*?--hig-link: #2997ff;/);
  assert.match(patterns, /@media \(forced-colors: active\) \{[\s\S]*?--hig-page: Canvas;[\s\S]*?--hig-link: LinkText;[\s\S]*?--hig-focus: Highlight;/);
  const home = studentHomeStyles();
  assert.match(home, /max-width: 1120px;/);
  assert.match(home, /padding: 24px 40px 48px;/);
  assert.match(home, /\.v-home-inline-state \{[\s\S]*?border: 1px solid var\(--hig-hairline-soft\);/);
  assert.match(home, /\.v-home-skeleton-row \{[\s\S]*?pointer-events: none;/);
  assert.match(home, /\.v-home-setup-part \{[\s\S]*?white-space: normal;/);
  assert.match(home, /@media \(max-width: 767px\) \{[\s\S]*?\.v-home-due \.v-grouped-row\[data-leading="true"\]:has\(\.v-grouped-row-trailing\)/);
});

test('Student Home keeps Quiet Continuation order, one conditional due list and no poster shelf', () => {
  const home = read('components/dashboard/ConnectedStudentHome.jsx');
  const continuation = read('components/continuity/ContinueCard.jsx');
  const accountHome = read('components/dashboard/AccountRoleHome.jsx');
  assert.match(home, /function HomeDueNext/);
  assert.match(home, /function HomeSkeleton/);
  assert.match(home, /function HomeInlineState/);
  assert.match(home, /function HomeSectionHeading/);
  assert.ok(home.indexOf('function HomeDueNext') < home.indexOf('function HomeSubjects'));
  assert.ok(home.indexOf('<HomeDueNext') < home.indexOf('<HomeSubjects'));
  assert.ok(home.indexOf('<HomeSubjects') < home.indexOf('className="v-home-activity-grid"'));
  assert.match(home, /<div className="v-home-student-sections"/);
  assert.match(home, /leading=\{<SubjectGlyph subject=\{subject\.id\} \/>\}/);
  assert.match(home, /leading=\{<SubjectGlyph glyph="reading" \/>\}/);
  assert.match(home, /leading=\{<SubjectGlyph glyph="practice" \/>\}/);
  assert.match(home, /Array\.from\(\{ length: rows \}/);
  // Quiet Continuation: compact saved-work card, loading skeleton in the same
  // geometry, relative saved date and one primary action.
  assert.match(continuation, /function savedRecency\(/);
  assert.match(continuation, /Saved yesterday/);
  assert.match(continuation, /if \(student\) \{[\s\S]*?className="sr-only">\{curriculum\('Checking where you left off…'\)\}<\/h2>[\s\S]*?<span \/><span \/><span \/><span \/>/);
  assert.match(continuation, /<section className="v-continue-card" data-state=\{panelState\} data-color=\{studentTone\}/);
  assert.match(continuation, /<span className="v-continue-thumb-skeleton" aria-hidden="true" \/>/);
  assert.match(continuation, /reading \? <LessonArtwork title=\{title\} subject=\{subject\} \/> : <LessonArtwork title=\{title\} \/>/);
  assert.match(continuation, /<p className="v-continue-kicker">\{studentKicker\}<\/p>/);
  assert.match(continuation, /<ProductAction variant="primary" to=\{targetWorkspace \? undefined : action\.route\}[\s\S]*?<span className="v-home-primary-label">\{primaryLabel\}<\/span>/);
  assert.match(continuation, /role !== 'student' && <ArrowRight className="v-home-cta-arrow/);
  assert.doesNotMatch(continuation, /GraduationCap/);
  assert.doesNotMatch(continuation, /v-home-loading-ring/);
  assert.doesNotMatch(continuation, /v-home-loading-art/);
  // First use never renders a saved-work Continue card; it is one guided start.
  assert.match(continuation, /if \(student && firstStep\) \{[\s\S]*?className="v-start-card"[\s\S]*?t\('Start with a subject'\)[\s\S]*?to=\{action\.route\}>\{t\('Choose a subject'\)\}/);
  const firstUse = continuation.slice(continuation.indexOf('if (student && firstStep)'), continuation.indexOf('if (student) {'));
  assert.doesNotMatch(firstUse, /LessonArtwork|Saved|v-continue-card/);
  // From-scratch Student Home: AccountRoleHome hands the student surface to
  // StudentHome; header date is local to the locale and rendered as a machine date.
  const studentHome = read('components/student/StudentHome.jsx');
  assert.match(accountHome, /if \(role === 'student'\) \{[\s\S]*?<StudentHome key=\{work\.scope\} work=\{work\} account=\{account\} active=\{active\} locale=\{locale\} recommendation=\{recommendation\} setupContext=\{setupContext\} \/>/);
  assert.match(studentHome, /className="sp-home-title">\{workspaceText\(locale, 'home'\)\}/);
  const feature = read('components/dashboard/HomeFeature.jsx');
  assert.match(studentHome, /<HomeHeading locale=\{locale\}>/);
  assert.match(accountHome, /<HomeHeading locale=\{locale\}>/);
  assert.match(feature, /<time className="sp-date" dateTime=\{date\} suppressHydrationWarning>/);
  assert.match(feature, /weekday: 'long', day: 'numeric', month: 'long'/);
  assert.match(feature, /weekday: 'short', day: 'numeric', month: 'short'/);
  assert.match(studentHome, /className="sp-continue" data-color=\{tone\}/);
  assert.match(studentHome, /className="sp-subject-grid"/);
  assert.match(studentHome, /className="sp-group"/);
  assert.match(studentHome, /className="sp-start"/);
  assert.match(studentHome, /planReminders/);
  assert.match(studentHome, /const practiceUnavailable = practice\.isError \|\| \(practice\.isPaused && !practice\.data\)/);
  assert.match(studentHome, /<HomeClassArtwork room=\{activityClass\}/);
  assert.match(studentHome, /<HomeSubjectArtwork subject=\{item\}/);
  const styling = read('styles/student-experience.css');
  assert.match(styling, /\.sp-continue \{[\s\S]*?grid-template-columns: auto minmax\(0, 1fr\) fit-content\(35%\);/);
  assert.match(styling, /@container student-home \(max-width: 44rem\)[\s\S]*?\.sp-continue-actions \{ grid-column: 1 \/ -1;/);
});

test('Student Home subjects are interests-first with a board context line and total link', () => {
  const home = read('components/dashboard/ConnectedStudentHome.jsx');
  const copy = read('lib/connectedSurfaceCopy.js');
  assert.match(home, /sort\(\(left, right\) => Number\(right\.preferred\) - Number\(left\.preferred\)\)\.slice\(0, 4\)/);
  assert.match(home, /home\('All \{count\} subjects', \{ count: total \}\)/);
  assert.match(home, /className="v-home-context-line">\{context\}</);
  assert.match(home, /selection\?\.classLevel/);
  assert.match(home, /query\.data\.release\?\.academicYear/);
  for (const key of ['All {count} subjects', 'Saved today', 'Saved yesterday', 'Saved {date}', 'Start with a subject', 'Choose a subject', 'Draft project']) {
    assert.ok(copy.includes(`['${key}',`), `connectedSurfaceCopy carries ${key}`);
  }
});
