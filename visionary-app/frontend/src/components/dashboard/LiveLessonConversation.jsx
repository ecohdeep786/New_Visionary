import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AudioLines, ArrowUp, ChevronLeft, Keyboard, MessageCircle, Mic, MicOff, RotateCcw, Square, Volume2 } from 'lucide-react';
import { lessonConversation } from '@/lib/lessonConversation';

const states = {
  model: 'Preparing your lesson…', 'speech-model': 'Getting ready to listen…',
  'language-model': 'Preparing an answer…', thinking: 'Thinking…', sample: 'Opening a recorded question…',
  transcribing: 'Recognizing speech…', paused: 'Session stopped', confirm: 'Check the reading', ready: 'Ready',
};
const errors = {
  access: 'Your access changed. Reopen the lesson to continue.',
  model: 'The lesson could not start.', sample: 'The recorded question could not be processed.',
  speech: 'Speech recognition stopped. Try again.', outside: 'I couldn’t match that to this example. Try a question about the model.',
  unclear: 'I missed that. Try again.', unavailable: 'Device audio unavailable. Try a recorded question.',
  denied: 'Microphone permission is off.', missing: 'No microphone detected. Try a recorded question.',
  hidden: 'Microphone off.', reading: 'Choose the reading on the model, then ask again.',
};

function Control({ icon: Icon, label, ...props }) {
  return <button type="button" {...props} title={label} aria-label={label}>
    <Icon size={20} strokeWidth={1.85} aria-hidden="true"/>
  </button>;
}

