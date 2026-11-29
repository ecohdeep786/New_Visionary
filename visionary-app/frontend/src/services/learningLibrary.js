import { createAuthTransport } from '../api/firebase/authTransport.js';

const request = createAuthTransport({ basePath: '/api' });
const kinds = ['stage', 'board', 'grade', 'source', 'subject', 'book', 'chapter', 'topic'];
const reference = value => typeof value === 'string' && /^[A-Za-z0-9_:.~-]{1,180}$/.test(value);
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
const language = value => typeof value === 'string' && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value) && value.length <= 35;
const invalid = () => new Error('The source library could not be verified.');

function entry(value) {
  if (!value || !reference(value.id) || !label(value.title) || !kinds.includes(value.kind)) throw invalid();
  return { id: value.id, title: value.title, kind: value.kind };
}

function publication(value) {
  if (!value || !reference(value.sourceId) || !label(value.provider) || !label(value.edition) ||
      !language(value.language) || !reference(value.revision)) throw invalid();
  return { sourceId: value.sourceId, provider: value.provider, edition: value.edition,
    language: value.language, revision: value.revision };
}

// The publisher returns one current, authorized level. No browser catalog or
// profile preference can establish publication, source rights, or membership.
export function createLearningLibrary(getAccountId, transport = request) {
  return async function read({ accountId, workspaceId, locale, node = null, after = null }) {
    function checkAccount() {
      if (!accountId || getAccountId() !== accountId) throw Object.assign(invalid(), { status: 401 });
    }
    checkAccount();
    if (!reference(workspaceId) || !language(locale) || (node !== null && !reference(node)) ||
        (after !== null && !reference(after))) throw invalid();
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
    const result = await transport('/account/learning/library?' + params, options);
    checkAccount();
    if (result?.version !== 1 || result.uid !== accountId || result.workspaceId !== workspaceId ||
        result.locale !== locale || result.node !== node || result.after !== after ||
        !Array.isArray(result.trail) || result.trail.length > kinds.length ||
        !Array.isArray(result.items) || result.items.length > 30 ||
        (result.nextCursor !== null && (!reference(result.nextCursor) || result.nextCursor === after || !result.items.length))) throw invalid();
    const trail = result.trail.map(entry);
    const items = result.items.map(value => {
      const item = entry(value);
      return item.kind === 'book' ? { ...item, publication: publication(value.publication) } : item;
    });
    const selected = trail.at(-1);
    if ((selected?.id ?? null) !== node || new Set([...trail, ...items].map(row => row.id)).size !== trail.length + items.length ||
        trail.some((row, index) => index > 0 && kinds.indexOf(row.kind) <= kinds.indexOf(trail[index - 1].kind)) ||
        items.some(row => kinds.indexOf(row.kind) <= kinds.indexOf(selected?.kind) || row.kind !== items[0].kind)) throw invalid();
    const path = [...trail, ...items.slice(0, 1)].map(row => row.kind);
    const expected = path.includes('grade') ? kinds : kinds.filter(kind => kind !== 'grade');
    if (path.some((kind, i) => expected[i] !== kind)) throw invalid();
    const hasBook = trail.some(row => row.kind === 'book');
    if (hasBook && !result.publication || selected?.kind === 'topic' && (items.length || result.nextCursor)) throw invalid();
    return { trail, items, next: result.nextCursor, publication: result.publication == null ? null : publication(result.publication) };
  };
}
