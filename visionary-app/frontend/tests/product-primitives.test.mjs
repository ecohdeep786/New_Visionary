import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const studentHomeStyles = () => {
  const css = read('styles/workspace-premium.css');
  const marker = css.indexOf('Quiet Continuation (approved 19 Dec 2026)');
  const start = css.lastIndexOf('/*', marker);
  const end = css.indexOf('/* ======', marker);
  return css.slice(start, end > start ? end : undefined);
};

test('ProductAction preserves native button, router-link and external-link semantics', () => {
  const action = read('components/ui/ProductAction.jsx');
  assert.match(action, /const Component = to \? Link : href \? 'a' : 'button'/);
  assert.match(action, /type=\{isButton \? type : undefined\}/);
  assert.match(action, /disabled=\{isButton \? unavailable : undefined\}/);
  assert.match(action, /aria-disabled=\{!isButton && unavailable \? true : ariaDisabled\}/);
  assert.match(action, /aria-busy=\{busy \|\| ariaBusy \|\| undefined\}/);
  assert.match(action, /event\.preventDefault\(\)/);
  assert.match(action, /className=\{cn\('v-button v-product-action'/);
});

test('product panels and states expose one shared layout and feedback contract', () => {
  const panel = read('components/ui/ProductPanel.jsx');
  const state = read('components/ui/ProductState.jsx');
  assert.match(panel, /as: Component = 'section'/);
  assert.match(panel, /variant !== 'plain' && 'v-card'/);
  assert.match(panel, /data-surface=\{variant\}/);
  assert.match(state, /const Heading = `h\$\{headingLevel\}`/);
  assert.match(state, /<Heading id=\{titleId\}>\{title\}<\/Heading>/);
  assert.match(state, /role=\{live === 'alert' \? 'alert' : undefined\}/);
  assert.match(state, /role=\{live === 'status' \? 'status' : undefined\}/);
  assert.match(state, /v-product-state-actions/);
});

test('the internal system preserves product typography and neutral semantic selections', () => {
  const tokens = read('styles/tokens.css');
  const workspace = read('components/dashboard/workspace-design.css');
  assert.match(tokens, /--font-public: 'Google Sans Flex', sans-serif/);
  assert.match(tokens, /--font-product: 'Google Sans Flex', 'Google Sans', sans-serif/);
  assert.match(workspace, /--v-soft: #f5f5f7/);
  assert.match(workspace, /--v-selection: #e8e8ed/);
  assert.match(workspace, /--v-canvas: #000/);
  assert.doesNotMatch(workspace, /--v-soft: #edf3ff|--v-soft: #25354f/);
});

test('student surfaces remove duplicate chrome without removing real actions', () => {
  const home = read('components/dashboard/ConnectedStudentHome.jsx');
  const accountHome = read('components/dashboard/AccountRoleHome.jsx');
  const topbar = read('components/dashboard/DashboardTopbar.jsx');
  const continuation = read('components/continuity/ContinueCard.jsx');
  const curriculum = read('components/dashboard/PersonalCurriculum.jsx');
  const guide = read('pages/dashboard/AccountGuide.jsx');
  const guideConversations = read('components/dashboard/GuideConversations.jsx');
  assert.doesNotMatch(topbar, /workspace-search-trigger|workspace-presence-anchor|GuideMark/);
  assert.match(topbar, /<WorkspaceInvite/);
  assert.doesNotMatch(topbar, /workspace-settings-action|workspace-connect-action/);
  assert.match(topbar, /navigate\("\/dashboard\/settings"\).*workspace-account-item/);
  assert.match(topbar, /<NavLink to="\/dashboard\/notifications"/);
  assert.match(topbar, /<NotificationsBell/);
  assert.match(topbar, /shouldOpenWorkspaceSearch/);
  assert.match(accountHome, /role !== 'organization' && role !== 'student'/);
  assert.match(continuation, /const showAlternative = role !== 'student'/);
  assert.match(home, /v-home-activity-grid/);
  assert.match(home, /chapterCount === 1/);
  assert.doesNotMatch(home, /v-student-stats|At a glance|What next|Pick up your saved lesson|Browse your subjects and example lessons/);
  assert.match(curriculum, /const title = isRoot \? t\('Subjects'\) : selected\.title/);
  assert.match(curriculum, /\{!isRoot && <nav className="pc-trail"/);
  assert.match(guide, /unavailableCopy=\{messages.guide\}/);
  assert.match(guideConversations, /role="status"/);
  assert.match(guideConversations, /disabled \? unavailableCopy/);
  assert.doesNotMatch(guide, /guide-composer|guide-example-card/);
  assert.match(guide, /className="guide-context-card"/);
});

test('student Home uses lesson-aware artwork and stable responsive row geometry', () => {
  const continuation = read('components/continuity/ContinueCard.jsx');
  const artwork = read('components/dashboard/LessonArtwork.jsx');
  const home = read('components/dashboard/ConnectedStudentHome.jsx');
  const patterns = read('styles/product-primitives.css');
  const styles = studentHomeStyles();
  assert.match(continuation, /<LessonArtwork title=\{title\} \/>/);
  assert.match(artwork, /aria-hidden="true"/);
  assert.match(artwork, /arithmetic/);
  assert.match(home, /<GroupedList>[\s\S]*?<GroupedRow/);
  assert.doesNotMatch(home, /SubjectCover|v-subject-card|v-subject-grid|illustrated/);
  assert.match(patterns, /\.v-grouped-list \{[\s\S]*?container: grouped \/ inline-size;[\s\S]*?overflow: hidden;/);
  assert.match(patterns, /\.v-grouped-row \{[\s\S]*?display: grid;[\s\S]*?min-height: 52px;/);
  assert.match(patterns, /inset-inline: 60px 0;/);
  assert.match(patterns, /@container grouped \(max-width: 20rem\)/);
  assert.match(patterns, /\.visionary-workspace \.v-grouped-list \.v-grouped-row-item > \.v-grouped-row:is\(a, button\):focus-visible \{[\s\S]*?outline-offset: -2px;/);
  assert.match(patterns, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(styles, /@container \(min-width: 40rem\)[\s\S]*?\.v-home-activity-grid \{[\s\S]*?repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.v-home-due \.v-grouped-row\[data-leading="true"\]:has\(\.v-grouped-row-trailing\)[\s\S]*?grid-template-areas:/);
  assert.match(styles, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(styles, /student-(primary|secondary|higher)\.webp/);
  assert.doesNotMatch(styles, /v-subject-cover|v-subject-card|v-home-class-next/);
});

test('student Home bounds classroom reads and keeps its primary action and retries truthful', () => {
  const home = read('components/dashboard/ConnectedStudentHome.jsx');
  const classroom = read('hooks/useClassroomHome.js');
  const patterns = read('styles/product-primitives.css');
  const styles = studentHomeStyles();
  assert.match(home, /detailLimit: 4/);
  assert.match(home, /useSyncExternalStore\(subscribeOnline, isOnline, onlineOnServer\)/);
  assert.match(home, /disabled=\{!online\}/);
  assert.match(classroom, /classes\.data\.items\.slice\(0, detailLimit\)/);
  assert.match(classroom, /staleTime: 30_000/);
  assert.match(patterns, /\.visionary-workspace \{[\s\S]*?--hig-cta: #0071e3;[\s\S]*?--hig-on-cta: #fff;/);
  assert.match(patterns, /@media \(forced-colors: active\) \{[\s\S]*?--hig-cta: ButtonFace;[\s\S]*?--hig-on-cta: ButtonText;/);
  // Quiet Continuation: a compact tinted card with a small original artwork
  // thumbnail, not the old split hero plate with a 36rem poster layout.
  assert.match(styles, /\.v-continue-card \{[\s\S]*?min-height: 104px;[\s\S]*?border-radius: var\(--hig-card-radius, 24px\);[\s\S]*?color-mix\(in srgb, var\(--continue-accent\) 7%, var\(--hig-surface\)\)/);
  assert.match(styles, /\.v-continue-card > \.v-home-lesson-art \{[\s\S]*?inline-size: 72px;[\s\S]*?block-size: 64px;[\s\S]*?border-radius: 14px;/);
  assert.match(styles, /\.v-continue-card > \.v-home-lesson-art \.v-learning-art \{[\s\S]*?transform: none;/);
  assert.match(styles, /:is\(\.v-continue-card, \.v-start-card\) \.v-product-action-primary \{[\s\S]*?min-height: 44px;[\s\S]*?background: var\(--hig-cta\);/);
  assert.match(styles, /\.v-start-card \{[\s\S]*?grid-template-columns: auto minmax\(0, 1fr\) auto;/);
  assert.doesNotMatch(styles, /v-home-priority|v-home-loading-art|clamp\(220px, 30%, 300px\)/);
});
