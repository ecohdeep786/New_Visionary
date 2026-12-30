import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, AudioLines, Mic, MicOff, Square, Volume2, X } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { exampleModels } from '@/lib/chapterExamples';
import { lessonContent, lessonFrames } from '@/lib/visualLesson';
import { lessonConversation } from '@/lib/lessonConversation';
import './private-lesson-ask.css';

const origins = { student: 'http://student.localhost:5197', teacher: 'http://teacher.localhost:5198' };
const subscribe = () => () => {};
const clientOrigin = () => window.location?.origin;
const serverOrigin = () => null;
const lessons = exampleModels.map(model => [model, lessonContent(model, 'en').name])
  .sort((a, b) => a[1].localeCompare(b[1], 'en'));

const errors = {
  access: 'Your access changed. Reopen Ask to continue.',
  model: 'The lesson could not start. Try again.',
  outside: 'Try asking about the selected example.',
  unclear: 'I missed that. Please try again.',
  speech: 'Speech recognition stopped. Try again or type your question.',
  denied: 'Microphone permission is off. You can type instead.',
  hidden: 'Microphone off.',
  missing: 'No microphone detected. You can type instead.',
  unavailable: 'Microphone unavailable. You can type instead.',
};

function status(state) {
  if (state.error) return errors[state.error] ?? 'Please try again.';
  if (state.confirming) return 'Is this reading correct?';
  if (state.busy) return state.status === 'model' ? 'Preparing your lesson…'
    : state.status === 'transcribing' ? 'Recognizing speech…' : 'Thinking…';
  if (!state.ready) return 'Lesson paused';
  if (state.mic === 'starting') return 'Waiting for microphone…';
  if (state.mic !== 'off') return 'Mic on · Voice stays on this device';
  if (state.method === 'provider' && state.hosted) return 'AI explanation';
  if (state.hosted) return 'Lesson prepared in the cloud';
  return state.lines.length ? 'From this lesson' : 'Ready';
}

// No draft, history, attached context or save callback crosses this boundary.
export function LessonSession({ model, teacher, authorized, close }) {
  const [state, update] = useState({ busy: true, status: 'model', mic: 'off', lines: [] });
  const [step, move] = useState(0);
  const [text, setText] = useState('');
  const input = useRef(null);
  const session = useRef(null);
  const lesson = useMemo(() => {
    const content = lessonContent(model, 'en');
    return { model, content, frames: lessonFrames(model, content, 'en'), step: 0, teacher, privateAsk: true };
  }, [model, teacher]);
  useLayoutEffect(() => {
    const active = lessonConversation({ lesson, update, move, environment: window });
    session.current = active;
    void active.start();
    return () => {
      active.dispose();
      session.current = null;
    };
  }, [lesson]);

  function run(action) {
    if (!authorized()) { close(); return; }
    if (session.current) action(session.current);
  }

  const mic = state.mic !== 'off';
  const playing = state.narrating || ['speaking', 'loading'].includes(state.audio);
  const ready = state.ready && !state.busy && !state.confirming;
  function ask(event) {
    event.preventDefault();
    if (!ready || !text.trim()) return;
    run(active => {
      if (mic) void active.microphone();
      void active.turn({ text: text.trim() });
      setText('');
      input.current?.focus();
    });
  }
  return <>
    <div className="private-lesson-answer" role="status" aria-atomic="true">
      <small>{status(state)}</small>
      {state.heard && <p className="v-muted">{state.heard}</p>}
      {state.lines.map((line, i) => <p key={i}>{line}</p>)}
      {ready && !state.error && !state.lines.length && !mic && <p>{lesson.frames[step].text}</p>}
      {state.limit && <small>{state.limit === 'daily' ? 'Daily AI limit reached.' : 'AI limit reached for this minute.'}
        {' '}You can keep asking on this device.</small>}
    </div>
    {state.confirming ? <div className="private-lesson-actions">
      <ProductAction variant="primary" onClick={() => run(active => active.confirm())}>Use this reading</ProductAction>
      <ProductAction onClick={() => run(active => { setText(state.heard); active.stop(); })}>Edit question</ProductAction>
    </div> : <form onSubmit={ask} autoComplete="off">
      <input ref={input} type="text" value={text} maxLength={400} readOnly={!ready}
        spellCheck={false} autoComplete="off" aria-label="Ask about this example"
        placeholder="Ask about this example" onChange={event => setText(event.target.value)} />
      <ProductAction variant="primary" type="submit" disabled={!ready || !text.trim()} aria-label="Ask question">
        <ArrowUp aria-hidden="true" size={20}/>
      </ProductAction>
    </form>}
    <div className="private-lesson-actions">
      {state.busy && <ProductAction onClick={() => run(active => active.stop())}>Stop</ProductAction>}
      {!state.busy && !state.ready && state.error !== 'access' &&
        <ProductAction onClick={() => run(active => active.start())}>Restart</ProductAction>}
      {(ready || mic) && <ProductAction aria-pressed={mic} onClick={() => run(active => active.microphone())}>
        {mic ? <MicOff size={17} aria-hidden="true"/> : <Mic size={17} aria-hidden="true"/>}
        {mic ? 'Mic off' : 'Ask by voice'}
      </ProductAction>}
      {ready && playing && <ProductAction onClick={() => run(active => active.interrupt())}>
        <Square size={16} aria-hidden="true"/> Stop speaking
      </ProductAction>}
      {ready && !playing && state.lines.length > 0 &&
        <ProductAction onClick={() => run(active => active.repeat())}>
          <Volume2 size={17} aria-hidden="true"/> Replay
        </ProductAction>}
      {ready && !state.error && state.lines.length > 0 && !state.choices &&
        <ProductAction variant="quiet" onClick={() => run(active => active.turn({ text: 'Explain it another way' }))}>
          Another way
        </ProductAction>}
      {ready && !teacher && state.choices?.map((choice, i) =>
        <ProductAction key={choice} onClick={() => run(active => active.choose(i))}>{choice}</ProductAction>)}
      {ready && (state.heard || state.lines.length > 0) &&
        <ProductAction variant="quiet" onClick={() => run(active => active.stop())}>Clear</ProductAction>}
    </div>
    <small className="v-muted">{mic ? teacher ? 'The mic stops after one question.' : 'Turn off the mic when you finish.'
      : state.audio === 'voice-unavailable' ? 'Audio unavailable. Follow the captions.' : 'English · Voice stays on this device'}</small>
  </>;
}

