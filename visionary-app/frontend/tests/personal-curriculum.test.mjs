import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPersonalCurriculum} from '../src/services/personalCurriculum.js';

const source = {provider: 'CBSE', officialUrl: 'https://cbseacademic.nic.in/source.pdf', kind: 'syllabus', version: '2026-27', medium: 'en', verifiedOn: '2026-12-02', sha256: 'a'.repeat(64)};
const selection = {kind: 'school', board: 'CBSE', classLevel: 'Class 9', medium: 'en', subjectInterests: ['Science']};
const release = {id: 'cbse-class9-2026-27-en', academicYear: '2026-27', revision: 1, medium: 'en', manifestDigest: 'b'.repeat(64)};
const subject = {id: 'cbse-class9-2026-27-en:subject:science', kind: 'subject', title: 'Science', bookCount: 1, chapterCount: 12, preferred: true, source};
const book = {id: 'cbse-class9-2026-27-en:subject:science:book:ncert', kind: 'book', title: 'Science-Textbook for class IX-NCERT Publication', childCount: 12};
const chapter = {id: 'cbse-class9-2026-27-en:subject:science:book:ncert:chapter:cell', kind: 'chapter', title: 'Cell', childCount: 6};

function fixture(path, options = {}) {
  const calls = [];
  const transport = async (url, opts = {}) => {
    opts.beforeSend?.();
    calls.push([url, opts]);
    if (url === '/auth/me?passive=1') return {id: 'u1'};
    if (url.startsWith('/account/learning/curriculum/preparation')) return options.preparation || {version: 1, uid: 'u1', workspaceId: 'personal', status: 'preparing', selection, preparation: {status: 'open', requestedAt: '2026-12-02T00:00:00.000Z'}};
    if (url.startsWith('/account/learning/curriculum/node')) return {
      version: 1, uid: 'u1', workspaceId: 'personal', status: 'ready', selection, release, source,
      trail: [subject, book], node: book, children: [chapter], ...(options.invalidChildren ? {children: [subject]} : {}), ...(options.node || {}),
    };
    if (url === '/account/learning/curriculum/progress' && opts.method === 'POST') {
      return { ...(options.committed ?? options.progress), commandId: opts.body.commandId, replayed: false,
        revision: opts.body.expectedRevision + 1, committedAt: '2026-12-04T10:00:00.000Z' };
    }
    if (url.startsWith('/account/learning/curriculum/progress')) return options.progress === undefined ? {version: 1, uid: 'u1', workspaceId: 'personal', progress: null} : options.progress;
    if (url.startsWith('/account/learning/curriculum')) return options.overview || {
      version: 1, uid: 'u1', workspaceId: 'personal', status: 'ready', selection, release,
      subjects: [subject, {...subject, id: 'cbse-class9-2026-27-en:subject:mathematics', title: 'Mathematics', chapterCount: 15, preferred: false}],
    };
    throw new Error(`Unexpected request ${url}`);
  };
  return {calls, transport};
}

test('a paired lesson read has one fresh timeout retry within the original deadline', async t => {
  const { readLessonOutline } = await import('../src/services/personalCurriculum.js');
  const timeout = new DOMException('Stalled', 'TimeoutError');
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const limits = [], signals = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    limits.push(ms);
    return new AbortController().signal;
  });
  const opts = { beforeSend() {}, accountId: 'student', signal: new AbortController().signal };
  const read = () => readLessonOutline((url, options) => {
    assert.equal(url, '/node');
    assert.equal(options.accountId, 'student');
    signals.push(options.signal);
    if (signals.length === 1) { clock += 12100; throw timeout; }
    return 'fresh';
  }, '/node', opts, true);
  assert.equal(await read(), 'fresh');
  assert.notEqual(signals[0], signals[1]);
  assert.deepEqual(limits, [12000, 7900]);
  let attempts = 0;
  await assert.rejects(readLessonOutline(() => { attempts++; clock += 20000; throw timeout; }, '/node', opts, true), timeout);
  assert.equal(attempts, 1);
});

