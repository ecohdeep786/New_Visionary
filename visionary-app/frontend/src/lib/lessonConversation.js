import { lessonEngine, lessonAudioSample } from './lessonEngine.js';
import { directedTurn, groundedTurn, needsReadback, verifySpokenText } from './lessonIntelligence.js';
import { lessonTalkAudio } from './lessonTalkAudio.js';
import { lessonClips } from './lessonClips.js';
import { openLessonMic } from './lessonMicrophone.js';

// Each instance belongs to one dialog, language and authorized example.
// The worker has no account, classroom, persistence or grading capability.
export function lessonConversation({ lesson, update, move, environment = window,
  createEngine = lessonEngine, createMic = openLessonMic, createAudio = lessonTalkAudio, sample = lessonAudioSample }) {
  let model, modelTicket, request = 0, closed = false, busy = false, ready = false, mic, expiry;
  let step = lesson.step, previous, previousIndex, confirmation, sampleSignal;
  const state = { status: 'model', mic: 'off', audio: 'idle', lines: [], heard: '', error: '', method: '' };
  function show(changes) {
    if (closed) return;
    Object.assign(state, changes);
    update({ ...state, ready, busy, confirming: Boolean(confirmation) });
  }
  const audio = createAudio({ environment, locale: 'en', playClips: lessonClips(environment, 'en'),
    onState: value => show({ audio: value }) });
  function endMic() {
    clearTimeout(expiry);
    mic?.controller.abort();
    mic?.control?.close();
    mic = null;
    show({ mic: 'off' });
  }
  function stop() {
    request++;
    sampleSignal?.abort();
    confirmation = null;
    audio.stop();
    endMic();
    if (busy || !ready) {
      modelTicket = null;
      model?.dispose();
      model = null;
      ready = false;
    }
    busy = false;
    show({ status: ready ? 'ready' : 'paused', heard: '', canCorrect: false, error: '', method: '', lines: [] });
  }
  async function start() {
    if (busy || closed || ready) return;
    const ticket = ++request;
    busy = true;
    show({ status: 'model', error: '' });
    try {
      // A model lives across several turns. A stopped worker cannot update
      // its replacement, even when the replacement is still loading.
      modelTicket = ticket;
      model = createEngine(lesson, status => {
        if (closed || modelTicket !== ticket) return;
        if (status === 'unavailable') {
          ready = false;
          stop();
          show({ error: 'model' });
        } else if (busy) show({ status });
      });
      await model.open();
      if (ticket !== request) return;
      busy = false;
      ready = true;
      show({ status: 'ready' });
    } catch {
      if (ticket === request) {
        stop();
        show({ error: 'model' });
      }
    }
  }
  function setStep(next) {
    if (next === step) return;
    step = next;
    stop();
    previous = previousIndex = undefined;
  }
  function finish(answer, method) {
    busy = false;
    mic?.control?.setMuted(false);
    if (!answer) {
      show({ status: 'ready', error: 'outside', lines: [], method: '' });
      return;
    }
    const at = answer.step;
    previous = answer;
    if (Number.isInteger(at) && lesson.frames[at] && at !== step) {
      step = at;
      move(step);
    }
    show({ status: 'ready', lines: answer.lines, method });
    audio.speak(answer.lines);
  }
  async function turn({ text, samples, example = false, checked = false }) {
    if (!ready || busy || closed || (confirmation && !checked)) return;
    const ticket = ++request;
    busy = true;
    confirmation = null;
    mic?.control?.setMuted(true);
    audio.stop();
    show({ status: 'thinking', heard: '', canCorrect: false, error: '', lines: [], method: '' });
    try {
      if (example) {
        sampleSignal = new AbortController();
        show({ status: 'sample' });
        samples = await sample(environment, lesson.content.question, sampleSignal.signal);
        if (ticket !== request) return;
      }
      if (samples) {
        const result = await model.hear(samples);
        if (ticket !== request) return;
        text = verifySpokenText(result.transcript);
        if (!text) {
          busy = false;
          mic?.control?.setMuted(false);
          show({ status: 'ready', error: 'unclear' });
          return;
        }
        // Uncertain numbers never silently choose a scene. A presentation
        // must not show a private microphone transcript to the class.
        if (!example && needsReadback(text)) {
          busy = false;
          endMic();
          if (lesson.teacher) {
            show({ status: 'ready', error: 'reading' });
            return;
          }
          confirmation = text;
          show({ status: 'confirm', heard: text });
          return;
        }
      }
      text = verifySpokenText(text);
      if (!text) { finish(null); return; }
      show({ heard: example || !lesson.teacher ? text : '', status: 'thinking',
        canCorrect: Boolean(samples && !example && !lesson.teacher) });
      const directed = directedTurn({ ...lesson, step }, text, previous);
      if (directed && !['idea', 'explain'].includes(directed.kind)) {
        previousIndex = undefined;
        finish(directed, 'guided');
        return;
      }
      const selection = await model.ask(text, step, previousIndex);
      if (ticket !== request) return;
      const answer = groundedTurn(lesson, selection);
      previousIndex = answer ? selection.index : undefined;
      finish(answer ?? directed, answer ? selection.method : 'guided');
    } catch {
      if (ticket !== request) return;
      stop();
      show({ error: example ? 'sample' : samples ? 'speech' : 'model' });
    }
  }
  async function microphone() {
    if (mic) { endMic(); return; }
    if (!ready || busy || closed || confirmation) return;
    audio.stop();
    const session = { controller: new AbortController() };
    mic = session;
    show({ mic: 'starting', error: '', heard: '', canCorrect: false, method: '', lines: [] });
    // Bounded even if the learner steps away without ending the session.
    expiry = setTimeout(() => { if (mic === session) endMic(); }, lesson.teacher ? 30000 : 180000);
    session.control = await createMic({
      environment, signal: session.controller.signal,
      onStatus: value => { if (mic === session) show({ mic: value }); },
      onFailure: reason => {
        if (mic !== session) return;
        stop();
        show({ error: reason });
      },
      onSpeech: () => { if (mic === session && !busy) audio.stop(); },
      onAudio: samples => {
        if (mic !== session || busy) return;
        if (lesson.teacher) endMic();
        void turn({ samples });
      },
    });
    if (mic !== session) session.control.close();
    else model?.warmSpeech?.();
  }
  function dispose() {
    if (closed) return;
    closed = true;
    ready = false;
    stop();
    audio.dispose();
    previous = previousIndex = undefined;
  }
  return { start, stop, dispose, setStep, turn, microphone,
    confirm: () => { if (confirmation) return turn({ text: confirmation, checked: true }); },
    repeat: () => { if (!closed && !busy && state.lines.length) audio.speak(state.lines); },
    interrupt: () => { if (!closed) audio.stop(); } };
}
