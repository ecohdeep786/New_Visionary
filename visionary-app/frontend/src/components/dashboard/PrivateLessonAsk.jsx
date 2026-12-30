import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, AudioLines, Mic, MicOff, Square, Volume2, X } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { exampleModels } from '@/lib/chapterExamples';
import { lessonContent, lessonFrames } from '@/lib/visualLesson';
import { lessonConversation } from '@/lib/lessonConversation';
import { lessonCopyTitle, lessonExchange } from '@/lib/privateLessonNotes';
import { groundedTurn, lessonEvidence, verifySpokenText } from '@/lib/lessonIntelligence';
import { guidePath } from '@/services/guideClient';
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
  sample: 'The recorded question is unavailable. Try again or type your question.',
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
  if (state.status === 'sample') return 'Opening a recorded question…';
  if (state.busy) return state.status === 'model' ? 'Preparing your lesson…'
    : state.status === 'transcribing' ? 'Recognizing speech…' : 'Thinking…';
  if (!state.ready) return 'Lesson paused';
  if (state.mic === 'starting') return 'Waiting for microphone…';
  if (state.mic !== 'off') {
    if (state.audio === 'loading') return 'Loading audio · Mic paused';
    if (state.audio === 'speaking') return 'Speaking · Mic paused';
    return state.mic === 'hearing' ? 'Hearing you…' : 'Listening';
  }
  if (state.method === 'provider' && state.hosted) return 'AI explanation';
  if (state.hosted) return 'Lesson prepared in the cloud';
  return state.lines.length ? 'From this lesson' : 'Ready';
}

