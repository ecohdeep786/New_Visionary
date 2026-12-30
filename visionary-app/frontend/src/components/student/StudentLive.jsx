import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import * as Popover from '@radix-ui/react-popover';
import { ArrowUp, AudioLines, Captions, History, Mic, MicOff, Pause, PhoneOff, Play, RotateCcw, Square, X } from 'lucide-react';
import { createStudentLive, inactiveLive } from '@/lib/studentLiveSession';
import { studentLiveCopy } from '@/lib/studentLiveCopy';
import './student-live.css';

const Live = createContext(null);
const Presentation = createContext(null);
const noop = () => {};
const noSubscribe = () => noop;
const initial = () => inactiveLive;

// One transport for this account and workspace. Only the control moves
// between the header and the lesson. The microphone belongs to neither.
export function StudentLiveProvider({ children, locale, onTurn }) {
  const [session] = useState(() => createStudentLive());
  const [lesson, setLesson] = useState(false);
  const [homeSlot, setHomeSlot] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [draft, setDraft] = useState('');
  const workspace = useRef(onTurn);
  useLayoutEffect(() => { workspace.current = onTurn; });
  const enabled = !!onTurn;
  useLayoutEffect(() => session.mount(), [session]);
  useLayoutEffect(() => {
    // A half-written message in the floating control must not follow the
    // student into a different conversation. The page owns its own draft.
    function conversation() {
      const current = session.snapshot?.();
      return current?.direct ? current.contextKey : null;
    }
    let key = conversation();
    return session.subscribe?.(() => {
      const next = conversation();
      if (key === next) return;
      key = next;
      setDraft('');
      setExpanded(false);
    });
  }, [session]);
  useLayoutEffect(() => {
    if (!enabled) return;
    return session.attach({
      fallback: true, contextKey: 'workspace', locale,
      onTurn: async (text, details) => (await workspace.current?.(text, details)) ??
        studentLiveCopy(locale)('I couldn’t finish that reply. Please try again.'),
    });
  }, [session, locale, enabled]);
  const value = useMemo(() => ({ session, locale, workspace, captions }), [session, locale, captions]);
  return <Live.Provider value={value}>
    <Presentation.Provider value={{lesson, setLesson, homeSlot, setHomeSlot, expanded, setExpanded, setCaptions, draft, setDraft}}>
      {children}
    </Presentation.Provider>
  </Live.Provider>;
}

function useSession() {
  const { session, locale, workspace, captions } = useContext(Live) ?? {};
  const state = useSyncExternalStore(session?.subscribe ?? noSubscribe, session?.snapshot ?? initial, initial);
  return { session, locale, workspace, captions, state };
}

export function useStudentLive(options = {}) {
  const { session, locale, workspace, captions, state } = useSession();
  const { setCaptions } = useContext(Presentation) ?? {};
  const target = useRef(options);
  const language = options.locale || locale || 'en';
  const { contextKey, direct = false } = options;
  const enabled = Boolean(options.onTurn && contextKey);
  useLayoutEffect(() => { target.current = options; });
  useLayoutEffect(() => {
    if (!enabled || !session) return;
    return session.attach({
      contextKey, locale: language, direct,
      async onTurn(text, details) {
        const surface = target.current;
        // Ask and Build already have a thread and a streaming handler. A
        // planner call here would send the same message to a second model.
        if (!direct && workspace?.current) {
          return workspace.current(text, { ...details, surface });
        }
        return surface.onTurn?.(text, details);
      },
      onInterrupt: () => target.current.onInterrupt?.(),
    });
  }, [session, contextKey, enabled, language, direct, workspace]);
  const last = state.transcript.at(-1);
  const turn = last?.contextKey === contextKey ? last : null;
  const requireText = state.notice === 'voice' || state.textOnly || (state.open && !state.active);
  const caption = (captions || requireText) && last?.from === 'Visionary'
    && last.contextKey === contextKey ? last.text : '';
  return useMemo(() => ({
    available: Boolean(session), active: state.active, open: state.open, muted: state.muted, mic: state.mic,
    textOnly: state.textOnly, captions: captions || requireText, requireText, setCaptions,
    turn, caption, speaking: state.phase === 'speaking', phase: state.phase,
    partial: state.partial, notice: state.notice, source: state.source,
    start: session?.start ?? noop, end: session?.end ?? noop, send: session?.send ?? noop,
    toggleMute: session?.toggleMute ?? noop, typeInstead: session?.typeInstead ?? noop,
    pause: session?.pause ?? noop, resume: session?.resume ?? noop,
    interrupt: session?.interrupt ?? noop, speak: session?.speak ?? noop,
  }), [session, state, captions, requireText, setCaptions, caption, turn]);
}

