import test from 'node:test';
import assert from 'node:assert/strict';
import { runLivePlan } from '../src/lib/runLivePlan.js';
import { validLivePlan } from '../src/lib/livePlan.js';
import { conversationInput, liveError, requestLivePlan } from '../src/services/liveConversation.js';

const lesson = { model:'plates', step:2, setting:1, checking:false, part:null };
const home = { pathname:'/dashboard/home', search:'' };
const answer = { action:'answer', reply:'Let’s start with a familiar example.' };
const planned = plan => async () => plan;
const input = { version:1, text:'Hello', area:'home', history:[], locale:'en' };

function setup(options = {}) {
  const controller = new AbortController();
  const routes = [];
  let active = true;
  const scope = {
    signal:controller.signal, accountId:'test-account', workspaceId:'test-workspace',
    locale:'en', location:home, history:[], current:() => active,
    navigate:path => routes.push(path), ...options,
  };
  return { scope, controller, routes, deactivate:() => { active = false; } };
}

test('freeform turns go to the conversation endpoint first, even on an activity with local controls', async () => {
  const text = 'I was wondering, if there were no batteries left, could this still work?';
  const calls = [];
  const { scope, routes } = setup({
    location:{ pathname:'/dashboard/ask', search:'?conversation=local-id' },
    surface:{ locale:'bn', contextKey:'ask:local-id', onTurn:() => calls.push('local') },
  });
  const request = (body, options) => requestLivePlan(body, options, async (url, init) => {
    calls.push({ url, init });
    return Response.json({ version:1, plan:{ ...answer, reply:'  ' + answer.reply + '  ', target:null } });
  });
  const result = await runLivePlan(text, scope, { request, learn:() => calls.push('read'), classes:() => calls.push('classes') });
  assert.deepEqual(result, { text:answer.reply, memory:answer.reply });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls;
  assert.equal(url, '/__visionary/live/turn');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'same-origin');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.redirect, 'error');
  assert.deepEqual(init.headers, { 'Content-Type':'application/json', 'X-Visionary-Account':scope.accountId });
  assert.deepEqual(JSON.parse(init.body), { ...input, area:'ask', locale:'bn', activity:'ask', text });
  assert.deepEqual(routes, []);
});

test('history contains only bounded user text and explicit assistant memory, never displayed records or URLs', () => {
  const history = [
    { from:'You', text:'out of range' },
    { from:'You', text:'  Where was I?  ', memory:'private' },
    { from:'Visionary', text:'private grade', memory:'  Progress checked.  ' },
    { from:'Visionary', text:'private answer' },
    { from:'You', text:'   ' },
    { from:'Visionary', text:'private', memory:'  ' },
    { from:'You', text:'x'.repeat(600) },
    { from:'Visionary', memory:'y'.repeat(600), text:'private' },
    { from:'You', text:'What about now?' },
  ];
  const result = conversationInput(input.text, {
    history, locale:'hi', location:{ pathname:'/dashboard/class/private-class', search:'?submission=private' },
    surface:{ contextKey:'unknown-private', getLesson:() => lesson, profile:'private' },
  });
  assert.deepEqual(result, {
    ...input, area:'classes', locale:'hi', lesson, history:[
      { role:'user', content:'Where was I?' }, { role:'assistant', content:'Progress checked.' },
      { role:'user', content:'x'.repeat(500) }, { role:'assistant', content:'y'.repeat(500) },
      { role:'user', content:'What about now?' },
    ],
  });
  assert.equal(history[6].text.length, 600);
  const large = conversationInput('ক'.repeat(4000), {
    history:Array.from({ length:8 }, (_, i) => ({ from:'You', text:i + 'ক'.repeat(499) })),
    locale:'bn', location:{ pathname:'/dashboard/something-private' },
  });
  assert.equal(large.area, 'home');
  assert.ok(Buffer.byteLength(JSON.stringify(large)) <= 23500);
  assert.ok(large.history.length < 8);
  assert.match(large.history.at(-1).content, /^7/);
});