export default function PrivateLessonAsk({ uid, role, linkedExample }) {
  const origin = useSyncExternalStore(subscribe, clientOrigin, serverOrigin);
  const [model, select] = useState('');
  const dialog = useRef(null);
  const title = useId();
  function authorized() {
    const profile = firebaseAuth.currentProfile();
    return import.meta.env.DEV && Boolean(uid) && (role === 'student' || role === 'teacher') &&
      origin === origins[role] && profile?.id === uid && profile.identity === role && profile.onboarding_complete === true;
  }
  function close() {
    select('');
    dialog.current?.close();
  }
  useLayoutEffect(() => {
    const hide = () => { if (document.hidden) close(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', close);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', close);
    };
  }, []);
  if (!origin || !authorized() || (linkedExample && !exampleModels.includes(linkedExample))) return null;
  function open() {
    if (!authorized()) return;
    dialog.current?.showModal();
    if (linkedExample) select(linkedExample);
  }
  return <div className="private-lesson-ask" lang="en">
    <ProductAction aria-haspopup="dialog" onClick={open}>
      <AudioLines size={19} aria-hidden="true"/> {linkedExample ? 'Ask about this example' : 'Ask about an example'}
    </ProductAction>
    <small className="v-muted">Temporary · Not saved</small>
    <dialog ref={dialog} aria-labelledby={title} onCancel={() => select('')} onClose={() => select('')}>
      <header>
        <h2 id={title}>{linkedExample ? lessonContent(linkedExample, 'en').name : 'Ask about an example'}</h2>
        <ProductAction variant="quiet" aria-label="Close and clear" onClick={close}><X size={20} aria-hidden="true"/></ProductAction>
      </header>
      <p className="v-muted">Questions stay on this device. Only public lesson material goes to the AI service.</p>
      {!linkedExample && <select aria-label="Choose an example" value={model} onChange={event => {
        if (!authorized()) { close(); return; }
        select(exampleModels.includes(event.target.value) ? event.target.value : '');
      }}>
        <option value="">Choose an example</option>
        {lessons.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>}
      {model && <LessonSession key={model} model={model} teacher={role === 'teacher'} authorized={authorized} close={close}/>}
    </dialog>
  </div>;
}
