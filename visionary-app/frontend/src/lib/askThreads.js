// One record per conversation. These never share keys with synced Guide drafts,
// signed-in curriculum progress, or temporary lesson transcripts.
export const ASK_LIMIT = 12000;
export const askId = () => globalThis.crypto.randomUUID();
export const validAskId = id => typeof id === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
const scopeKey = ({accountId, workspaceId}) => {
  if (![accountId, workspaceId].every(id => typeof id === 'string' && id.length)) throw new Error('Missing Ask scope');
  return 'visionary.ask.1.' + JSON.stringify([accountId, workspaceId]) + '.';
};
const recordKey = (scope, id) => {
  if (!validAskId(id)) throw new Error('Invalid thread');
  return scopeKey(scope) + id;
};

export function newAskThread(lesson = null) {
  return {id:askId(), updatedAt:Date.now(), lesson, messages:[], draft:'', revision:0};
}

export function askTitle(thread) {
  const title = (thread.messages[0]?.content || thread.draft || '').trim().replace(/\s+/g,' ');
  if (thread.lesson==='plan=1') {
    const first = thread.messages[1];
    const heading = first?.status==='complete' && first.content.match(/^(?:#{1,3} +|Title: *)([^\n]{1,80})(?:\n|$)/iu);
    if (heading) return heading[1].trim();
    if (title.length>62) return title.slice(0,62).replace(/\s+\S*$/u,'')+'…';
  }
  return title.slice(0,100);
}

function parseThread(text, id) {
  const saved = JSON.parse(text);
  if (!saved || saved.id !== id || !Number.isFinite(saved.updatedAt) || !Number.isFinite(new Date(saved.updatedAt).getTime())
    || !Number.isSafeInteger(saved.revision) || saved.revision<1
    || typeof saved.draft !== 'string' || saved.draft.length > ASK_LIMIT || !Array.isArray(saved.messages)
    || saved.messages.length % 2 !== 0) return null;
  const messages = [];
  for (const m of saved.messages) {
    const user = messages.length % 2 === 0;
    if (m?.role !== (user ? 'user' : 'assistant') || typeof m.content !== 'string') return null;
    if (user) {
      if (!m.content.trim() || m.content.length > ASK_LIMIT) return null;
      messages.push({role:'user',content:m.content});
    } else {
      if (!['streaming','complete','failed','stopped'].includes(m.status)) return null;
      // A previous network request does not resume merely because a page was restored.
      messages.push({role:'assistant',content:m.content,status:m.status === 'streaming' ? 'stopped' : m.status,
        ...(typeof m.error === 'string' && m.status === 'failed' && {error:m.error})});
    }
  }
  const lesson = typeof saved.lesson === 'string' && saved.lesson.length <= 1600 ? saved.lesson : null;
  return {id,lesson,messages,draft:saved.draft,updatedAt:saved.updatedAt,revision:saved.revision};
}

export function readAskThread(scope, id, storage) {
  try { return parseThread((storage ?? window.localStorage).getItem(recordKey(scope, id)), id); }
  catch { return null; }
}

export function askHistory(scope, storage) {
  const rows = [];
  let issue = false;
  try {
    const prefix = scopeKey(scope);
    const db = storage ?? window.localStorage;
    for (let i=0; i<db.length; i++) {
      const key = db.key(i);
      if (!key?.startsWith(prefix)) continue;
      const thread = readAskThread(scope, key.slice(prefix.length), db);
      if (!thread) { issue = true; continue; }
      const {id,lesson,updatedAt,revision,draft,messages} = thread;
      rows.push({id,lesson,updatedAt,revision,title:askTitle(thread),draft:Boolean(draft.trim()),
        status:messages.at(-1)?.status});
    }
  } catch { issue = true; }
  return {rows:rows.sort((a,b)=>b.updatedAt-a.updatedAt),issue};
}

// Report stale revisions instead of silently replacing another tab's changes.
export function writeAskThread(scope, thread, storage) {
  try {
    const db = storage ?? window.localStorage;
    const key = recordKey(scope,thread.id);
    const old = db.getItem(key);
    if ((old ? parseThread(old,thread.id)?.revision : 0) !== thread.revision) return {issue:'conflict'};
    if (!thread.messages.length && !thread.draft.trim()) {
      db.removeItem(key);
      return {revision:0};
    }
    const revision = thread.revision+1;
    db.setItem(key, JSON.stringify({...thread,revision}));
    return {revision};
  } catch { return {issue:'storage'}; }
}

export function deleteAskThread(scope, row, storage) {
  try {
    const db = storage ?? window.localStorage;
    if (readAskThread(scope,row.id,db)?.revision !== row.revision) return false;
    db.removeItem(recordKey(scope,row.id));
    return true;
  } catch { return false; }
}

// Keep failed or interrupted text visible in the history, but never feed a
// partial response to the model as if it had been completed.
export function completeTurns(messages) {
  const result = [];
  for (let i=1; i<messages.length; i+=2) {
    const assistant = messages[i];
    if (assistant.status !== 'complete') continue;
    result.push({role:'user',content:messages[i-1].content}, {role:'assistant',content:assistant.content});
  }
  return result;
}

export function startAskTurn(thread, value, retry = false, spoken = false) {
  const prior = thread.messages;
  if (prior.at(-1)?.status === 'streaming') return null;
  if (retry && !['stopped','failed'].includes(prior.at(-1)?.status)) return null;
  const content = (retry ? prior.at(-2).content : value).trim();
  if (!content || content.length > ASK_LIMIT) return null;
  const history = retry ? prior.slice(0,-2) : prior;
  const user = {role:'user',content};
  const messages = [...history, user, {role:'assistant',status:'streaming',content:''}];
  // Live can dispatch a typed request after the student has started a new draft.
  const draft = spoken || retry || thread.draft.trim() !== content ? thread.draft : '';
  return {thread:{...thread,messages,draft,updatedAt:Date.now()},
    request:[...completeTurns(history),user]};
}

export function updateAskTurn(thread, status, content, error) {
  if (thread.messages.at(-1)?.status !== 'streaming') return thread;
  return {...thread,updatedAt:Date.now(),messages:[...thread.messages.slice(0,-1),
    {role:'assistant',status,content,...(status==='failed' && error && {error})}]};
}
