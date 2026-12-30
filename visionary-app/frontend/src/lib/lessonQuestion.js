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

// One explicit read of an authored explanation. Leave other audio alone
// and ignore late callbacks after the question or language changes.
export function readLessonHelp({ speech, Utterance, lines, locale, finish }) {
  let active = true;
  const end = ok => {
    if (!active) return;
    active = false;
    finish(ok);
  };
  try {
    if (!speech || !Utterance || speech.speaking || speech.pending) {
      end(false);
      return () => {};
    }
    const utterance = new Utterance(lines.join(' '));
    utterance.lang = { en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN' }[locale] || 'en-IN';
    utterance.rate = .96;
    utterance.onend = () => end(true);
    utterance.onerror = () => end(false);
    speech.speak(utterance);
  } catch {
    end(false);
  }
  return () => {
    if (!active) return;
    active = false;
    speech.cancel();
  };
}

// The recognizer belongs to one selected language. Invalidate it before
// aborting because a browser may still deliver a final result or end event.
export function questionDictation({ locale, Recognition, listen, fail, change }) {
  let current = null;
  listen(false);
  fail(false);
  function cancel() {
    const session = current;
    current = null;
    listen(false);
    session?.abort();
  }
  function toggle() {
    fail(false);
    try {
      if (current) { current.stop(); return; }
      if (!Recognition) { fail(true); return; }
      const session = new Recognition();
      session.lang = { hi: 'hi-IN', bn: 'bn-IN', en: 'en-IN' }[locale];
      session.onresult = event => {
        const words = event.results?.[event.resultIndex ?? 0]?.[0]?.transcript;
        if (session === current && words) change(old => (old+' '+words).trim().slice(0,3500));
      };
      session.onend = () => {
        if (session !== current) return;
        current = null;
        listen(false);
      };
      session.onerror = () => {
        if (session !== current) return;
        session.onend();
        fail(true);
      };
      current = session;
      listen(true);
      session.start();
    } catch {
      cancel();
      fail(true);
    }
  }
  return { toggle, cancel };
}