test('lesson checks stop on denial, cancellation, identity changes or a second timeout', async () => {
  const { readLessonOutline } = await import('../src/services/personalCurriculum.js');
  const timeout = new DOMException('Stalled', 'TimeoutError');
  for (const [error, paired, expected] of [[timeout, false, 1], [timeout, true, 2],
    [Error('Invalid response'), true, 1], ...[401, 403, 404, 409, 503].map(status =>
      [Object.assign(Error('Refused'), { status }), true, 1])]) {
    let calls = 0;
    await assert.rejects(readLessonOutline(() => { calls++; throw error; }, '/node',
      { beforeSend() {} }, paired), e => e === error);
    assert.equal(calls, expected);
  }
  for (const switchAccount of [true, false]) {
    const controller = new AbortController();
    let calls = 0;
    await assert.rejects(readLessonOutline(() => {
      calls++;
      if (!switchAccount) controller.abort();
      throw timeout;
    }, '/node', { signal: controller.signal, beforeSend() { if (switchAccount && calls) throw Error('Account changed'); } },
    true), switchAccount ? /Account changed/ : /abort/i);
    assert.equal(calls, 1);
  }
});

test('overview uses only account/workspace context and returns verified official subjects', async () => {
  const {calls, transport} = fixture();
  const client = createPersonalCurriculum(() => 'u1', transport);
  const result = await client.overview('u1', 'personal');
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.subjects.map(row => [row.title, row.preferred]), [['Science', true], ['Mathematics', false]]);
  const endpoint = calls.map(([url]) => url).find(url => url.startsWith('/account/learning/curriculum?'));
  assert.equal(endpoint, '/account/learning/curriculum?workspaceId=personal');
  assert.equal(endpoint.includes('board'), false);
  assert.equal(endpoint.includes('classLevel'), false);
});

test('a released curriculum must match the selected medium at every entry point', async () => {
  const mismatch = { ...release, medium: 'bn' };
  const ready = { version: 1, uid: 'u1', workspaceId: 'personal', status: 'ready', selection, release: mismatch };
  const { transport } = fixture('overview', {
    overview: { ...ready, subjects: [{ ...subject, source: { ...source, medium: 'bn' } }] },
    node: { ...ready, source: { ...source, medium: 'bn' } }, preparation: ready,
  });
  const client = createPersonalCurriculum(() => 'u1', transport);
  await assert.rejects(client.overview('u1', 'personal'), /could not be verified/);
  await assert.rejects(client.node('u1', 'personal', book.id), /could not be verified/);
  await assert.rejects(client.prepare('u1', 'personal'), /could not be verified/);
});

test('a single source in another medium cannot be displayed under a verified release', async () => {
  const wrong = { ...source, medium: 'hi' };
  const { transport } = fixture('overview', {
    overview: { version: 1, uid: 'u1', workspaceId: 'personal', status: 'ready', selection, release,
      subjects: [subject, { ...subject, id: 'second', source: wrong }] },
    node: { source: wrong },
  });
  const client = createPersonalCurriculum(() => 'u1', transport);
  await assert.rejects(client.overview('u1', 'personal'), /could not be verified/);
  await assert.rejects(client.node('u1', 'personal', book.id), /could not be verified/);
});

test('preparing responses contain no fake chapter hierarchy', async () => {
  const {transport} = fixture('overview', {overview: {version: 1, uid: 'u1', workspaceId: 'personal', status: 'preparing', selection, preparation: {status: 'not_requested'}, subjects: []}});
  const client = createPersonalCurriculum(() => 'u1', transport);
  const result = await client.overview('u1', 'personal');
  assert.equal(result.status, 'preparing'); assert.deepEqual(result.subjects, []);
  assert.equal(Object.hasOwn(result, 'chapters'), false);
});

