import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as el } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { screenServer, screenRoot, findElement } from './helpers/reactScreen.mjs';

test('Home resumes a confirmed reading once, with a scoped lesson only for a matching edition', async t => {
  const server = await screenServer({
    'hooks/usePracticeQueue.js': 'export const usePracticeQueue = () => ({ due: [] });',
    'hooks/useClassroomHome.js': 'export const useClassroomHome = () => ({ classes: { isPending: true }, rows: [], more: true });',
    'hooks/useCurriculumProgress.js': 'export const queries = {}; export const useCurriculumOutline = () => queries.outline; export const useCurriculumProgress = () => queries.place;',
    'hooks/useSubjectProgress.js': "export const useSubjectProgress = () => ({ positions: new Map([['physics',{value:2,max:14}]]) });",
    'hooks/useCareerAction.js': 'export const useCareerAction = () => ({});',
    'hooks/useHomeActivity.js': 'export const useHomeActivity = () => ({});',
    'hooks/ConnectedWorkspaceProvider.jsx': 'export const useConnectedWorkspace = () => ({ workspaces: [] });',
    'hooks/useWorkspace.js': 'export const useWorkspace = () => ({});',
    'lib/AuthContext.jsx': 'export const useAuth = () => ({});',
    'components/dashboard/HomeWorkspace.jsx': 'export const HomeUpdates = () => null; export const HomeSearch = () => null;',
    'api/firebase/authAdapter.js': 'export const firebaseAuth = {};',
  });
  t.after(() => server.close());
  const { default: Home } = await server.ssrLoadModule('/src/components/student/StudentHome.jsx');
  const { queries } = await server.ssrLoadModule('/src/hooks/useCurriculumProgress.js');
  await server.ssrLoadModule('/src/lib/chapterExamples.js');
  const scope = { uid:'reader', workspaceId:'mine' };
  const subject = { id:'physics',title:'Physics',chapterCount:14,source:{medium:'en'} };
  const chapter = { id:'physics:chapter:2',title:'Electrostatic Potential and Capacitance' };
  const reading = { nodeId:chapter.id,title:chapter.title,kind:'chapter',updatedAt:'2026-11-09T00:00:00Z',
    trail:[subject,{id:'book',title:'Part I'},chapter] };
  const previous = { nodeId:'physics:chapter:1',title:'Electric Charges and Fields' };
  queries.outline = { isSuccess:true, data:{ ...scope,status:'ready',release:{manifestDigest:'edition'},subjects:[subject] } };
  queries.place = { isSuccess:true, data:{ ...scope,progress:reading,previous:[previous] } };
  const props = { account:{id:scope.uid},active:{id:scope.workspaceId},locale:'en',recommendation:{disabled:true} };
  const wrap = page => el(StaticRouter,{location:'/dashboard/home'},page);
  const render = () => renderToStaticMarkup(wrap(el(Home,props)));
  const html = render();
  assert.match(html,/Continue learning/);
  assert.match(html,/Chapter 2 of 14/);
  assert.match(html,/href="\/dashboard\/learn\?node=physics%3Achapter%3A2"/);
  assert.equal(html.split(chapter.title).length-1,1);
  assert.ok(html.includes(previous.title));
  assert.match(html, /<details class="home-collection"><summary>[\s\S]*?Recent learning/);
  assert.doesNotMatch(html, /<details class="home-collection" open/);
  assert.match(html, /aria-describedby="home-next-step home-next-step-context"/);
  assert.doesNotMatch(html,/Due next|Open each class/);
  assert.ok(html.indexOf('Continue learning') < html.indexOf('Your subjects'));

  const root = screenRoot(t);
  let hero;
  function Capture() {
    const page = Home(props);
    const saved = findElement(page,child=>child.props?.reading === reading && child.props?.edition);
    hero = saved.type(saved.props);
    return null;
  }
  async function load(state) {
    window.localStorage = { getItem:key=>key==='visionary.study.2.["reader","mine","physics:chapter:2"]' ? JSON.stringify(state) : null };
    await act(async () => root.render(wrap(el(Capture,{key:JSON.stringify(state)}))));
    await act(async () => { await new Promise(resolve=>setImmediate(resolve)); });
    return renderToStaticMarkup(wrap(hero));
  }
  const scene = {model:'plates',step:2,version:'edition',locale:'hi'};
  const restored = await load(scene);
  assert.match(restored,/Step 3 of 5/);
  assert.equal(restored.match(/<a\s/g)?.length, 1, 'the image and headline share a single keyboard action');
  assert.equal(hero.props.model,'plates');
  assert.equal(hero.props.setting, 1, 'the still matches the saved teaching frame');
  assert.match(restored,/class="sp-reading-preview" aria-hidden="true"/);
  assert.match(restored,/explore=1&amp;frame=2&amp;teach=hi/);
  for (const invalid of [{version:'different'},{model:'trolley'},{step:5}]) {
    assert.doesNotMatch(await load({...scene,...invalid}),/explore=1|Step 3 of 5/);
    assert.equal(hero.props.model, undefined, 'avoid a model from a different edition or chapter');
  }
  queries.place.isPaused = true;
  assert.doesNotMatch(render(),/Continue learning/);
  assert.match(render(), /<details class="home-collection" open/, 'stale reading recovery stays visible');
  queries.place = { data:queries.place.data,isError:true,error:{status:403} };
  assert.doesNotMatch(render(),/Continue learning|Capacitance|Electric Charges and Fields/);
  queries.place = { isSuccess:true,data:{...scope,progress:null,previous:[]} };
  assert.doesNotMatch(render(),/Continue learning|Recent learning/);
});
