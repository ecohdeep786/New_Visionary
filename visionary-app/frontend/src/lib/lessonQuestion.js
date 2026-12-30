import { lessonTalkAudio } from './lessonTalkAudio.js';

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
export function readLessonHelp({ speech, Utterance, lines, locale, finish, playClips, cue, onStart }) {
  const session = lessonTalkAudio({
    environment: { speechSynthesis: speech, SpeechSynthesisUtterance: Utterance },
    locale, playClips, cue,
    onState(state) {
      if (state === 'speaking') onStart?.();
      if (state === 'idle' || state === 'voice-unavailable') finish(state === 'idle');
    },
  });
  session.speak(lines);
  return session.dispose;
}

// Drafts use the same one-turn, device-only recognizer as lesson talk.
// A final result edits the field only. Sending still requires a separate tap.
export function questionDictation({ locale, Recognition, environment = { SpeechRecognition: Recognition }, listen, fail, change }) {
  let active = false;
  const hidden = () => environment.document?.hidden || environment.document?.visibilityState === 'hidden';
  listen(false);
  fail(false);
  const session = lessonTalkAudio({
    locale, environment,
    onState(state) {
      active = state === 'listening';
      listen(active);
      fail(state === 'mic-unavailable');
    },
    onQuestion(words) {
      if (!hidden()) change(old => (old + ' ' + words).trim().slice(0, 3500));
    },
  });
  function toggle() {
    if (active || hidden()) return session.stop();
    session.stop();
    session.listen();
  }
  return { toggle, cancel: session.stop, dispose: session.dispose };
}
