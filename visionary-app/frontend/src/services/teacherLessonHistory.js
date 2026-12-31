import { createAuthTransport } from '../api/firebase/authTransport.js';
import { parseThread, recordKey, scopeKey, validAskId } from '../lib/askThreads.js';

const request = createAuthTransport({basePath:'/api/workspaces'});
const conflict = () => Object.assign(new Error('Lesson changed elsewhere'),{status:409});

function snapshot(row) {
  if (row.removed) return null;
  // As on local restore, never replay unfinished output as a completed turn.
  const {draft,messages,updatedAt} = parseThread(JSON.stringify(row),row.id);
  return {draft,messages,updatedAt};
}

export function lessonOutbox(db,scope) {
  const prefix=scopeKey(scope);
  const keys=[];
  for (let i=0;i<db.length;i++) {
    const key=db.key(i);
    if (key?.startsWith(prefix) && validAskId(key.slice(prefix.length))) keys.push(key);
  }
  return keys;
}

export function pendingLesson(db,key) {
  const row=JSON.parse(db.getItem(key));
  if (row?.lesson!=='plan=1' || row.synced) return null;
  if (!key.endsWith('.'+row.id) || !validAskId(row.id)) throw conflict();
  return {revision:row.revision,body:{id:row.id,base:row.base??0,snapshot:snapshot(row)}};
}

// Local revisions protect ongoing edits between tabs. The server's revision
// only advances on acknowledgement, even if a new edit arrived during POST.
export function acknowledgeLesson(db,key,sent,ack) {
  if (ack.id!==sent.body.id || !Number.isSafeInteger(ack.revision) || ack.revision<1) throw conflict();
  const row=JSON.parse(db.getItem(key));
  if (row?.lesson!=='plan=1' || (row.base??0)!==sent.body.base) return;
  if (row.removed && sent.body.snapshot===null) db.removeItem(key);
  else db.setItem(key,JSON.stringify({...row,base:ack.revision,synced:row.revision===sent.revision}));
}

export function restoreLesson(db,scope,item) {
  const {id,revision:base,snapshot:plan}=item;
  const key=recordKey(scope,id);
  const row=JSON.parse(db.getItem(key));
  if (!Number.isSafeInteger(base) || base<1 || (row && row.lesson!=='plan=1')) throw conflict();
  if (row && (row.base??0)>=base) return false;
  if (row && !row.synced) {
    // Recover an acknowledgement lost to a network failure. Other changes
    // are left in the outbox for a conditional write, never overwritten.
    const incoming=plan===null?null:snapshot({...plan,id,revision:1});
    if (JSON.stringify(snapshot(row))!==JSON.stringify(incoming)) return false;
    acknowledgeLesson(db,key,pendingLesson(db,key),item);
    return false;
  }
  if (plan===null) {
    if (row) db.removeItem(key);
    return Boolean(row);
  }
  const thread=parseThread(JSON.stringify({...plan,id,lesson:'plan=1',revision:(row?.revision??0)+1}),id);
  if (!thread) throw conflict();
  db.setItem(key,JSON.stringify({...thread,base,synced:true}));
  return true;
}

export async function syncLessons(scope,signal,read,restored) {
  const {accountId,workspaceId}=scope;
  const path='/'+encodeURIComponent(workspaceId)+'/guide/lesson-history';
  const db=window.localStorage;
  let failure;
  if (read) {
    let after=null;
    do {
      const page=await request(path+(after?'?after='+encodeURIComponent(after):''),{accountId,signal});
      signal.throwIfAborted();
      for (const item of page.items) {
        try { if (restoreLesson(db,scope,item)) restored(item.id); }
        catch (error) { failure=error; }
      }
      after=page.after;
    } while (after);
  }
  for (const key of lessonOutbox(db,scope)) {
    signal.throwIfAborted();
    try {
      const sent=pendingLesson(db,key);
      if (!sent) continue;
      const ack=await request(path,{accountId,signal,method:'POST',body:sent.body});
      signal.throwIfAborted();
      acknowledgeLesson(db,key,sent,ack);
    } catch (error) {
      if (![400,409,413].includes(error.status) && !(error instanceof SyntaxError)) throw error;
      failure=error;
    }
  }
  if (failure) throw failure;
}