export default function LiveLessonConversation({ model, content, frames, step, move, teacher, close, practice, hasExample, onAsk }) {
  const [state, update] = useState({ status: 'model', mic: 'off', lines: [], busy: true });
  const [typing, setTyping] = useState(false);
  const [value, setValue] = useState('');
  const current = useRef(null), input = useRef(null), heading = useRef(null);
  const initial = useRef({ model, content, frames, step, teacher });
  const navigate = useRef(move);
  useLayoutEffect(() => { navigate.current = move; });
  useEffect(() => {
    const session = lessonConversation({ lesson: initial.current, update, move: n => navigate.current(n) });
    current.current = session;
    heading.current?.focus({ preventScroll: true });
    const hide = () => { if (document.hidden) session.stop(); };
    document.addEventListener('visibilitychange', hide);
    void session.start();
    return () => {
      document.removeEventListener('visibilitychange', hide);
      session.dispose();
      current.current = null;
    };
  }, []);
  useLayoutEffect(() => { current.current?.setStep(step); }, [step]);
  useEffect(() => { if (typing && !state.busy) input.current?.focus(); }, [typing, state.busy]);
  const micOn = state.mic !== 'off';
  const playing = ['loading','speaking'].includes(state.audio);
  const inactive = !state.ready || state.busy || state.confirming;
  const mode = state.busy || !state.ready || state.confirming ? states[state.status]
    : playing ? state.audio === 'loading' ? 'Loading audio…' : 'Speaking'
    : state.narrating ? 'Next step…'
    : state.mic === 'starting' ? 'Waiting for microphone…' : state.mic === 'hearing' ? 'Hearing you…'
    : micOn ? 'Listening' : state.preparingVoice ? 'Preparing voice…' : 'Ready';
  function send(event) {
    event.preventDefault();
    if (!value.trim() || inactive) return;
    void current.current.turn({ text: value.trim() });
    setValue('');
  }
  function correct() {
    setValue(state.heard);
    current.current.stop();
    setTyping(true);
  }
  function openAsk(question) {
    current.current.stop();
    onAsk(question, false);
  }
  const caption = state.audio === 'voice-unavailable' ? ' · Captions only' : '';
  const label = teacher ? 'Teacher AI' : 'Live AI';
  const timing = state.sampleTime;
  const sampleFollowUp = Boolean(timing && !timing.followUp && state.method && state.method !== 'guided');
  return <section className="lesson-talk" aria-label={label}>
    <div className="lesson-turn" role="status" aria-atomic="true" ref={heading} tabIndex={-1}>
      <span><AudioLines size={17} aria-hidden="true"/>{label} · {mode}{caption}</span>
      {state.heard && <small>{state.heard}</small>}
      {state.error ? <p>{errors[state.error]}</p> : state.lines.map((line, i) => <p key={i}>{line}</p>)}
      {!state.busy && !state.error && !state.lines.length && !state.heard && state.ready &&
        <p>{teacher ? 'Lead a demo or ask for a cue. The mic stops after one question.' :
          'Say “Teach me” or ask a question. Interrupt anytime.'}</p>}
      {state.method && state.method !== 'guided' && <small>
        {state.method === 'provider' && state.hosted ? 'AI explanation' :
          state.method === 'dialogue' && state.hosted ? 'Cloud tutor' :
          state.hosted ? 'Lesson prepared in the cloud' : 'Lesson prepared on this device'}
      </small>}
      {state.limit && <small>{state.limit === 'daily' ? 'Daily AI limit reached.' : 'AI limit reached for this minute.'}
        {' '}You can continue with this lesson.</small>}
    </div>
    {!teacher && state.choices && <div className="lesson-talk-choices" role="group" aria-label="Ungraded · Nothing is saved">
      {state.choices.map((choice, index) => <button key={choice} type="button"
        onClick={() => current.current.choose(index)}>{choice}</button>)}
    </div>}
    <div className="lesson-talk-controls">
      <Control icon={ChevronLeft} label="End live session" onClick={close}/>
      {state.busy && <button type="button" onClick={() => current.current.stop()}>Stop</button>}
      {!state.busy && !state.ready && state.error !== 'access' &&
        <button type="button" onClick={() => current.current.start()}>Restart</button>}
      {state.confirming && <>
        <button type="button" onClick={() => current.current.confirm()}>Use this reading</button>
        <button type="button" onClick={correct}>Correct</button>
      </>}
      {!inactive && <>
        {typing && !teacher && <form onSubmit={send}>
          <input ref={input} value={value} maxLength={400} onChange={e => setValue(e.target.value)}
            aria-label="Ask about this step" placeholder="Ask about this step"/>
          <Control icon={ArrowUp} label="Ask question" type="submit" disabled={!value.trim()}/>
        </form>}
        {!sampleFollowUp && !state.narrating && !state.choices && !state.canResume && !typing && state.lines.length > 0 && state.method !== 'guided' &&
          <button type="button" onClick={() => current.current.turn({ text: 'Explain it another way' })}>
            Another way
          </button>}
        {!state.narrating && !state.choices && (state.canResume || !typing && (sampleFollowUp || !state.lines.length || state.method === 'guided')) &&
          <button type="button" onClick={() => current.current.turn({ text: state.canResume ? 'Continue' : 'Teach me' })}>
            {state.canResume ? 'Continue lesson' : teacher ? 'Lead a demo' : 'Teach me'}
          </button>}
        {!typing && !micOn && !state.narrating && !state.choices &&
          <button type="button" onClick={() => current.current.turn({ example: true, followUp: sampleFollowUp })}>
            {sampleFollowUp ? 'Try a voice follow-up' : 'Try a voice sample'}
          </button>}
        {state.canCorrect && !typing && !teacher && <button type="button" onClick={correct}>Correct</button>}
        {!teacher && onAsk && !value.trim() && (state.error === 'outside' && state.heard
          ? <button type="button" onClick={() => openAsk(state.heard)}>Review in Ask</button>
          : !typing && !micOn && !state.narrating && !state.choices &&
            <Control icon={MessageCircle} label="Open private Ask" onClick={() => openAsk('')}/>)}
        {!teacher && <Control icon={Keyboard} label="Type instead" aria-pressed={typing}
          onClick={() => { if (micOn) current.current.microphone(); setTyping(!typing); }}/>}
        {playing || state.narrating ? <Control icon={Square} label="Stop speaking" onClick={() => current.current.interrupt()}/> :
          state.lines.length > 0 && <Control icon={Volume2} label="Replay answer" onClick={() => current.current.repeat()}/>}
        {teacher && <Control icon={RotateCcw} label="Suggest a question"
          onClick={() => current.current.turn({ text: hasExample ? 'Give me a real world example' : 'Ask me a question' })}/>}
        <button type="button" className="talk-active" aria-pressed={micOn}
          onClick={() => { setTyping(false); current.current.microphone(); }}>
          {micOn ? <MicOff size={18} aria-hidden="true"/> : <Mic size={18} aria-hidden="true"/>}
          {micOn ? 'Mic off' : teacher ? 'Ask by voice' : 'Start voice'}
        </button>
        <button type="button" onClick={() => practice(state.lines.at(-1))}>{teacher ? 'Ask the class' : 'Practice'}</button>
      </>}
    </div>
    <small className="lesson-live-note">{micOn && state.mic !== 'starting' ? 'Mic on' : 'English'} · Voice stays on this device
      {timing && <span title={`Sample ${timing.capture} ms · Recognition ${timing.speech} ms · Answer ${timing.response} ms · Audio ${timing.playback} ms`}>
        {' · '}{(timing.total / 1000).toFixed(2)} s to playback</span>}
    </small>
  </section>;
}