test('topic and practiceTopic use the authorized curriculum resolver after the model, never its reply as a link', async () => {
  const subject = { id:'test:subject:one', title:'Physics', kind:'subject' };
  const chapter = { id:'test:chapter:two', title:'Electrostatic Potential and Capacitance', kind:'chapter' };
  const book = { id:'test:book:main', title:'Physics text', kind:'book' };
  const outline = new Map([[subject.id, [subject, [book]]], [book.id, [book, [chapter]]], [chapter.id, [chapter, []]]]);
  for (const action of ['topic', 'practiceTopic']) {
    const calls = [];
    const { scope, routes } = setup({ curriculum:{
      async overview(uid, workspace, signal) {
        calls.push(['overview', uid, workspace, signal]);
        return { status:'ready', subjects:[subject] };
      },
      async node(uid, workspace, id, signal) {
        calls.push(['node', uid, workspace, signal, id]);
        const [node, children] = outline.get(id);
        return { status:'ready', node, children, trail:[subject, book, chapter].slice(0, [subject, book, chapter].indexOf(node) + 1) };
      },
    } });
    const result = await runLivePlan('Could we use the thing we just discussed?', scope, {
      request:async body => {
        calls.push(['plan', body]);
        return { action, target:'capacitance', reply:'https://example.invalid' };
      },
    });
    assert.deepEqual(calls[0], ['plan', { ...input, text:'Could we use the thing we just discussed?' }]);
    assert.deepEqual(calls[1], ['overview', scope.accountId, scope.workspaceId, scope.signal]);
    assert.ok(calls.slice(2).every(([, uid, workspace, signal, id]) =>
      uid === scope.accountId && workspace === scope.workspaceId && signal === scope.signal && outline.has(id)));
    assert.equal(routes.length, 1);
    const [path, query] = routes[0].split('?');
    assert.equal(path, action === 'topic' ? '/dashboard/learn' : '/dashboard/practice');
    const params = new URLSearchParams(query);
    assert.equal(params.get(action === 'topic' ? 'node' : 'curriculum'), chapter.id);
    assert.equal(params.get('explore'), '1');
    assert.match(result.text, /Electrostatic Potential and Capacitance/);
    assert.doesNotMatch(result.memory, /Electrostatic|https/);
  }
});

test('Learn, Ask, Practice and Build keep the same lesson and controls locally without leaking arbitrary URL fields', async () => {
  const node = 'test:chapter:two';
  const state = { explore:'1', frame:'2', setting:'1', teach:'bn', check:'1', transcript:'1' };
  const { scope, routes } = setup({ location:{
    pathname:'/dashboard/learn', search:'?' + new URLSearchParams({ node, ...state, draft:'private', score:'private' }),
  } });
  for (const target of ['ask', 'practice', 'build', 'learn']) {
    let sent;
    const result = await runLivePlan('Let’s use it there.', scope, { request:async body => {
      sent = body;
      return { action:'navigate', target, reply:'Opening ' + target };
    } });
    assert.equal(result.text, 'Opening ' + target);
    assert.doesNotMatch(JSON.stringify(sent), /test:chapter|draft|score|private/);
    const [pathname, search] = routes.at(-1).split('?');
    assert.equal(pathname, '/dashboard/' + target);
    assert.deepEqual(Object.fromEntries(new URLSearchParams(search)), { [target === 'learn' ? 'node' : 'curriculum']:node, ...state });
    scope.location = { pathname, search:'?' + search };
  }
  assert.equal(routes.length, 4);
  await runLivePlan('Home', scope, { request:planned({ ...answer, action:'navigate', target:'home' }) });
  assert.equal(routes.at(-1), '/dashboard/home');
});

