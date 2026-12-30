import { directedTurn, groundedTurn } from '../lib/lessonIntelligence.js';
import { lessonEngine } from '../lib/lessonEngine.js';

// The provider may choose a reading or an explanation, never a grade, a
// destination, or a file operation. Private questions stay in the worker.
// The paired adapter sends only the public example id for server preparation.
export function studyTutor(lesson, create = lessonEngine) {
  let engine, prepared, last, closed = false;
  function prepare() {
    if (!prepared && !closed && lesson.locale === 'en' && lesson.model !== 'trolley' &&
      (import.meta.env?.DEV || create !== lessonEngine)) {
      try {
        engine = create(lesson, () => {});
        prepared = engine.open().then(() => true, () => false);
      } catch { prepared = Promise.resolve(false); }
    }
    return prepared;
  }
  async function answer(text, step, signal) {
    signal.throwIfAborted();
    const command = directedTurn({...lesson, step}, text);
    if (command?.lines?.length && ['repeat','explain','reason','compare','hint','idea','example'].includes(command.kind)) return command;
    let timer;
    const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(null), 3800); });
    try {
      if (await Promise.race([prepare(), deadline]) && !closed && !signal.aborted) {
        const row = await Promise.race([engine.ask(text, step, last), deadline]);
        if (!closed && !signal.aborted && Number.isInteger(row?.index)) {
          const turn = groundedTurn(lesson, row, text);
          if (turn) { last = row.index; return turn; }
        }
      }
    } catch (error) {
      if (signal.aborted) throw error;
    } finally { clearTimeout(timer); }
    return null;
  }
  return { prepare, answer, dispose() { closed = true; engine?.dispose(); } };
}
