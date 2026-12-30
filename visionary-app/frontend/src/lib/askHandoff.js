import { askId, validAskId } from './askThreads.js';

const lifetime = 24 * 60 * 60 * 1000;
function slot(accountId,workspaceId,key) {
  if (![accountId,workspaceId].every(id=>typeof id === 'string' && id) || !validAskId(key)) throw new Error('Invalid handoff');
  return 'visionary.ask.build.1.'+JSON.stringify([accountId,workspaceId,key]);
}

function transfer({locale,threadId,title,messages,subject,nodeKey}) {
  if (!validAskId(threadId) || typeof title !== 'string' || !Array.isArray(messages) || messages.length<2
      || messages.length%2 || !messages.every((m,i)=>m?.role===(i%2?'assistant':'user') && typeof m.content==='string' && m.content.trim())) return null;
  return {threadId,title:title.slice(0,100),locale:['hi','bn'].includes(locale)?locale:'en',
    ...(typeof subject==='string' && {subject:subject.slice(0,160)}),
    ...(typeof nodeKey==='string' && {nodeKey:nodeKey.slice(0,600)}),
    messages:messages.slice(-24).map(({role,content})=>({role,content}))};
}

// Intentionally tab-local. Build receives an opaque reference; the address
// bar, referrer and router history never contain a prompt or a response.
export function saveAskHandoff(input, storage) {
  try {
    const data = transfer(input);
    if (!data) return null;
    const key = askId();
    const db=storage ?? window.sessionStorage;
    db.setItem(slot(input.accountId,input.workspaceId,key),JSON.stringify({...data,expiresAt:Date.now()+lifetime}));
    return key;
  } catch { return null; }
}

export function readAskHandoff({accountId,workspaceId,key}, storage) {
  try {
    const db=storage ?? window.sessionStorage;
    const id=slot(accountId,workspaceId,key);
    const saved=JSON.parse(db.getItem(id));
    if (!saved) return null;
    if (!Number.isFinite(saved.expiresAt) || saved.expiresAt<=Date.now()) { db.removeItem(id); return null; }
    return transfer(saved);
  } catch { return null; }
}