function Control({ label, icon: Icon, text, ...props }) {
  const locale = useContext(Live)?.locale;
  const lesson = useContext(Presentation)?.lesson;
  const t = studentLiveCopy(typeof lesson === 'string' ? lesson : locale);
  return <button type="button" aria-label={t(label)} title={t(label)} {...props}>
    <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
    {text && <span>{t(text)}</span>}
  </button>;
}

const labels = {
  connecting: 'Connecting…', reconnecting: 'Reconnecting…', listening: 'Listening',
  hearing: 'Hearing you', processing: 'Thinking…', speaking: 'Speaking',
  muted: 'Mic muted', paused: 'Live paused', ended: 'Live ended',
};
const issues = {
  offline: 'Offline', missing: 'Mic unavailable', denied: 'Allow mic', unavailable: 'Mic unavailable',
  language: 'Mic unavailable', failed: 'Try again', unclear: 'Try again', voice: 'No audio',
};
const notices = {
  offline: 'You’re offline. Live will reconnect when you’re back online.',
  hidden: 'The mic turned off while you were away. Resume when you’re ready.',
  missing: 'No microphone found. Connect one and try again, or type instead.',
  denied: 'Allow microphone access in your site settings, then try again. You can still type.',
  language: 'On-device listening isn’t available in this language. Type instead or try a different device.',
  unavailable: 'The microphone stopped. Check your audio settings or type instead.',
  voice: 'Spoken audio is unavailable. Read the captions instead.',
  unclear: 'I missed that. Say it again or type it here.',
  failed: 'I couldn’t finish that reply. Please try again.',
  waiting: 'Return to a lesson, question or project to continue.',
};


// The wave stays inside its capsule. Its speed follows capture/playback events.
function Flow({ phase, mic, muted, textOnly }) {
  const Symbol = phase === 'paused' ? Pause : muted && !textOnly ? MicOff : phase === 'speaking' ? AudioLines :
    phase === 'processing' || phase === 'connecting' || phase === 'reconnecting' ? null :
    mic === 'listening' || mic === 'hearing' ? Mic : null;
  return <span aria-hidden="true" className="sl-flow" data-text-only={textOnly || undefined}>
    <span className="sl-water"/><span className="sl-crest"/>
    {Symbol && <Symbol size={16} strokeWidth={2}/>}
  </span>;
}

export function LessonLiveControl({ locale }) {
  const { setLesson } = useContext(Presentation) ?? {};
  useLayoutEffect(() => {
    setLesson?.(locale || true);
    return () => setLesson?.(false);
  }, [setLesson, locale]);
  return <LiveControl lesson/>;
}