test('untrusted plans cannot supply paths, extra commands, arbitrary writes or unavailable surface actions', async () => {
  const { scope, routes } = setup();
  const calls = [];
  const blocked = [
    ...['https://example.invalid', '/dashboard/home', '../home', 'learn?node=private', 'home#x', 'unknown']
      .map(target => ({ action:'navigate', target })),
    { action:'topic', target:'../../private' }, { action:'practiceTopic', target:'x&score=1' },
    { action:'topic', target:'x'.repeat(121) }, { action:'navigate', target:'learn', command:'submit' },
    { action:'openDue', target:'assignment-id' }, { action:'delete' }, { action:'execute', target:'save' },
    { action:'play' }, { action:'activity' }, { action:'answer', reply:' ' }, { action:'answer', reply:'a'.repeat(1601) },
  ];
  for (const partial of blocked) {
    const plan = { ...answer, ...partial };
    assert.equal(validLivePlan(plan, input), false);
    const result = await runLivePlan('Please help', scope, {
      request:planned(plan), learn:() => calls.push('learn'), classes:() => calls.push('class'),
    });
    assert.deepEqual(result, { text:liveError('unavailable', 'en') });
  }
  for (const target of [-1, 64, 2.5, '1', null]) {
    assert.equal(validLivePlan({ ...answer, action:'move', target }, { ...input, lesson }), false);
  }
  assert.deepEqual(routes, []);
  assert.deepEqual(calls, []);
});

test('classwork and progress use private readers and only send neutral memory into the next turn', async () => {
  for (const action of ['due', 'feedback', 'classes', 'openDue', 'openFeedback', 'progress', 'resume', 'choose', 'subjects', 'where']) {
    const { scope } = setup();
    const calls = [];
    const local = 'private result for a synthetic record';
    const result = await runLivePlan('Please check that for me', scope, {
      request:planned({ ...answer, action }),
      classes:async (kind, context) => { calls.push(['classes', kind, context.accountId]); return local; },
      learn:async (intent, context) => { calls.push(['learn', intent.kind, context.accountId]); return local; },
    });
    assert.equal(result.text, local);
    const reader = ['due', 'feedback', 'classes', 'openDue', 'openFeedback'].includes(action) ? 'classes' : 'learn';
    assert.deepEqual(calls, [[reader, action, scope.accountId]]);
    const next = conversationInput('Thanks', { ...scope, history:[{ from:'Visionary', ...result }] });
    assert.equal(next.history.length, 1);
    assert.doesNotMatch(JSON.stringify(next), /synthetic|private result|test-account/);
  }
});

test('activity turns and lesson plans dispatch only to the selected surface and never store private checks', async () => {
  const calls = [];
  const { scope } = setup({ spoken:true, surface:{
    contextKey:'practice:test-id',
    onTurn:async (text, details) => { calls.push(['activity', text, details]); return 'local work'; },
  } });
  const text = 'Here is my idea.';
  const activity = await runLivePlan(text, scope, { request:planned({ ...answer, action:'activity' }) });
  assert.equal(activity.text, 'local work');
  assert.doesNotMatch(activity.memory, /local work/);
  const details = { text, spoken:true, signal:scope.signal, history:scope.history };
  assert.deepEqual(calls.shift(), ['activity', text, details]);
  scope.surface = {
    getLesson:() => ({ ...lesson }),
    onPlan:async (plan, info) => { calls.push(['lesson', plan, info]); return 'local check'; },
  };
  for (const partial of [{ action:'compare', target:2 }, { action:'assess' }, { action:'quiz' }, { action:'answer' }]) {
    const plan = { ...answer, ...partial };
    const result = await runLivePlan(text, scope, { request:planned(plan) });
    assert.deepEqual(calls.shift(), ['lesson', plan, details]);
    assert.equal(result.text, 'local check');
    if (['quiz', 'assess'].includes(plan.action)) assert.doesNotMatch(result.memory, /local check|familiar/);
  }
});

test('changed scene blocks both lesson controls and navigation until a new turn', async () => {
  for (const partial of [{ action:'move', target:3 }, { action:'navigate', target:'practice' }]) {
    let scene = lesson;
    let executed = false;
    const { scope, routes } = setup({ surface:{
      locale:'hi', getLesson:() => ({ ...scene }), onPlan:() => { executed = true; },
    } });
    const result = await runLivePlan('Try that one.', scope, { request:async () => {
      scene = { ...scene, setting:2 };
      return { ...answer, ...partial };
    } });
    assert.deepEqual(result, { text:liveError('scene', 'hi') });
    assert.equal(executed, false);
    assert.deepEqual(routes, []);
  }
});

