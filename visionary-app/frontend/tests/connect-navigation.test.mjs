import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connectActivity, adjacentApp } from '../src/lib/connectNavigation.js';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';

const navigation = ['home', 'learn', 'classes', 'practice'].map(key => ({ to: '/dashboard/' + key, label: key }));

test('Connect returns to permitted learning and review views without forwarding unrelated inputs', () => {
  const resolve = (pathname, search = '') => connectActivity(navigation, { pathname, search });
  assert.equal(resolve('/dashboard/learn', '?node=class9:algebra&code=123456#ignore&token=private').to, '/dashboard/learn?node=class9%3Aalgebra');
  assert.equal(resolve('/dashboard/learn', '?session=lesson-42&step=practice&ask=private').to, '/dashboard/learn?session=lesson-42&step=practice');
  assert.deepEqual(resolve('/dashboard/class/class-1', '?tab=review&submission=sub-2&assignment=act-9&q=secret'), {
    label: 'classes', to: '/dashboard/class/class-1?tab=review&submission=sub-2&assignment=act-9',
  });
  for (const path of ['/dashboard/prepare', '/dashboard/practice2', '/dashboard/learn/../privacy', '//example.test/', 'https://example.test/']) {
    assert.equal(resolve(path), null);
  }
});

test('Returning from an app restores the selected lesson, conversation, project or class review', () => {
  const pages = [...navigation, { to: '/dashboard/ask' }, { to: '/dashboard/build' }];
  const restore = (route, query) => connectActivity(pages, { pathname: '/dashboard/' + route, search: query }).to;
  for (const [route, query] of [
    ['ask', 'curriculum=b1%3Achapter%3A2&explore=1&setting=2&teach=hi&check=1'],
    ['ask', 'conversation=c-2&before=42'],
    ['ask', 'learning=session-3'],
    ['build', 'curriculum=algebra&notes=1'],
    ['build', 'artifact=p-9&activity=practice&revision=2&run=run-1&review=v-1'],
    ['classes', 'view=review&class=c-1&reviewed=1'],
  ]) {
    assert.equal(restore(route, query), '/dashboard/' + route + '?' + query);
  }
  assert.equal(restore('build', 'notes=private&teach=bn&conversation=unrelated'), '/dashboard/build');
  assert.equal(restore('ask', 'explore=1&setting=19&check=secret&teach=url&curriculum=a&curriculum=b'), '/dashboard/ask?explore=1');
});

test('The Connect grid follows visible rows and horizontal reading direction', () => {
  for (let i = 0; i < 12; i++) {
    assert.equal(adjacentApp(i, 'ArrowDown', 12), i < 9 ? i + 3 : null);
    assert.equal(adjacentApp(i, 'ArrowUp', 12), i >= 3 ? i - 3 : null);
    assert.equal(adjacentApp(i, 'ArrowLeft', 12), i > 0 ? i - 1 : null);
    assert.equal(adjacentApp(i, 'ArrowRight', 12, true), adjacentApp(i, 'ArrowLeft', 12));
    assert.equal(adjacentApp(i, 'Escape', 12), null);
  }
});

test('Every enabled app has a localized purpose and a unique route', () => {
  const source = readFileSync(new URL('../src/components/dashboard/WorkspaceAppLauncher.jsx', import.meta.url), 'utf8');
  const rows = [...source.matchAll(/description: '([^']+)', to: '([^']+)', available: true/g)];
  assert.equal(rows.length, 12);
  assert.equal(new Set(rows.map(row => row[2])).size, 12);
  for (const key of [...rows.map(row => row[1]), 'App guide', 'App grid', 'Recent files', 'Back to {page}']) {
    assert.match(workspaceAppsCopy('hi')(key), /\p{Script=Devanagari}/u);
    assert.match(workspaceAppsCopy('bn')(key), /\p{Script=Bengali}/u);
  }
});

test('The seven native editors use server permissions and preserve pending work on navigation', () => {
  const source = name => readFileSync(new URL('../src/' + name + '.jsx', import.meta.url), 'utf8');
  const shared = source('components/dashboard/WorkspaceAppsShared');
  assert.ok(shared.includes("capabilities?.edit === false ? 'Viewing' : 'Saved'"));
  assert.ok(shared.includes('onShare && capabilities?.share === true'));
  assert.ok(shared.includes("window.addEventListener('beforeunload', warn)"));
  assert.ok(shared.includes("!pending && blocker.state === 'blocked'"));
  const documents = source('pages/dashboard/WorkspaceDocuments');
  assert.ok(documents.includes('const verified = query.isFetchedAfterMount && query.isSuccess ? query.data : null'));
  assert.ok(documents.includes('const dataCapabilities = verified?.capabilities || offlineSnapshot?.capabilities || {}'));
  assert.ok(documents.includes('capabilities: { edit: true, history: false }'));
  assert.ok(documents.includes('const canShare = verified?.capabilities?.share === true'));
  assert.ok(documents.includes('const canHistory = canEdit && verified?.capabilities?.history === true'));
  assert.ok(documents.includes('<EditorHeader capabilities={dataCapabilities}'));
  assert.ok(documents.includes("panel === 'history' && canHistory ? <VersionHistoryPanel canRestore={dataCapabilities.edit === true}"));
  for (const app of ['Sheets', 'Canvas', 'Projects']) {
    const page = source('pages/dashboard/Workspace' + app);
    assert.ok(page.includes('<EditorHeader capabilities={query.data.capabilities}'), app);
    assert.ok(page.includes('<VersionHistoryPanel canRestore={query.data.capabilities?.edit === true}'), app);
  }
  assert.ok(source('pages/dashboard/WorkspaceSlides').includes('<VersionHistoryPanel'));
  assert.ok(source('pages/dashboard/WorkspaceNotes').includes('VersionHistoryDialog'));
  assert.ok(source('pages/dashboard/WorkspaceForms').includes("client.appCreate('forms'"));
});
