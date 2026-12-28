import { createAuthTransport } from '../api/firebase/authTransport.js';

const request = createAuthTransport({ basePath: '/api' });
const kinds = ['stage', 'board', 'grade', 'source', 'subject', 'book', 'chapter', 'topic'];
const reference = value => typeof value === 'string' && /^[A-Za-z0-9_:.~-]{1,180}$/.test(value);
const cursor = value => reference(value) || typeof value === 'string' && /^[pn]![0-9a-f]{64}$/.test(value);
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
const sourceText = value => typeof value === 'string' && value.trim().length > 0;
const language = value => typeof value === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value) && value.length <= 35;
const readingCursor = value => typeof value === 'string' && /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const invalid = () => new Error('The source library could not be verified.');

function entry(value) {
  if (!value || !reference(value.id) || !label(value.title) || !kinds.includes(value.kind)) throw invalid();
  return { id: value.id, title: value.title, kind: value.kind };
}

function publication(value) {
  if (!value || !label(value.sourceId) || !label(value.provider) || !label(value.edition) ||
      !language(value.language) || !reference(value.revision) || value.version !== undefined && !sourceText(value.version)) throw invalid();
  return { sourceId: value.sourceId, provider: value.provider, edition: value.edition,
    language: value.language, revision: value.revision, ...(value.version === undefined ? {} : {version:value.version}) };
}

export const sameReadingPosition = (a, b) => a && b && a.node === b.node && a.edition === b.edition &&
  a.readingAfter === b.readingAfter && a.passageId === b.passageId && a.line === b.line && a.fraction === b.fraction;

function readingPosition(value) {
  if (!value || !reference(value.node) || !digest(value.edition) ||
      value.readingAfter !== null && !readingCursor(value.readingAfter) || !digest(value.passageId) ||
      !integer(value.line, 65_535) || !integer(value.fraction, 10_000)) throw invalid();
  return { node: value.node, edition: value.edition, readingAfter: value.readingAfter, passageId: value.passageId,
    line: value.line, fraction: value.fraction };
}

export function createReadingPositionClient(getAccountId, transport = request) {
  const path = '/account/learning/library/position';
  async function send({ accountId, workspaceId, locale }, command, signal) {
    const checkAccount = () => {
      if (!accountId || getAccountId() !== accountId) throw Object.assign(invalid(), { status: 401 });
    };
    checkAccount();
    if (!reference(workspaceId) || !['en', 'hi', 'bn'].includes(locale)) throw invalid();
    const scope = { workspaceId, locale };
    const options = { accountId, beforeSend: checkAccount, signal };
    const value = command
      ? await transport(path, { ...options, method: 'POST', body: { version: 1, ...scope, ...command } })
      : await transport(path + '?' + new URLSearchParams(scope), options);
    checkAccount();
    if (value?.version !== 1 || value.uid !== accountId || value.workspaceId !== workspaceId || value.locale !== locale ||
        !integer(value.revision, 2_147_483_647) || !['empty', 'saved', 'unavailable'].includes(value.status)) throw invalid();
    if (value.status === 'saved') {
      const position = readingPosition(value.position);
      if (value.revision === 0 || !label(value.title) || command && (value.revision !== command.expectedRevision + 1 ||
          !sameReadingPosition(position, command.position) || typeof value.replayed !== 'boolean')) throw invalid();
      return { revision: value.revision, status: value.status, title: value.title, position };
    }
    if (command || value.position !== null || (value.status === 'empty') !== (value.revision === 0)) throw invalid();
    return { revision: value.revision, status: value.status, position: null };
  }
  return {
    read: (scope, signal) => send(scope, null, signal),
    save: (scope, command, signal) => send(scope, command, signal),
  };
}