test('an overview cannot advertise an unpublished, empty or incorrectly typed subject shelf', async () => {
  for (const fields of [
    { status: 'ready', subjects: [] },
    { status: 'ready', subjects: [{ ...subject, kind: 'topic' }] },
    { status: 'not_applicable', subjects: [subject] },
  ]) {
    const { transport } = fixture('overview', { overview: { version: 1, uid: 'u1', workspaceId: 'personal', release, selection, ...fields } });
    await assert.rejects(createPersonalCurriculum(() => 'u1', transport).overview('u1', 'personal'), /could not be verified/);
  }
});

test('node validates ancestry and immediate child levels', async () => {
  const {calls, transport} = fixture();
  const client = createPersonalCurriculum(() => 'u1', transport);
  const result = await client.node('u1', 'personal', book.id);
  assert.equal(result.node.kind, 'book'); assert.equal(result.children[0].kind, 'chapter');
  assert.ok(calls.some(([url]) => url.includes(`id=${encodeURIComponent(book.id)}`)));
});

test('malformed ancestry and cross-account responses are rejected', async () => {
  const invalid = fixture('node', {invalidChildren: true});
  const client = createPersonalCurriculum(() => 'u1', invalid.transport);
  await assert.rejects(client.node('u1', 'personal', book.id), /could not be verified/);
  const foreign = fixture();
  const other = createPersonalCurriculum(() => 'u2', foreign.transport);
  await assert.rejects(other.overview('u1', 'personal'), error => error.status === 401);
});

test('preparation command is an account-bound POST without curriculum selectors', async () => {
  const {calls, transport} = fixture();
  const client = createPersonalCurriculum(() => 'u1', transport);
  const result = await client.prepare('u1', 'personal');
  assert.equal(result.status, 'preparing');
  const [url, options] = calls.find(([url]) => url.includes('/preparation'));
  assert.equal(url, '/account/learning/curriculum/preparation');
  assert.equal(options.method, 'POST'); assert.deepEqual(options.body, {workspaceId: 'personal'});
});