test('stale or cancelled requests never execute a plan, speak or navigate', async () => {
  for (const when of ['before', 'during', 'failure']) {
    for (const kind of ['abort', 'stale']) {
      const { scope, controller, routes, deactivate } = setup();
      const cancel = kind === 'abort' ? () => controller.abort() : deactivate;
      if (when === 'before') cancel();
      let requests = 0;
      const result = await runLivePlan('Open it.', scope, { request:async () => {
        requests++;
        cancel();
        if (when === 'failure') throw new Error('private transport error');
        return { ...answer, action:'navigate', target:'learn' };
      } });
      assert.equal(result, null);
      assert.equal(requests, when === 'before' ? 0 : 1);
      assert.deepEqual(routes, []);
    }
  }
});

test('late local results are suppressed after cancellation or a changed workspace', async () => {
  for (const kind of ['abort', 'stale']) {
    const { scope, controller, deactivate } = setup();
    const result = await runLivePlan('What is due?', scope, {
      request:planned({ ...answer, action:'due' }),
      classes:async () => {
        if (kind === 'abort') controller.abort();
        else deactivate();
        return 'private result';
      },
    });
    assert.equal(result, null);
  }
});

test('client checks abort before sending and after receiving the body', async () => {
  for (const when of ['before', 'response', 'body']) {
    const { scope, controller } = setup();
    if (when === 'before') controller.abort();
    let calls = 0;
    let parsed = false;
    await assert.rejects(requestLivePlan(input, scope, async (_, init) => {
      calls++;
      if (when === 'response') controller.abort();
      return { status:200, ok:true, headers:new Headers({ 'content-type':'application/json' }), json:async () => {
        parsed = true;
        controller.abort();
        assert.equal(init.signal.aborted, true);
        return { version:1, plan:answer };
      } };
    }), { name:'AbortError' });
    assert.equal(calls, when === 'before' ? 0 : 1);
    assert.equal(parsed, when === 'body');
  }
});

test('status errors, non-JSON, malformed plans and transport failures produce localized safe replies', async () => {
  const { scope, routes } = setup({ locale:'bn' });
  const cases = [
    [429, { period:'daily' }, 'daily'], [429, { period:'minute' }, 'minute'],
    ...[401, 403, 409].map(status => [status, { detail:'private' }, 'account']),
    [500, { version:1, plan:answer }, 'unavailable'], [200, { version:2, plan:answer }, 'unavailable'],
    [200, { version:1, plan:{ ...answer, action:'navigate', target:'https://example.invalid' } }, 'unavailable'],
    [200, 'private HTML', 'unavailable'],
  ];
  for (const [status, body, error] of cases) {
    const request = (data, options) => requestLivePlan(data, options, async () =>
      typeof body === 'string' ? new Response(body, { status }) : Response.json(body, { status }));
    assert.deepEqual(await request(input, scope), { error });
    const result = await runLivePlan('Hello', scope, { request });
    assert.deepEqual(result, { text:liveError(error, 'bn') });
    assert.match(result.text, /\p{Script=Bengali}/u);
    assert.doesNotMatch(result.text, /private/);
  }
  const result = await runLivePlan('Hello', scope, { request:async () => { throw new Error('private failure'); } });
  assert.deepEqual(result, { text:liveError('unavailable', 'bn') });
  assert.deepEqual(routes, []);
});

test('the verified provider label travels with the answer, outside the executable plan', async () => {
  for (const source of ['local', 'kimi', 'unexpected']) {
    const {scope} = setup();
    const request = (payload, options) => requestLivePlan(payload, options,
      async () => Response.json({version:1, source, plan:answer}));
    const result = await runLivePlan('Can you explain?', scope, {request});
    assert.equal(result.text, answer.reply);
    assert.equal(result.source, source === 'unexpected' ? undefined : source);
  }
});