// The conversation engine has no persistence authority. Save only the
// visible exchange that the owner explicitly chose, never a live stream.
export function LessonSession({ model, teacher, authorized, close, copyToGuide, allowOpen, resumeIndex, draftQuestion }) {
  const [state, update] = useState({ busy: true, status: 'model', mic: 'off', lines: [] });
  const [step, move] = useState(0);
  const [text, setText] = useState('');
  const input = useRef(null);
  const session = useRef(null);
  const notebook = useRef(null);
  const saving = useRef(null);
  const [copy, setCopy] = useState(null);
  const lesson = useMemo(() => {
    const content = lessonContent(model, 'en');
    return { model, content, frames: lessonFrames(model, content, 'en'), step: 0, teacher, privateAsk: true, resumeIndex };
  }, [model, teacher, resumeIndex]);
  useLayoutEffect(() => {
    const active = lessonConversation({ lesson, update, move, authorized, environment: window });
    session.current = active;
    void active.start();
    return () => {
      saving.current?.abort();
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
  const exchange = copyToGuide && lessonExchange(state);
  const saved = copy?.id && copy.exchange === exchange;
  async function save() {
    if (!authorized()) { close(); return; }
    if (!exchange || saving.current || saved) return;
    const operation = saving.current = new AbortController();
    setCopy({ saving: true, exchange });
    try {
      notebook.current ??= copyToGuide(lessonCopyTitle(lesson.content.name, teacher));
      const id = await notebook.current(exchange, authorized, operation.signal);
      operation.signal.throwIfAborted();
      if (!authorized()) { close(); return; }
      setCopy({ id, exchange });
    } catch (error) {
      if (operation.signal.aborted) return;
      if (!authorized() || [401, 403, 404].includes(error?.status)) { close(); return; }
      const changed = error?.status === 409;
      if (changed) notebook.current = null;
      setCopy({ exchange, error: changed ? 'Check your drafts. Save again to start a separate copy.'
        : 'Save unconfirmed. Try again or check your drafts.' });
    } finally {
      if (saving.current === operation) saving.current = null;
    }
  }
  function clear() {
    saving.current?.abort();
    saving.current = notebook.current = null;
    setCopy(null);
    run(active => active.stop());
  }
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
      {state.sampleTime && <small>Recorded {state.sampleTime.followUp ? 'follow-up' : 'question'} · {(state.sampleTime.total / 1000).toFixed(2)} s to playback</small>}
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
      {draftQuestion && ready && !state.lines.length && !text && !mic &&
        <ProductAction onClick={() => run(() => { setText(draftQuestion); input.current?.focus(); })}>
          Use saved question
        </ProductAction>}
      {ready && !mic && (['missing', 'denied', 'unavailable', 'sample'].includes(state.error) ||
        state.sampleTime && !state.sampleTime.followUp && state.method !== 'guided') &&
        <ProductAction onClick={() => run(active => active.turn({ example: true, followUp: Boolean(state.sampleTime) }))}>
          {state.sampleTime ? 'Try a voice follow-up' : 'Try a voice sample'}
        </ProductAction>}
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
        <ProductAction variant="quiet" onClick={clear}>Clear</ProductAction>}
    </div>
    {copyToGuide && state.error !== 'access' && (exchange || copy?.saving) &&
      <div className="private-lesson-actions private-lesson-copy">
        {saved ? <>
          <small role="status">Saved privately in Guide</small>
          {allowOpen && <ProductAction variant="quiet" to={guidePath({ id: copy.id })} onClick={close}>Open copy</ProductAction>}
        </> : <>
          <ProductAction busy={copy?.saving} onClick={save}>
            {copy?.saving ? 'Saving…' : 'Save to Guide'}
          </ProductAction>
          <small className="v-muted" role="status">{copy?.error ?? 'Keep this question and reply in your private drafts.'}</small>
        </>}
      </div>}
    <small className="v-muted">{state.audio === 'voice-unavailable' && 'Audio unavailable. Follow the captions. '}
      {mic ? 'Listening resumes after each reply. Turn off the mic when you finish.'
        : 'English · Audio stays on this device. Ask follow-ups by voice for up to 3 minutes.'}</small>
  </>;
}

// Edited notes can only select a matching public passage. No saved text
// becomes speech or input when the owner reopens a copy.
export function resumeLesson(title, text, teacher) {
  if (!title || !text) return null;
  const matches = lessons.filter(([, name]) => lessonCopyTitle(name, teacher) === title);
  if (matches.length !== 1) return null;
  const model = matches[0][0];
  const content = lessonContent(model, 'en');
  const lesson = { model, teacher, content, frames: lessonFrames(model, content, 'en') };
  const [question, reply, example] = text.split('\n\n').at(-1).split('\n');
  if (!question.startsWith('Question: ') || !reply?.startsWith('Reply: ')) return null;
  const passage = reply.slice(7) === content.note && example ? example : reply.slice(7);
  const index = lessonEvidence(lesson).findIndex(row => row.text === passage);
  return groundedTurn(lesson, { index }, question.slice(10)) ? { model, index } : null;
}

export default function PrivateLessonAsk({ uid, role, linkedExample, copyToGuide, allowOpen, savedTitle, savedText }) {
  const origin = useSyncExternalStore(subscribe, clientOrigin, serverOrigin);
  const resume = useMemo(() => resumeLesson(savedTitle, savedText, role === 'teacher'), [savedTitle, savedText, role]);
  const draftQuestion = !resume && !savedText?.includes('\nReply: ') && verifySpokenText(savedText);
  const example = linkedExample || resume?.model;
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
  if (!origin || !authorized() || (example && !exampleModels.includes(example)) || (savedText && !resume && !draftQuestion)) return null;
  function open() {
    if (!authorized()) return;
    dialog.current?.showModal();
    if (example) select(example);
  }
  return <div className="private-lesson-ask" lang="en">
    <ProductAction aria-haspopup="dialog" onClick={open}>
      <AudioLines size={19} aria-hidden="true"/> {resume ? 'Continue this example' : example ? 'Ask about this example' : 'Ask about an example'}
    </ProductAction>
    <small className="v-muted">{copyToGuide ? 'Private · Save only what you choose' : 'Temporary · Not saved'}</small>
    <dialog ref={dialog} aria-labelledby={title} onCancel={() => select('')} onClose={() => select('')}>
      <header>
        <h2 id={title}>{example ? lessonContent(example, 'en').name : 'Ask about an example'}</h2>
        <ProductAction variant="quiet" aria-label="Close and clear" onClick={close}><X size={20} aria-hidden="true"/></ProductAction>
      </header>
      <p className="v-muted">Only public lesson material goes to the AI service. Your voice stays on this device.</p>
      {!example && <select aria-label="Choose an example" value={model} onChange={event => {
        if (!authorized()) { close(); return; }
        select(exampleModels.includes(event.target.value) ? event.target.value : '');
      }}>
        <option value="">Choose an example</option>
        {lessons.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>}
      {model && <LessonSession key={model} model={model} teacher={role === 'teacher'} authorized={authorized} close={close}
        copyToGuide={copyToGuide} allowOpen={allowOpen} resumeIndex={resume?.index} draftQuestion={draftQuestion || undefined}/>}
    </dialog>
  </div>;
}