// The same control returns to the toolbar on narrow screens or once the
// Home heading scrolls away. Neither move restarts the microphone.
export function StudentHomeLive() {
  const { setHomeSlot } = useContext(Presentation) ?? {};
  const host = useRef(null);
  useLayoutEffect(() => {
    const slot = host.current;
    if (!slot || !setHomeSlot) return;
    const query = window.matchMedia('(min-width: 48rem)');
    const header = slot.closest('.sp-home-header') ?? slot;
    const scroller = slot.closest('#main');
    let mounted = true;
    function position() {
      if (!mounted || !slot.isConnected) return;
      // Ignore a stale first intersection from a loading or hidden route.
      // Only an actual scroll past the heading should move desktop Live.
      const top = Math.max(0, scroller?.getBoundingClientRect().top ?? 0);
      const rect = header.getBoundingClientRect();
      const home = query.matches && (!rect.height || rect.bottom > top);
      setHomeSlot(current => home ? slot : current === slot ? null : current);
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    observer?.observe(header);
    scroller?.addEventListener('scroll', position, {passive:true});
    window.addEventListener('scroll', position, {passive:true});
    window.addEventListener('resize', position);
    query.addEventListener('change', position);
    position();
    const frame = requestAnimationFrame(position);
    return () => {
      mounted = false;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      scroller?.removeEventListener('scroll', position);
      window.removeEventListener('scroll', position);
      window.removeEventListener('resize', position);
      query.removeEventListener('change', position);
      setHomeSlot(current => current === slot ? null : current);
    };
  }, [setHomeSlot]);
  return setHomeSlot ? <div className="sl-home-slot" ref={host}/> : null;
}

export function StudentLiveBar() {
  const presentation = useContext(Presentation);
  if (!presentation || presentation.lesson) return null;
  return presentation.homeSlot
    ? createPortal(<LiveControl home/>,presentation.homeSlot)
    : <LiveControl/>;
}

// During an active conversation, use the player's existing question slot.
// Keeping Question mounted preserves the private draft for the end of Live.
export function LessonLiveInput() {
  const { session, state, locale } = useSession();
  const { draft, setDraft, setExpanded } = useContext(Presentation);
  const t = studentLiveCopy(state.locale || locale);
  const disabled = !state.available || state.notice === 'offline';
  const active = state.mic === 'listening' || state.mic === 'hearing';
  const busy = state.phase === 'speaking' || state.phase === 'processing';
  return <form className="lesson-question sl-lesson-input" onSubmit={event=>{
    event.preventDefault();
    if (disabled || !draft.trim()) return;
    void session.send(draft.trim());
    setDraft('');
  }}>
    <input aria-label={t('Message Live')} placeholder={t('Message Live')} value={draft}
      maxLength={3500} onChange={event=>{ if (busy) session.interrupt(); setDraft(event.target.value); }}
      onFocus={()=>{ if (busy || state.active) session.interrupt(); }} />
    {busy ? <Control icon={Square} label="Stop response" onClick={session.interrupt}/> :
      <Control label={active ? 'Mute microphone' : state.textOnly ? 'Start voice' : state.muted ? 'Unmute microphone' : 'Live conversation'}
        icon={active || state.textOnly ? Mic : MicOff} onClick={()=>{
          if (active || state.muted && state.active) session.toggleMute();
          else setExpanded(true);
        }}/>}
    <button type="submit" disabled={disabled || !draft.trim()} aria-label={t('Send message')}>
      <ArrowUp size={20} aria-hidden="true"/>
    </button>
  </form>;
}

function LiveControl({ lesson = false, home = false }) {
  const { session, state, locale, captions } = useSession();
  const { expanded, setExpanded, setCaptions, draft, setDraft } = useContext(Presentation);
  const { phase, open, transcript, mic, muted, available, notice, partial, textOnly } = state;
  const language = lesson ? state.locale || locale : locale;
  const t = studentLiveCopy(language);
  const trigger = useRef(null);
  const focusMessage = useRef(false);
  const [history, showHistory] = useState(false);
  const [fullscreen, setFullscreen] = useState(null);
  const [indicator, setIndicator] = useState(false);
  const latest = transcript.at(-1);
  const offline = phase === 'reconnecting' && notice === 'offline';
  const paused = phase === 'paused';
  const retry = paused && ['denied','missing','language','unavailable'].includes(notice);
  const micOn = mic === 'listening' || mic === 'hearing';
  const micStatus = t(micOn ? 'Mic on' : mic === 'opening' ? 'Starting mic' : 'Mic off');
  const status = t(textOnly && phase === 'muted' ? 'Text only' : labels[phase] || 'Live');
  const caption = partial || latest?.text;
  const waiting = !available || offline;
  const busy = phase === 'speaking' || phase === 'processing';
  const issue = !busy && issues[notice];
  const summary = issue ? t(issue) : status;
  const description = [summary, issue && status, micStatus].filter(Boolean).join(' · ');
  const label = open ? t('Live')+' · '+description : t('Live');
  const body = useRef(null);
  const sent = useRef(null);
  useEffect(() => {
    if (!lesson || !expanded || history || !open || !latest || sent.current === latest.id) return;
    if (latest.from === 'Visionary' && latest.contextKey === state.contextKey &&
        (state.textOnly || captions) && !notice) setExpanded(false);
  }, [lesson, latest, open, history, notice, expanded, state.contextKey, state.textOnly, captions, setExpanded]);
  useEffect(() => {
    const changed = () => setFullscreen(document.fullscreenElement);
    changed();
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  useEffect(() => {
    if (!open) { showHistory(false); setDraft(''); }
  }, [open, setDraft]);
  useEffect(() => {
    if (!expanded) showHistory(false);
    if (expanded || !open || !caption || lesson || state.direct || !captions) { setIndicator(false); return; }
    setIndicator(true);
    const clear = setTimeout(() => setIndicator(false), 6400);
    return () => clearTimeout(clear);
  }, [expanded, open, caption, lesson, state.direct, captions]);
  useEffect(() => {
    if (expanded && !history && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [expanded, history, caption]);
  useEffect(() => {
    if (open && notice && ['denied','missing','language','unavailable'].includes(notice)) {
      // Explain an unexpected loss of audio once. Dismissal remains under the student's control.
      setExpanded(true);
    }
  }, [notice, open, setExpanded]);
  // A full-window editor can hide the workspace header. Never continue
  // capturing when the user cannot see or reach the Live control.
  useLayoutEffect(() => {
    if (!open || !trigger.current || !window.ResizeObserver) return;
    const button = trigger.current;
    const observer = new ResizeObserver(() => {
      if (button.isConnected && !button.getClientRects().length && session.snapshot().active) session.pause('hidden');
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, [session, open]);
  if (!session) return null;
  function submit(event) {
    event.preventDefault();
    if (!draft.trim() || waiting) return;
    if (!open) session.start({muted:true});
    void session.send(draft.trim());
    setDraft('');
    showHistory(false);
  }
  function close() {
    session.end();
    setExpanded(false);
    setDraft('');
  }
  const display = caption && (!lesson || history || partial || latest?.contextKey !== state.contextKey) && (captions || notice === 'voice' || textOnly || paused || history);
  const container = fullscreen || trigger.current?.closest('.visionary-workspace');
  return <Popover.Root open={expanded} onOpenChange={next=>{
      sent.current = latest?.id;
      setExpanded(next);
    }} modal={false}>
    <Popover.Trigger asChild>
      <button type="button" ref={trigger} disabled={!available && !open}
        className={'student-live '+ (lesson ? 'sl-lesson' : home ? 'sl-home' : 'sl-top')}
        lang={language} aria-label={label} title={label} data-state-live={phase} data-mic={mic} data-open={open || undefined}
        data-notice={issue ? notice : undefined}>
        <Flow {...{phase,mic,muted,textOnly}} />
        <span className="sl-caption" aria-hidden="true">
          <span className="sl-label">{t('Live')}</span>
          {open && <span className="sl-phase">{summary}</span>}
        </span>
      </button>
    </Popover.Trigger>
    <span role="status" aria-atomic="true" className="sl-status sr-only">
      {!expanded && (open ? description : phase==='ended' ? status : '')}
    </span>
    {indicator && !expanded && latest?.from === 'Visionary' && !partial &&
      <div className="sl-quick-caption" role="status">{caption}</div>}
    <Popover.Portal container={container || undefined}>
      <Popover.Content aria-label={t('Live conversation')} className="sl-panel" lang={language}
        data-state-live={phase} side={lesson ? 'top' : 'bottom'} align={lesson ? 'start' : home ? 'end' : 'center'}
        sideOffset={9} collisionPadding={10} onOpenAutoFocus={event=>{
          event.preventDefault();
          event.currentTarget?.focus?.({ preventScroll:true });
        }} onCloseAutoFocus={event=>{
          if (!focusMessage.current) return;
          focusMessage.current = false;
          const field = trigger.current?.closest('.lesson-stage')?.querySelector('.sl-lesson-input input');
          if (field) {
            event.preventDefault();
            field.focus();
          }
        }}>
        <div className="sl-title">
          <Flow {...{phase,mic,muted,textOnly}}/>
          <div role="status" aria-atomic="true">
            <strong>{open ? status : t('Live')}</strong>
            <small>{micStatus}{open && state.source === 'local' && ' · '+t('Local model')}{open && state.source === 'kimi' && ' · Kimi'}</small>
          </div>
          {transcript.length > 1 && <Control icon={History} label={history ? 'Hide history' : 'History'}
            aria-expanded={history} onClick={()=>showHistory(!history)}/>}
          {open && !textOnly && !lesson && <Control icon={Captions} label="Captions" aria-pressed={captions}
            disabled={notice==='voice' || paused} onClick={()=>setCaptions(!captions)}/>}
          <Control label="Dismiss" icon={X} onClick={()=>setExpanded(false)}/>
        </div>
        {notice && notices[notice] && <p className="student-live-notice" role="status">{t(notices[notice])}</p>}
        {!open && <p className="sl-invite">{t(lesson ? 'What would you like me to explain?' : 'What would you like to do?')}</p>}
        {display && <div className="sl-lines" ref={body} tabIndex={0}>
          {history && <ol aria-label={t('Earlier turns')}>
            {transcript.slice(0,partial ? undefined : -1).map(row=>
              <li key={row.id}><b>{t(row.from)}</b>{row.text}</li>)}
          </ol>}
          <p aria-live="polite" aria-atomic="true"><b>{t(partial ? 'You' : latest.from)}</b>{caption}</p>
        </div>}
        {open && <div className="sl-controls">
          {busy && <Control label="Stop response" icon={Square} onClick={session.interrupt}/>}
          {lesson && retry && <button type="button" onClick={()=>{
            session.typeInstead();
            focusMessage.current = true;
            setExpanded(false);
          }}>{t('Type instead')}</button>}
          {!paused && !offline && <Control label={textOnly ? 'Start voice' : muted ? 'Unmute microphone' : 'Mute microphone'}
            icon={muted && !textOnly ? MicOff : Mic} onClick={session.toggleMute} text={textOnly ? 'Start voice' : muted ? 'Unmute' : 'Mute'}/>}
          {paused ? <Control icon={retry ? RotateCcw : Play} label={retry ? 'Retry microphone' : 'Resume Live'}
            text={retry ? 'Retry' : 'Resume'} disabled={waiting} onClick={session.resume}/>
            : <Control label="Pause Live" icon={Pause} onClick={session.pause}/>}
          <Control className="sl-end" label="End Live" text="End" icon={PhoneOff} onClick={close}/>
        </div>}
        {!open && <Control className="sl-start" label="Start Live" icon={Mic} text="Start voice"
          disabled={!available} onClick={()=>session.start()}/>}
        {(!lesson || !open) && <form className="sl-input" onSubmit={submit}>
          <input value={draft} aria-label={t('Message Live')} placeholder={t('Type a message')}
            maxLength={3500} onChange={event=>{ if (busy) session.interrupt(); setDraft(event.target.value); }}
            onFocus={()=>{if (busy) session.interrupt();}} />
          <button type="submit" disabled={waiting || !draft.trim()} aria-label={t('Send message')}><ArrowUp size={19} aria-hidden="true"/></button>
        </form>}
        {!open && <p className="sl-disclosure">{t('Voice is transcribed on this device. Live sends your words to the AI service.')}</p>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