async function editionKey(bookId, pub) {
  const identity = [bookId, pub.sourceId, pub.revision, pub.provider, pub.edition, pub.language];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(identity)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

// The publisher returns one current, authorized level. No browser catalog or
// profile preference can establish publication, source rights, or membership.
export function createLearningLibrary(getAccountId, transport = request) {
  return async function read({ accountId, workspaceId, locale, node = null, after = null, edition = null, readingAfter = null }) {
    function checkAccount() {
      if (!accountId || getAccountId() !== accountId) throw Object.assign(invalid(), { status: 401 });
    }
    checkAccount();
    if (!reference(workspaceId) || !language(locale) || (node !== null && !reference(node)) ||
        (after !== null && !cursor(after)) || (edition !== null && !/^[a-f0-9]{64}$/.test(edition))) throw invalid();
    if (readingAfter !== null && (!readingCursor(readingAfter) || !node || !edition || after)) throw invalid();
    const options = { accountId, beforeSend: checkAccount };
    const profile = await transport('/auth/me?passive=1&libraryFeatures=1', options);
    checkAccount();
    if (profile?.id !== accountId) throw Object.assign(invalid(), { status: 401 });
    if (profile.workspace_features?.published_library !== true) {
      throw Object.assign(invalid(), { code: 'library_unavailable' });
    }
    const params = new URLSearchParams({ workspaceId, locale, limit: '30' });
    if (node) params.set('node', node);
    if (after) params.set('after', after);
    if (edition) params.set('edition', edition);
    if (readingAfter) params.set('readingAfter', readingAfter);
    let result;
    try { result = await transport('/account/learning/library?' + params, options); }
    catch (error) {
      checkAccount();
      if (error.status === 412) throw Object.assign(invalid(), { code: 'edition_changed' });
      throw error;
    }
    checkAccount();
    if (result?.version !== 1 || result.uid !== accountId || result.workspaceId !== workspaceId ||
        result.locale !== locale || result.node !== node || result.after !== after ||
        !Array.isArray(result.trail) || result.trail.length > kinds.length ||
        !Array.isArray(result.items) || result.items.length > 30 ||
        (result.nextCursor !== null && (!cursor(result.nextCursor) || result.nextCursor === after || !result.items.length && result.checking !== true))) throw invalid();
    if (result.checking === true) {
      if (!/^p![0-9a-f]{64}$/.test(result.nextCursor) || result.items.length || result.trail.length || result.publication != null) throw invalid();
      return {trail:[], items:[], next:result.nextCursor, publication:null, checking:true};
    }
    const trail = result.trail.map(entry);
    const items = await Promise.all(result.items.map(async value => {
      const item = entry(value);
      if (item.kind !== 'book') return item;
      const pub = publication(value.publication);
      return { ...item, publication: pub, editionKey: await editionKey(item.id, pub) };
    }));
    const selected = trail.at(-1);
    if ((selected?.id ?? null) !== node || new Set([...trail, ...items].map(row => row.id)).size !== trail.length + items.length ||
        trail.some((row, index) => index > 0 && kinds.indexOf(row.kind) <= kinds.indexOf(trail[index - 1].kind)) ||
        items.some(row => kinds.indexOf(row.kind) <= kinds.indexOf(selected?.kind))) throw invalid();
    const paths = items.length ? items.map(item => [...trail, item]) : [trail];
    for (const path of paths) {
      const expected = path.some(row => row.kind === 'grade') ? kinds : kinds.filter(kind => kind !== 'grade');
      if (path.some((row, i) => expected[i] !== row.kind)) throw invalid();
    }
    const book = trail.find(row => row.kind === 'book');
    if (selected?.kind === 'topic' && (items.length || result.nextCursor)) throw invalid();
    if (Boolean(book) !== (result.publication != null)) throw invalid();
    const pub = book ? publication(result.publication) : null;
    if ((book ? await editionKey(book.id, pub) : null) !== edition) {
      throw Object.assign(invalid(), { code: 'edition_changed' });
    }
    const reading = result.reading;
    if (readingAfter && !reading) throw invalid();
    if (reading !== undefined) {
      if (!reading || selected?.kind !== 'topic' || reading.after !== readingAfter ||
          reading.next !== null && (!readingCursor(reading.next) || reading.next === readingAfter)) throw invalid();
      if (reading.passage !== null) {
        const part = reading.passage;
        if (!part || typeof part.id !== 'string' || !/^[a-f0-9]{64}$/.test(part.id) || !sourceText(part.title) ||
            !sourceText(part.sourceVersion) || (pub.version !== undefined && part.sourceVersion !== pub.version) ||
            !sourceText(part.text) || part.language !== pub.language || (part.section !== null && !sourceText(part.section)) ||
            (part.contentType !== undefined && !['text/plain','text/markdown'].includes(part.contentType))) throw invalid();
      }
    }
    checkAccount();
    return { trail, items, next: result.nextCursor, publication: pub, ...(reading ? {reading} : {}) };
  };
}
