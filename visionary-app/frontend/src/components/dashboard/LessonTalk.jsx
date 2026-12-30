import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, AudioLines, ChevronRight, Keyboard, Mic, RotateCcw, Square, X } from 'lucide-react';
import { lessonCopy, lessonQuestions } from '@/lib/visualLesson';
import { hintReadings, lessonReply } from '@/lib/lessonReply';
import { lessonApplication } from '@/lib/lessonApplications';
import { lessonTalkAudio } from '@/lib/lessonTalkAudio';
import { lessonClips } from '@/lib/lessonClips';
import LiveLessonConversation from './LiveLessonConversation';

function Control({ label, icon: Icon, ...props }) {
  return <button type="button" aria-label={label} title={label} {...props}>
    <Icon size={20} strokeWidth={1.85} aria-hidden="true"/>
  </button>;
}

// Class presentations display only lesson material. The separate development
// assistant can take a single spoken cue without displaying a private question.
export default function LessonTalk({ model, content, frames, step, locale, teacher, move, practice, close, onAsk }) {
  const t = lessonCopy(locale);
  const [reply, setReply] = useState(null);
  const [pending, setPending] = useState(null);
  const [status, setStatus] = useState('idle');
  const [typing, setTyping] = useState(false);
  const [live, setLive] = useState(false);
  const [text, setText] = useState('');
  const audio = useRef(null), respond = useRef(null), field = useRef(null), dismiss = useRef(null);
  const question = useRef(null);
  const lastStep = useRef(step);
  const frame = frames[step];
  const options = lessonQuestions(content, frames, frame);
  const last = step === frames.length - 1;
  const listening = status === 'listening', speaking = status === 'speaking';
  const turn = reply?.at === step ? reply.value : null;
  const task = lessonApplication(model, locale);
  const challenge = pending?.kind === 'predict' ? content : pending && task;
  const choosing = challenge && (turn === pending || turn?.kind === 'retry');
  const predict = () => answer({ kind: 'predict', lines: [content.question] });
  const lines = turn?.lines ?? [frame.text];
  function answer(value) {
    audio.current.stop();
    if (value?.kind === 'practice') { practice(); return; }
    const anchor = ['hint', 'retry'].includes(value?.kind) && hintReadings(model, content.settings, value.lines[0])[0];
    const at = value?.step ?? (anchor || step);
    if (at !== step) move(at);
    const result = value ?? { kind: 'unknown', lines: [t('I can only explain this example. Try comparing two steps.')] };
    if (result.kind === 'predict' || (result.kind === 'example' && task && result.lines[0] === task.question)) {
      setPending(result);
    } else if (result.kind === 'feedback') setPending(null);
    setReply({ at, value: result });
    if (!value) return;
    audio.current.speak(result.lines);
  }
  function ask(question, fromField = false) {
    if (teacher || !question.trim()) return;
    const result = lessonReply({ model, content, frames, step, locale, pending, previous: turn, text: question.trim() });
    if (result && fromField) setText('');
    answer(result);
  }
  useLayoutEffect(() => { respond.current = ask; });
  useLayoutEffect(() => {
    const session = lessonTalkAudio({ locale, environment: window, onState: setStatus,
      playClips: import.meta.env.DEV ? lessonClips(window, locale) : null,
      onQuestion: words => respond.current(words) });
    audio.current = session;
    const hide = () => { if (document.hidden) session.stop(); };
    document.addEventListener('visibilitychange', hide);
    dismiss.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('visibilitychange', hide);
      session.dispose();
    };
  }, [locale]);
  useLayoutEffect(() => {
    if (lastStep.current !== step && reply?.at !== step) {
      audio.current.stop();
      setReply(null);
    }
    lastStep.current = step;
  }, [step, reply]);
  useEffect(() => {
    if (typing) field.current?.focus();
  }, [typing]);
  // Never leave keyboard focus on Reveal when the prediction controls change.
  useLayoutEffect(() => {
    if (!typing && (choosing || turn?.kind === 'feedback')) question.current?.focus({ preventScroll: true });
  }, [turn, choosing, typing]);
  const hint = listening ? t('Listening…') : speaking ? t('Speaking')
    : status === 'loading' ? t('Loading audio…')
    : status === 'mic-unavailable' ? t('Device speech unavailable. Type or tap a question.')
    : status === 'voice-unavailable' ? t('Audio unavailable. Follow the captions.')
    : t('From this lesson');
  function changeInput() {
    audio.current.stop();
    setTyping(value => !value);
  }
  const canUseModel = import.meta.env.DEV && locale === 'en' && !pending && !typing;
  function practiceAfterTalk(line) {
    // Keep the exact spoken question for discussion, without starting
    // another audio player or passing the user's transcript to practice.
    if (!task || line !== task.question) { practice(); return; }
    const value = { kind: 'example', lines: [task.question] };
    setLive(false);
    setPending(value);
    setReply({ at: step, value });
  }
  if (canUseModel && live) return <LiveLessonConversation key={model + locale + teacher}
    {...{ model, content, frames, step, move, teacher }} hasExample={Boolean(task)} onAsk={teacher ? undefined : onAsk}
    practice={practiceAfterTalk} close={() => setLive(false)}/>;
  return <section className="lesson-talk" aria-label={t('Talk through this example')}>
    <div className="lesson-turn" role="status" aria-atomic="true" tabIndex={-1} ref={question}>
      <span><AudioLines size={16} aria-hidden="true"/>{hint}</span>
      {lines.map((line, index) => <p key={index}>{line}</p>)}
    </div>
    {choosing && !teacher && <div className="lesson-talk-choices" role="group" aria-label={t('Ungraded · Nothing is saved')}>
      {challenge.choices.map(choice => <button type="button" key={choice} onClick={() => ask(choice)}>{choice}</button>)}
    </div>}
    <div className="lesson-talk-controls">
      <button type="button" ref={dismiss} title={t('Close')} aria-label={t('Close conversation')} onClick={close}>
        <X size={20} aria-hidden="true"/>
      </button>
      {canUseModel && <button type="button" className="talk-active" onClick={() => {
        audio.current.stop();
        setLive(true);
      }}><AudioLines size={17} aria-hidden="true"/>{teacher ? 'Teacher AI' : 'Live AI'}</button>}
      {typing ? <form onSubmit={event => { event.preventDefault(); ask(text, true); }}>
        <input ref={field} maxLength={500} aria-label={t('Ask about this step')} placeholder={t('Ask about this step')}
          value={text} onChange={event => setText(event.target.value)}/>
        <Control icon={ArrowUp} type="submit" disabled={!text.trim()} label={t('Ask')}/>
      </form> : teacher && challenge ? <>
        <button type="button" onClick={() => answer({ kind: 'discussion',
          lines: [t('Think first. Then tell a partner what you expect and why.')] })}>{t('Discuss in pairs')}</button>
        <button type="button" onClick={() => answer({ kind: 'hint', lines: [challenge.hint] })}>{t('Give a hint')}</button>
        <button type="button" key="reveal" onClick={() => answer({ kind: 'feedback',
          lines: [challenge.choices[challenge.correct], challenge.why] })}>{t('Reveal answer')}</button>
      </> : <>
        <button type="button" onClick={() => answer({ kind: 'explain', lines: options[0].lines })}>{t('Explain')}</button>
        <button type="button" onClick={() => answer({ kind: 'compare', lines: options[2].lines })}>{t('Compare')}</button>
        {!pending && <button type="button" onClick={predict}>{t('Predict')}</button>}
        {task && !pending && <button type="button"
          onClick={() => answer({ kind: 'example', lines: [task.question] })}>{task.title}</button>}
      </>}
      {challenge && !choosing && <button type="button" onClick={() => answer(pending)}>{t('Back to question')}</button>}
      {turn?.kind === 'feedback' && <button type="button" onClick={() => answer({ kind: 'discuss',
        lines: [t('Which observation changed your mind? Explain it in your own words.')] })}>{t('Explain why')}</button>}
      {!teacher && <Control icon={Keyboard} label={t('Type a question')} aria-pressed={typing} onClick={changeInput}/>}
      {speaking || listening || status === 'loading' ? <Control icon={Square} className="talk-active" label={t('Stop')} onClick={() => audio.current.stop()}/>
        : <Control icon={RotateCcw} label={t('Read aloud')} onClick={() => audio.current.speak(lines)}/>}
      {!teacher && !listening && <Control icon={Mic} className="talk-active" label={t('Ask by voice on this device')}
        onClick={() => audio.current.listen()}/>}
      {!last && <Control icon={ChevronRight} label={t('Next step')}
        onClick={() => answer({ kind: 'step', step: step + 1, lines: [frames[step + 1].text] })}/>}
      {!(teacher && challenge) && <button type="button" onClick={practice}>{t(teacher ? 'Ask the class' : 'Practice')}</button>}
    </div>
  </section>;
}
