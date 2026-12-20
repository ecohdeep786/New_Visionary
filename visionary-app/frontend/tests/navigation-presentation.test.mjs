import test from 'node:test';
import assert from 'node:assert/strict';
import {presentNavigation,navigationPathMatches} from '../src/lib/navigationPresentation.js';
import {needsAssetReload, recoverRouteAssets} from '../src/lib/assetRecovery.js';

const primary=['home','learn','ask','practice','build'].map(key=>({key,to:`/dashboard/${key}`}));
const secondary=['classes','progress','privacy'].map(key=>({key,to:`/dashboard/${key}`}));
test('emerging-reader navigation keeps every route reachable without mutating the role list',()=>{
  const before=structuredClone({primary,secondary});
  const result=presentNavigation('student','foundational',primary,secondary);
  assert.deepEqual(result.primary.map(item=>item.key),['home','learn','ask']);
  assert.deepEqual(result.secondary.map(item=>item.key),['practice','build','classes','progress','privacy']);
  assert.deepEqual({primary,secondary},before);
  assert.equal(new Set([...result.primary,...result.secondary].map(item=>item.to)).size,8);
});
test('the full role navigation remains for other stages and roles',()=>{
  for(const role of ['student','teacher','parent','professional','organization'])for(const tier of ['higher','secondary','developing',...(role==='student'?[]:['foundational'])]){
    const result=presentNavigation(role,tier,primary,secondary);
    assert.deepEqual(result.primary,primary);assert.deepEqual(result.secondary,secondary);
  }
});
test('More identifies a secondary destination without highlighting an unknown route',()=>{
  // Phase 0 shell: the default phone bar holds all five primary destinations,
  // so Build is visible for higher tiers and only the foundational tier displaces it.
  const higher=presentNavigation('student','higher',primary,secondary);
  assert.deepEqual(higher.mobile.map(item=>item.key),['home','learn','ask','practice','build']);
  assert.equal(presentNavigation('student','higher',primary,secondary,'/dashboard/build').mobileMoreActive,false);
  for(const tier of ['higher','foundational']){
    assert.equal(presentNavigation('student',tier,primary,secondary,'/dashboard/privacy').mobileMoreActive,true);
    assert.equal(presentNavigation('student',tier,primary,secondary,'/dashboard/home').mobileMoreActive,false);
    assert.equal(presentNavigation('student',tier,primary,secondary,'/dashboard/unknown').mobileMoreActive,false);
  }
  assert.equal(presentNavigation('student','foundational',primary,secondary,'/dashboard/build').mobileMoreActive,true);
});
test('stale CSS or lazy import failures need a document reload; ordinary failures keep normal recovery',()=>{
  for(const message of ['Unable to preload CSS for /assets/old.css','Failed to fetch dynamically imported module: /assets/old.js','Importing a module script failed.','Loading chunk 19 failed.'])assert.equal(needsAssetReload(Error(message)),true);
  for(const error of [undefined,Error('Storage quota exceeded'),Error('Permission required'),Error('Network request failed')])assert.equal(needsAssetReload(error),false);
});
test('large text navigation keeps every destination reachable and marks More for a displaced primary page',()=>{
  const result=presentNavigation('teacher','higher',primary,secondary,'/dashboard/ask',2);
  assert.deepEqual(result.mobile.map(item=>item.key),['home','learn']);
  assert.equal(result.mobileMoreActive,true);
  assert.deepEqual(result.primary,primary);
  assert.deepEqual(result.secondary,secondary);
  assert.equal(presentNavigation('teacher','higher',primary,secondary,'/dashboard/missing',2).mobileMoreActive,false);
});
test('nested destinations keep the active parent or More without matching similar route names',()=>{
  assert.equal(navigationPathMatches('/dashboard/learn','/dashboard/learn/topic'),true);
  assert.equal(navigationPathMatches('/dashboard/learn','/dashboard/learners'),false);
  assert.equal(navigationPathMatches('/dashboard/classes', '/dashboard/class/physics'), true);
  assert.equal(navigationPathMatches('/dashboard/classes', '/dashboard/classroom'), false);
});

test('a class highlights its directory or More according to the visible role links', () => {
  const home = { key: 'home', to: '/dashboard/home' };
  const classes = { key: 'classes', to: '/dashboard/classes' };
  const path = '/dashboard/class/physics';
  assert.equal(presentNavigation('teacher', 'higher', [home, classes], [], path).mobileMoreActive, false);
  assert.equal(presentNavigation('student', 'higher', [home], [classes], path).mobileMoreActive, true);
  assert.equal(presentNavigation('student','higher',primary,secondary,'/dashboard/learn/topic').mobileMoreActive,false);
  assert.equal(presentNavigation('student','higher',primary,secondary,'/dashboard/progress/detail').railMoreActive,true);
  assert.equal(presentNavigation('student','higher',primary,secondary,'/dashboard/progress/detail').mobileMoreActive,true);
  assert.equal(presentNavigation('student','higher',primary,secondary,'/dashboard/build/project').railMoreActive,false);
  assert.equal(presentNavigation('student','foundational',primary,secondary,'/dashboard/build/project').railMoreActive,true);
  assert.equal(presentNavigation('student','higher',primary,secondary,'/dashboard/unknown').railMoreActive,false);
});

test('route recovery retries the exact URL once and preserves router state', () => {
  const failure = Error('Failed to fetch dynamically imported module: /assets/app.js');
  const href = 'https://visionary.example/dashboard/classes?class=demo#work';
  let reloads = 0;
  const browser = {
    navigator: { onLine: true },
    history: { state: { idx: 2 }, replaceState(state) { this.state = state; } },
    location: { href, reload() { reloads += 1; } },
  };
  assert.equal(recoverRouteAssets(Error('Permission required'), browser), false);
  browser.navigator.onLine = false;
  assert.equal(recoverRouteAssets(failure, browser), false);
  browser.navigator.onLine = true;
  assert.equal(recoverRouteAssets(failure, browser), true);
  assert.deepEqual(browser.history.state, { idx: 2, visionaryAssetRetry: href });
  assert.equal(recoverRouteAssets(failure, browser), false);
  assert.equal(reloads, 1);
});
