import { lessonEngine, lessonAudioSample, loadLessonSample } from './lessonEngine.js';
import { checkChoice, directedTurn, followUpQuery, groundedTurn, hasCircuitReading, lessonCheck, lessonEvidence, needsReadback, teachingCommand,
  teachingStep, verifySpokenText } from './lessonIntelligence.js';
import { lessonTalkAudio } from './lessonTalkAudio.js';
import { lessonClips } from './lessonClips.js';
import { openLessonMic } from './lessonMicrophone.js';

// Each instance belongs to one dialog, language and authorized example.
// The worker has no account, classroom, persistence or grading capability.
export function lessonConversation({ lesson, update, move, environment = window, authorized = () => true,
  createEngine = lessonEngine, createMic = openLessonMic, createAudio = lessonTalkAudio, sample = lessonAudioSample }) {
  let model, modelTicket, request = 0, closed = false, busy = false, ready = false, mic, expiry;
  let step = lesson.step, previous, previousIndex, confirmation, sampleSignal, recognizing, coaching;
  const privateAsk = lesson.privateAsk === true;
  const privateDisplay = !lesson.teacher || privateAsk;
  const followUpLine = 'Can you explain it another way?';
  let recording, followUpRecording, preload;
  function clearRecording() {
    preload?.abort();
    recording = followUpRecording = preload = undefined;
  }
  let next = null, narrating = false, advanceTimer, question;
  // Measure only the fixed, public voice sample. No prompts, device readings
  // or performance events are sent or persisted.
  let timing;
  const now = () => Math.round(performance.now());
  const state = { status: 'model', mic: 'off', audio: 'idle', lines: [], heard: '', error: '', method: '' };
  const playing = value => value === 'loading' || value === 'speaking';
  function current(ticket = request) {
    if (closed || ticket !== request) return false;
    if (authorized()) return true;
    ready = false;
    stop();
    show({ error: 'access' });
    return false;
  }
  function show(changes) {
    if (closed) return;
    Object.assign(state, changes);
    update({ ...state, ready, busy, confirming: Boolean(confirmation), narrating, canResume: next !== null,
      choices: !busy && !confirmation && !state.error ? lessonCheck(lesson, question)?.choices : undefined });
  }
  const audio = createAudio({ environment, locale: 'en', playClips: lessonClips(environment, 'en'),
    onState: value => {
      // Private hands-free turns share one input track. Disable it through
      // playback (including replay) so the speaker cannot ask a new question.
      if (privateAsk) mic?.control?.setMuted(busy || playing(value));
      if (narrating && value === 'idle') {
        // Leave space for a question. A new voice, stop, manual scene
        // change or tab switch cancels the pending advance synchronously.
        const ticket = request;
        clearTimeout(advanceTimer);
        advanceTimer = setTimeout(() => {
          if (!closed && ticket === request && narrating && !busy) advance();
        }, 500);
      }
      if (value === 'voice-unavailable') pause();
      if (timing?.answer != null && value === 'speaking') {
        const { start, decoded, recognized, answer, followUp } = timing;
        const end = now();
        timing = null;
        show({ audio: value, sampleTime: { followUp, total: end - start, capture: decoded - start,
          speech: recognized - decoded, response: answer - recognized, playback: end - answer } });
      } else {
        if (value === 'voice-unavailable') timing = null;
        show({ audio: value });
      }
    } });
  function pause() {
    clearTimeout(advanceTimer);
    narrating = false;
  }
  function cancelCoach() {
    coaching?.abort();
    coaching = undefined;
  }
  function interrupt(keepSpeech = false) {
    if (closed) return;
    cancelCoach();
    if (!keepSpeech) mic?.control?.discard?.();
    pause();
    audio.stop();
    show({});
  }
  function endMic() {
    clearTimeout(expiry);
    mic?.controller.abort();
    mic?.control?.close();
    mic = null;
    show({ mic: 'off' });
  }
  function stop() {
    request++;
    cancelCoach();
    pause();
    next = null;
    question = previous = previousIndex = undefined;
    timing = null;
    sampleSignal?.abort();
    clearRecording();
    confirmation = null;
    endMic();
    audio.stop();
    if (busy || !ready || recognizing) {
      recognizing = null;
      modelTicket = null;
      model?.dispose();
      model = null;
      ready = false;
    }
    busy = false;
    show({ status: ready ? 'ready' : 'paused', heard: '', sampleTime: null, canCorrect: false, error: '', method: '',
      lines: [], hosted: false, limit: undefined });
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
      model = createEngine(lesson, (status, partial) => {
        if (modelTicket !== ticket || !current()) return;
        if (status.startsWith('voice-')) {
          show({ preparingVoice: status === 'voice-preparing' });
        } else if (status === 'unavailable') {
          ready = false;
          stop();
          show({ error: 'model' });
        } else if (recognizing) {
          // A short pause may be a comma. Hide even late progress from
          // this request while the next turn waits for the worker.
          return;
        } else if (busy && partial !== undefined) {
          // Unconfirmed words are caption-only. Only the final result can
          // reach the lesson or the measurement confirmation screen.
          if (!lesson.teacher && status === 'transcribing') show({ status, heard: verifySpokenText(partial) });
        } else if (busy) show({ status });
      });
      // Only the authored recording is decoded during startup. Do not open
      // a microphone, analyze a turn or wait for this optional file.
      if (sample === lessonAudioSample && environment.fetch && environment.OfflineAudioContext) {
        preload = new AbortController();
        const signal = AbortSignal.any([preload.signal, AbortSignal.timeout(12000)]);
        recording = loadLessonSample(environment, lesson.content.question, signal).catch(() => null);
      }
      await model.open();
      if (!current(ticket)) return;
      busy = false;
      ready = true;
      const resume = privateAsk && groundedTurn(lesson, { index: lesson.resumeIndex });
      if (resume) {
        previous = { ...resume, specificReading: hasCircuitReading(resume.lines[0]) };
        previousIndex = lesson.resumeIndex;
        step = resume.step ?? step;
        move(step);
        show({ status: 'ready', lines: resume.lines });
      } else show({ status: 'ready' });
      model.warmSpeech?.();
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
  }
  function finish(answer, method, hosted = false) {
    busy = false;
    if (!privateAsk || !answer) mic?.control?.setMuted(false);
    if (!answer) {
      show({ status: 'ready', error: 'outside', lines: [], method: '' });
      return;
    }
    const at = answer.step;
    previous = answer;
    if (lessonCheck(lesson, answer)) question = answer;
    else if (!['hint', 'retry', 'repeat'].includes(answer.kind)) question = undefined;
    if (Number.isInteger(at) && lesson.frames[at] && at !== step) {
      step = at;
      move(step);
    }
    show({ status: 'ready', lines: answer.lines, method, hosted });
    if (timing) timing.answer = now();
    audio.speak(answer.lines);
  }
  function advance() {
    if (!ready || next === null || !current()) return;
    const position = next;
    const answer = teachingStep(lesson, position);
    next = position + 1 < lesson.frames.length ? position + 1 : null;
    narrating = next !== null;
    previousIndex = undefined;
    show({ heard: '', canCorrect: false, sampleTime: null, error: '' });
    finish(answer, 'guided');
  }
  function choose(index) {
    if (closed || busy || !ready || confirmation || state.error) return;
    const feedback = checkChoice(lesson, question, index);
    if (!feedback) return;
    interrupt();
    next = null;
    previousIndex = undefined;
    show({ heard: '', canCorrect: false, sampleTime: null });
    finish(feedback, 'guided');
  }
  // The first answer never waits on a remote token. Add at most one more
  // reviewed passage. An update can be read or replayed, never autoplayed
  // over a new question, a microphone or an interruption.
  async function supplement(ticket, answer, index, last, localQuestion) {
    if (!model?.coach || question || !['idea', 'explain', 'reason', 'hint'].includes(answer.kind)) return;
    const controller = coaching = new AbortController();
    try {
      const result = await model.coach(controller.signal);
      if (!result || controller.signal.aborted || answer !== previous || !current(ticket)) return;
      if (result.denied) {
        ready = false;
        stop();
        show({ error: 'access' });
        return;
      }
      if (result.limit) { show({ limit: result.limit }); return; }
      const choice = result.selections?.[index];
      if (choice === index || choice === last) return;
      // Apply the same unit and value constraints as the spoken first line.
      // The original question is used only here, never sent to the coach.
      const extra = groundedTurn(lesson, { index: choice }, localQuestion);
      if (!extra || !['idea', 'explain', 'hint'].includes(extra.kind) ||
          extra.lines.some(line => answer.lines.includes(line))) return;
      show({ lines: [...answer.lines, ...extra.lines], method: 'provider', hosted: true });
    } catch {
      // The verified first answer and original source stay visible.
    } finally {
      if (controller === coaching) coaching = undefined;
    }
  }
  async function turn({ text, samples, example = false, followUp = false, checked = false }, candidate) {
    if (!ready || busy || (confirmation && !checked) || !current()) return;
    if (followUp && (!example || !state.sampleTime || state.sampleTime.followUp || previousIndex === undefined)) return;
    timing = example ? { start: now(), followUp } : null;
    cancelCoach();
    const ticket = ++request;
    busy = true;
    confirmation = null;
    mic?.control?.setMuted(true);
    pause();
    audio.stop();
    show({ status: 'thinking', heard: '', canCorrect: false, sampleTime: null, error: '', lines: [], method: '',
      limit: undefined, hosted: false });
    try {
      // The engine accepts one request. After speech resumes or a typed
      // interruption, drain the obsolete reading without using its result.
      if (recognizing && recognizing !== candidate) {
        await recognizing;
        if (!current(ticket)) return;
      }
      if (example) {
        const controller = sampleSignal = new AbortController();
        show({ status: 'sample' });
        // decodeAudioData and worklet.addModule can outlive a cancelled
        // fetch. Bound the complete sample acquisition, including those steps.
        const cancelled = new Promise((_, reject) =>
          controller.signal.addEventListener('abort', () => reject(Error('sample')), { once: true }));
        const timeout = setTimeout(() => controller.abort(), 8000);
        try {
          samples = await Promise.race([cancelled, sample(environment,
            followUp ? followUpLine : lesson.content.question, controller.signal, undefined,
            followUp ? followUpRecording : recording)]);
        } catch {
          if (ticket !== request) return;
          clearRecording();
          timing = null;
          busy = false;
          mic?.control?.setMuted(false);
          show({ status: 'ready', error: 'sample' });
          return;
        } finally {
          clearTimeout(timeout);
          if (sampleSignal === controller) sampleSignal = undefined;
        }
        if (ticket !== request) return;
        timing.decoded = now();
        if (!followUp && preload && !followUpRecording) {
          const signal = AbortSignal.any([preload.signal, AbortSignal.timeout(8000)]);
          followUpRecording = loadLessonSample(environment, followUpLine, signal).catch(() => null);
        }
      }
      if (samples) {
        let result = candidate && await candidate;
        if (!current(ticket)) return;
        result ??= await model.hear(samples);
        if (!current(ticket)) return;
        if (timing) timing.recognized = now();
        text = verifySpokenText(result.transcript);
        if (!text) {
          busy = false;
          mic?.control?.setMuted(false);
          show({ status: 'ready', error: 'unclear', heard: '' });
          return;
        }
        // Uncertain numbers never silently choose a scene. A presentation
        // must not show a private microphone transcript to the class.
        if (!example && needsReadback(text)) {
          busy = false;
          endMic();
          if (!privateDisplay) {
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
      const command = teachingCommand(text);
      if (command === 'stop') {
        busy = false;
        stop();
        return;
      }
      if (command === 'pause') {
        busy = false;
        if (privateAsk) endMic();
        else mic?.control?.setMuted(false);
        show({ status: 'ready', heard: '', lines: previous?.lines ?? [] });
        return;
      }
      if (command === 'teach' || command === 'resume') {
        if (command === 'teach') next = 0;
        else if (next === null) next = Math.min(step + 1, lesson.frames.length - 1);
        advance();
        return;
      }
      show({ heard: example || privateDisplay ? text : '', status: 'thinking',
        canCorrect: Boolean(samples && !example && privateDisplay) });
      // An elliptical follow-up about one circuit setting must not silently
      // switch batteries. Join the authored rule to that exact worked example.
      if (lesson.model === 'current' && previous?.specificReading && Number.isInteger(previousIndex) &&
          followUpQuery(text, previousIndex, lessonEvidence(lesson), step)) {
        const same = groundedTurn(lesson, { index: previousIndex });
        if (same?.kind === 'explain') {
          finish({ ...same, specificReading: true, lines: [lesson.content.note, ...same.lines] }, 'guided');
          return;
        }
      }
      const directed = directedTurn({ ...lesson, step }, text, previous, question);
      if (directed && !['idea', 'explain'].includes(directed.kind)) {
        previousIndex = undefined;
        finish(directed, 'guided');
        return;
      }
      const last = previousIndex;
      const selection = await model.ask(text, step, last, Boolean(samples || checked));
      if (!current(ticket)) return;
      const answer = groundedTurn(lesson, selection, text);
      if (answer?.kind === 'explain' && lesson.model === 'current' && hasCircuitReading(text)) answer.specificReading = true;
      previousIndex = answer ? selection.index : undefined;
      finish(answer ?? directed, answer ? selection.method : 'guided', Boolean(answer && selection.hosted));
      if (answer && !example && ticket === request) void supplement(ticket, answer, previousIndex, last, text);
    } catch {
      if (ticket !== request) return;
      stop();
      show({ error: example ? 'sample' : samples ? 'speech' : 'model' });
    }
  }
  function leaveVoice() {
    if (privateAsk && busy) { stop(); return; }
    endMic();
    if (privateAsk) interrupt();
  }
  async function microphone() {
    if (mic) { leaveVoice(); return; }
    if (!ready || busy || confirmation || !current()) return;
    timing = null;
    interrupt();
    const session = { controller: new AbortController() };
    mic = session;
    show({ mic: 'starting', error: '', heard: '', sampleTime: null, canCorrect: false, method: '', lines: [] });
    // Bounded even if the learner steps away without ending the session.
    expiry = setTimeout(() => { if (mic === session) leaveVoice(); }, privateDisplay ? 180000 : 30000);
    const listening = () => mic === session && !busy && !(privateAsk && playing(state.audio)) && current();
    session.control = await createMic({
      environment, signal: session.controller.signal,
      onStatus: value => { if (mic === session && current()) show({ mic: value }); },
      onFailure: reason => {
        if (mic !== session) return;
        stop();
        show({ error: reason });
      },
      onSpeech: () => { if (listening()) interrupt(true); },
      // Classroom capture must close before any recognition starts.
      onPause: !privateDisplay ? undefined : samples => {
        if (!listening() || recognizing) return;
        const pending = model.hear(samples).catch(() => null);
        recognizing = pending;
        void pending.then(() => { if (recognizing === pending) recognizing = null; });
        return pending;
      },
      onAudio: (samples, candidate) => {
        if (!listening()) return;
        if (!privateDisplay) endMic();
        void turn({ samples }, candidate);
      },
    });
    if (mic !== session) session.control.close();
    // Permission can arrive after a typed or guided answer starts playing.
    else if (privateAsk && (busy || playing(state.audio))) session.control.setMuted(true);
  }
  function dispose() {
    if (closed) return;
    closed = true;
    ready = false;
    stop();
    audio.dispose();
    previous = previousIndex = undefined;
  }
  return { start, stop, dispose, setStep, turn, microphone, choose,
    confirm: () => { if (confirmation) return turn({ text: confirmation, checked: true }); },
    repeat: () => { if (!closed && !busy && state.lines.length) audio.speak(state.lines); },
    interrupt };
}
