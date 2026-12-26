// The browser history contains an opaque key, never the learner's words.
// Hand off once, only after Ask has independently verified the same node.
let pending;
export function holdQuestion(uid,workspaceId,nodeId,text,attach) {
  const key=crypto.randomUUID();
  pending={key,uid,workspaceId,nodeId,text,attach,until:Date.now()+120000};
  const expiry=setTimeout(()=>{ if(pending?.key===key) pending=null; },120000);
  expiry.unref?.();
  return key;
}

export function takeQuestion(key,uid,workspaceId,nodeId) {
  if(!pending || !key || key!==pending.key || Date.now()>pending.until ||
      uid!==pending.uid || workspaceId!==pending.workspaceId || nodeId!==pending.nodeId) return null;
  const {text,attach}=pending;
  pending=null;
  return {text,attach};
}