test('incomplete ancestry, duplicate nodes and malformed preparation receipts fail closed', async () => {
  const incomplete = fixture('node', {node: {trail: [book]}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', incomplete.transport).node('u1', 'personal', book.id), /could not be verified/);
  const duplicates = fixture('node', {node: {children: [chapter, chapter]}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', duplicates.transport).node('u1', 'personal', book.id), /could not be verified/);
  const invalidPreparation = fixture('overview', {overview: {version: 1, uid: 'u1', workspaceId: 'personal', status: 'preparing', selection, preparation: {status: 'open'}, subjects: []}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', invalidPreparation.transport).overview('u1', 'personal'), /could not be verified/);
});

test('an account change during identity verification prevents the curriculum request', async () => {
  let current = 'u1';
  const calls = [];
  const transport = async (url, options = {}) => {
    options.beforeSend?.(); calls.push(url);
    if (url === '/auth/me?passive=1') { current = 'u2'; return {id: 'u1'}; }
    throw new Error('A stale account must not reach curriculum data.');
  };
  await assert.rejects(createPersonalCurriculum(() => current, transport).overview('u1', 'personal'), error => error.status === 401);
  assert.deepEqual(calls, ['/auth/me?passive=1']);
});

test('a ready preparation response includes the canonical selection and release', async () => {
  const valid = fixture('prepare', {preparation: {version: 1, uid: 'u1', workspaceId: 'personal', status: 'ready', selection, release}});
  assert.equal((await createPersonalCurriculum(() => 'u1', valid.transport).prepare('u1', 'personal')).status, 'ready');
  const invalid = fixture('prepare', {preparation: {version: 1, uid: 'u1', workspaceId: 'personal', status: 'ready', release}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', invalid.transport).prepare('u1', 'personal'), /could not be verified/);
});

const place = {nodeId: chapter.id, kind: 'chapter', title: 'Cell', trail: [{id: subject.id, title: 'Science'}, {id: book.id, title: book.title}, {id: chapter.id, title: 'Cell'}], startedAt: '2026-12-04T10:00:00.000Z', updatedAt: '2026-12-04T10:00:00.000Z'};
test('a saved place is read without selectors and an empty place is a complete answer', async () => {
  const {calls, transport} = fixture('progress', {progress: {version: 1, uid: 'u1', workspaceId: 'personal', progress: place}});
  const result = await createPersonalCurriculum(() => 'u1', transport).progress('u1', 'personal');
  assert.deepEqual(result.progress, place);
  const endpoint = calls.map(([url]) => url).find(url => url.startsWith('/account/learning/curriculum/progress?'));
  assert.equal(endpoint, '/account/learning/curriculum/progress?workspaceId=personal');
  const empty = await createPersonalCurriculum(() => 'u1', fixture().transport).progress('u1', 'personal');
  assert.equal(empty.progress, null);
});

test('the recent reading view accepts distinct published references and validates them before showing them', async () => {
  const earlier = { nodeId: 'earlier', title: 'Earlier chapter', updatedAt: '2026-12-03T09:00:00.000Z' };
  const read = async previous => {
    const response = { version: 1, uid: 'u1', workspaceId: 'personal', progress: place, previous };
    const { calls, transport } = fixture('progress', { progress: response });
    const result = await createPersonalCurriculum(() => 'u1', transport).progress('u1', 'personal', undefined, { includeRecent: true });
    assert.ok(calls.some(([url]) => url.endsWith('workspaceId=personal&view=recent')));
    return result;
  };
  assert.deepEqual((await read([earlier])).previous, [earlier]);
  for (const invalid of [undefined, [earlier, earlier], [{ ...earlier, nodeId: chapter.id }], [{ ...earlier, updatedAt: 'invalid' }]]) {
    await assert.rejects(read(invalid), /could not be verified/);
  }
});

test('starting a chapter posts the workspace and node and separately reads back the saved place', async () => {
  const {calls, transport} = fixture('progress', {progress: {version: 1, uid: 'u1', workspaceId: 'personal', revision: 1, progress: place}});
  const client = createPersonalCurriculum(() => 'u1', transport);
  const command = { commandId: crypto.randomUUID(), expectedRevision: 0 };
  const result = await client.start('u1', 'personal', chapter.id, undefined, command);
  assert.equal(result.progress.nodeId, chapter.id);
  const [url, options] = calls.find(([url]) => url === '/account/learning/curriculum/progress');
  assert.equal(options.method, 'POST'); assert.deepEqual(options.body, {version: 1, workspaceId: 'personal', nodeId: chapter.id, ...command});
  assert.deepEqual(calls.map(([url, opts]) => [url, opts.method || 'GET']), [
    ['/auth/me?passive=1', 'GET'],
    ['/account/learning/curriculum/progress', 'POST'],
    ['/account/learning/curriculum/progress?workspaceId=personal', 'GET'],
  ]);
  // A response for another node, a foreign account or a broken trail fails closed.
  const elsewhere = fixture('progress', {progress: {version: 1, uid: 'u1', workspaceId: 'personal', progress: {...place, nodeId: book.id, kind: 'book'}}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', elsewhere.transport).start('u1', 'personal', chapter.id), /could not be verified/);
  const foreign = fixture('progress', {progress: {version: 1, uid: 'u2', workspaceId: 'personal', progress: place}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', foreign.transport).progress('u1', 'personal'), /could not be verified/);
  const broken = fixture('progress', {progress: {version: 1, uid: 'u1', workspaceId: 'personal', progress: {...place, trail: [{id: subject.id, title: 'Science'}]}}});
  await assert.rejects(createPersonalCurriculum(() => 'u1', broken.transport).progress('u1', 'personal'), /could not be verified/);
});

test('starting a chapter stays unconfirmed if the server readback is empty or older than the write', async () => {
  const committed = {version: 1, uid: 'u1', workspaceId: 'personal', revision: 1, progress: place};
  const older = {...place, updatedAt: '2026-12-04T09:58:00.000Z'};
  for (const progress of [null, older]) {
    const {transport} = fixture('progress', {committed, progress: {...committed, progress}});
    await assert.rejects(createPersonalCurriculum(() => 'u1', transport).start('u1', 'personal', chapter.id, undefined,
      { commandId: crypto.randomUUID(), expectedRevision: 0 }), /could not be verified/);
  }
});

test('retrying a lost reading receipt cannot replace a newer place from another device', async () => {
  const command = { commandId: crypto.randomUUID(), expectedRevision: 3 };
  const committed = { version: 1, uid: 'u1', workspaceId: 'personal', revision: 4, progress: place };
  const later = { ...committed, revision: 5, progress: { ...place, updatedAt: '2026-12-04T10:05:00.000Z' } };
  const { calls, transport } = fixture('progress', { committed, progress: later });
  let lost = true;
  const client = createPersonalCurriculum(() => 'u1', async (url, opts) => {
    const response = await transport(url, opts);
    if (opts.method !== 'POST') return response;
    if (lost) {
      lost = false;
      throw Error('Connection lost after save');
    }
    return { ...response, replayed: true };
  });
  const save = () => client.start('u1', 'personal', chapter.id, undefined, command);
  await assert.rejects(save(), /Connection lost/);
  await assert.rejects(save(), { status: 409 });
  const original = { version: 1, workspaceId: 'personal', nodeId: chapter.id, ...command };
  const posts = calls.filter(([, opts]) => opts.method === 'POST');
  assert.deepEqual(posts.map(([, opts]) => opts.body), [original, original]);
  assert.deepEqual(await client.progress('u1', 'personal'), later);
});

test('an account change before starting never posts the place', async () => {
  let current = 'u1';
  const calls = [];
  const transport = async (url, options = {}) => {
    options.beforeSend?.(); calls.push(url);
    if (url === '/auth/me?passive=1') { current = 'u2'; return {id: 'u1'}; }
    throw new Error('A stale account must not record a place.');
  };
  await assert.rejects(createPersonalCurriculum(() => current, transport).start('u1', 'personal', chapter.id), error => error.status === 401);
  assert.deepEqual(calls, ['/auth/me?passive=1']);
});

test('the journey offers a real place to return to and never a fabricated lesson', () => {
  const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const component = read('components/dashboard/PersonalCurriculum.jsx');
  const home = read('components/dashboard/AccountRoleHome.jsx');
  const continueCard = read('components/continuity/ContinueCard.jsx');
  const practice = read('components/dashboard/ConnectedPracticeQueue.jsx');
  const learning = read('pages/dashboard/AccountLearning.jsx');
  assert.match(component, /<ProductAction variant="primary" to=\{address\(saved\.nodeId\)\}>/);
  assert.match(component, /href=\{source\.officialUrl\}[^>]*onClick=\{recordPlace\}/);
  assert.match(component, /client\.start\(account, workspace, node, signal, command\)/);
  // The post-command refresh cannot reuse an initial read from before the write.
  const cancellation = 'await Promise.all([queryClient.cancelQueries(scope), queryClient.cancelQueries(recent)])';
  const refresh = 'if (stillCurrent()) await Promise.all([queryClient.invalidateQueries(scope), queryClient.invalidateQueries(recent)])';
  assert.ok(component.includes(cancellation) && component.indexOf(refresh) > component.indexOf(cancellation));
  // Navigation, an account switch, or cancellation must retire the previous save status.
  assert.match(component, /const nodeId = params\.get\('node'\)/);
  assert.match(component, /const starting = start\.variables\?\.node === nodeId && start\.variables\.account === accountId &&\s*start\.variables\.workspace === workspaceId && !start\.variables\.signal\.aborted \? start : null/);
  assert.match(component, /if \(start\.isPending \|\| recovery\) return;/);
  assert.doesNotMatch(component, /Reconnect to check the library/);
  assert.match(home, /useContinuityNext\(account\.id, active\.id, role\)/);
  assert.match(continueCard, /Checking where you left off/);
  assert.match(read('services/continuityClient.js'), /kind === 'CURRICULUM'[\s\S]{0,240}new URLSearchParams\(\{ node: activityId \}\)/);
  assert.doesNotMatch(continueCard, /\/dashboard\/learn\/sources/);
  // A release that retires the saved node must not leave a stale place on screen.
  assert.match(read('hooks/useCurriculumProgress.js'), /refetchInterval: query => needsReadingSupport\(query\.state\.error\) \? false : 30000/);
  const next = read('hooks/useContinuityNext.js');
  assert.match(next, /refetchInterval: current => current\.state\.error \? false : 30_000/,
    'confirmed continuity data refreshes every 30s, while failures wait for recovery');
  assert.match(next, /retryOnMount: false/, 'a server-reported limit cannot be retried during hydration');
  assert.match(component, /seenRelease\.current !== releaseKey\) place\.refetch\(\)/);
  assert.doesNotMatch(practice, /already saved/);
  assert.match(practice, /state === 'error-empty' && <ProductState[\s\S]{0,500}live="alert"/);
  assert.match(practice, /onClick=\{\(\) => sessions.refetch\(\)\}/);
  assert.match(read('lib/learningCopy.js'), /Your curriculum, subject by subject\./);
  assert.match(learning, /learningCopy\(locale\)/);
  // The action names the verified document by its kind: the published sources
  // are syllabuses, and no lesson exists to promise.
  assert.match(component, /const sourceNouns = \{ syllabus: 'syllabus', textbook: 'textbook', 'exam-notification': 'exam notification' \}/);
  assert.match(component, /t\('Read in the \{source\}', \{ source: official \}\)/);
  assert.doesNotMatch(component, /official textbook/i);
  assert.doesNotMatch(learning, /lesson by lesson/);
  assert.match(learning, /<ConnectedPracticeQueue locale=\{locale\} \/>/);
  assert.doesNotMatch(learning, /StudentLibraryStatus|Published sources are not available here yet/);
});

test('Apple HIG source review preserves full ancestry, visible focus and 44px source links', () => {
  const component = readFileSync(new URL('../src/components/dashboard/PersonalCurriculum.jsx', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../src/components/dashboard/personal-curriculum.css', import.meta.url), 'utf8');
  assert.match(component, /trail\.map\(\(item, index\)/);
  assert.match(component, /aria-current="page"/);
  assert.match(styles, /\.pc-header :is\(h1, h2\):focus-visible, \.pc-state :is\(h1, h2\):focus-visible\s*\{[^}]*outline: 2px solid var\(--v-action\)/);
  assert.match(styles, /\.pc-source dd a\s*\{[^}]*min-height: 44px/);
  assert.doesNotMatch(styles, /#[0-9a-f]{3,8}\b/i);
  assert.match(styles, /@media \(forced-colors: active\)/);
  assert.match(styles, /Apple HIG[\s\S]*\/layout/);
  assert.match(styles, /Apple HIG.*\/path-controls/);
  assert.match(component, /releaseChanged/);
  // The release notice is state that stays for the visit, never a one-render flag.
  assert.match(component, /const \[releaseNotice, setReleaseNotice\] = useState\(''\)/);
  assert.match(component, /releaseNotice && <p className="pc-release-note" role="status">/);
  assert.match(component, /Curriculum access unavailable/);
  assert.match(component, /focusedView\.current === viewKey/);
});
