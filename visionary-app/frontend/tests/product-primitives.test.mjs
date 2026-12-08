import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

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
  assert.match(state, /role=\{live\}/);
  assert.match(state, /v-product-state-actions/);
});

test('the internal system preserves product typography and neutral semantic selections', () => {
  const tokens = read('styles/tokens.css');
  const workspace = read('components/dashboard/workspace-design.css');
  assert.match(tokens, /--font-public: 'Google Sans Flex', sans-serif/);
  assert.match(tokens, /--font-product: 'Google Sans', sans-serif/);
  assert.match(workspace, /--v-soft: #f5f5f7/);
  assert.match(workspace, /--v-selection: #e8e8ed/);
  assert.match(workspace, /--v-canvas: #000/);
  assert.doesNotMatch(workspace, /--v-soft: #edf3ff|--v-soft: #25354f/);
});

test('student surfaces remove duplicate chrome without removing real actions', () => {
  const home = read('components/dashboard/ConnectedStudentHome.jsx');
  const curriculum = read('components/dashboard/PersonalCurriculum.jsx');
  const guide = read('pages/dashboard/AccountGuide.jsx');
  const guideConversations = read('components/dashboard/GuideConversations.jsx');
  assert.match(home, /variant="plain" className="v-student-stats"/);
  assert.match(home, /grid gap-3 sm:grid-cols-2/);
  assert.doesNotMatch(home, /Pick up your saved lesson|Browse your subjects and example lessons/);
  assert.match(curriculum, /const title = isRoot \? t\('Subjects'\) : selected\.title/);
  assert.match(curriculum, /\{!isRoot && <nav className="pc-trail"/);
  assert.match(guide, /unavailableCopy=\{messages.guide\}/);
  assert.match(guideConversations, /role="status"/);
  assert.match(guideConversations, /disabled \? unavailableCopy/);
  assert.doesNotMatch(guide, /guide-composer|guide-example-card/);
  assert.match(guide, /className="guide-context-card"/);
});
