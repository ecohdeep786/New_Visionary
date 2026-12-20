import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { tutorPending } from '@/services/lessonTutorClient';
import TutorScene from './TutorScene';

function TutorSteps({ track, run, tutor, disabled, t }) {
  const { sequence, cursor } = run;
  const edited = tutor.action?.kind === 'position' && tutor.action.track === track ? tutor.action.cursor : cursor;
  const { title, text, scene } = sequence.steps[edited.step];
  const change = patch => tutor.change({ kind: 'position', track, cursor: { ...edited, ...patch } });
  const move = step => change({ step, camera: null, hotspot: null });
  return <div className="space-y-3">
    <p className="v-muted text-sm tabular-nums">{t('Step {number} of {total}', { number: edited.step + 1, total: sequence.steps.length })}</p>
    <h3 className="break-words font-medium" lang={sequence.locale}>{title}</h3>
    <p className="whitespace-pre-wrap break-words leading-relaxed" lang={sequence.locale}>{text}</p>
    {scene && <div className="space-y-3">
      <div role="group" aria-label={t('Choose a representation')} className="flex flex-wrap gap-2">
        <ProductAction variant="quiet" disabled={disabled} aria-pressed={edited.mode === 'model'} onClick={() => change({ mode: 'model' })}>{t('3D model')}</ProductAction>
        <ProductAction variant="quiet" disabled={disabled} aria-pressed={edited.mode === 'text'} onClick={() => change({ mode: 'text' })}>{t('Text description')}</ProductAction>
      </div>
      {edited.mode === 'model' ? <TutorScene scene={scene} camera={edited.camera} hotspot={edited.hotspot}
        onChange={change} disabled={disabled} locale={sequence.locale} t={t} />
        : <p className="v-muted break-words" lang={sequence.locale}>{scene.description}</p>}
    </div>}
    {sequence.steps.length > 1 && <div className="flex flex-wrap gap-2">
      <ProductAction variant="quiet" disabled={disabled || edited.step === 0} onClick={() => move(edited.step - 1)}>
        <ArrowLeft size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t('Previous step')}
      </ProductAction>
      <ProductAction disabled={disabled || edited.step + 1 === sequence.steps.length} onClick={() => move(edited.step + 1)}>
        {t('Next step')}<ArrowRight size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
      </ProductAction>
    </div>}
  </div>;
}

export function TutorSaveNotice({ tutor, disabled, t }) {
  if (tutor.status === 'retry' || tutor.status === 'conflict') return <div className="v-notice mt-3" role="alert">
    <p>{t(tutor.status === 'conflict' ? 'The tutor view changed on another device.' : 'The tutor save could not be confirmed.')}</p>
    <div className="mt-2 flex flex-wrap gap-2">
      {tutor.status === 'retry' && <ProductAction disabled={disabled} onClick={() => tutor.save()}>
        <RotateCcw size={15} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t('Retry save')}
      </ProductAction>}
      <ProductAction disabled={disabled} onClick={tutor.reload}>{t('Load saved tutor view')}</ProductAction>
    </div>
  </div>;
  if (!tutor.overLimit && (tutor.saving || tutor.dirty || tutor.status === 'saved')) return <p className="v-muted mt-3 text-sm" role="status">
    {t(tutor.saving || tutor.dirty ? 'Saving tutor view…' : 'Tutor view saved to your account')}
  </p>;
  return null;
}

export function LiveLessonTutor({ tutor, disabled, t }) {
  const run = tutor.state?.explanation;
  if (run?.status === 'ready') {
    return <TutorSteps track="explanation" run={run} tutor={tutor} disabled={disabled || tutor.locked} t={t} />;
  }
  if (tutorPending(run)) return <p className="v-muted" role="status">
    {t(run.status === 'running' ? 'Preparing the lesson explanation…' : 'Waiting for the tutor…')}
  </p>;
  if (tutor.runtime === 'ready') return <ProductAction variant="quiet" disabled={disabled || tutor.locked || tutor.dirty}
    onClick={() => tutor.save({ kind: 'start' })}>
    {t(run?.status === 'failed' ? 'Retry live explanation' : 'Start live explanation')}
  </ProductAction>;
  return tutor.runtime ? <p className="v-study-fallback" role="status">{t('Live explanations are not available right now.')}</p> : null;
}

export function LessonDoubt({ tutor, disabled, heading, t }) {
  const { question, run } = tutor.state.doubt;
  const answer = tutor.action?.kind === 'draft' ? tutor.action.question : question;
  const running = tutorPending(run);
  return <section aria-labelledby="lesson-doubt-title" className="v-lesson-reading-pane mt-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="lesson-doubt-title" ref={heading} tabIndex={-1} className="v-study-stage-title">{t('Ask a doubt')}</h2>
        <p className="v-muted mt-1">{t('Your lesson is paused at your saved place.')}</p>
      </div>
      <ProductAction disabled={disabled || tutor.locked || tutor.dirty} onClick={() => tutor.save({ kind: 'return' })}>
        <ArrowLeft size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t('Return to lesson')}
      </ProductAction>
    </div>
    <label htmlFor="lesson-doubt-question" className="mt-4 block font-medium">{t('Your question')}</label>
    <textarea id="lesson-doubt-question" rows={3} maxLength={2000} value={answer}
      className="mt-2 w-full min-w-0 resize-y rounded-xl border border-[var(--v-line)] bg-[var(--v-surface)] px-3 py-2 leading-relaxed"
      readOnly={disabled || tutor.locked || running}
      aria-invalid={tutor.overLimit || undefined}
      aria-describedby={tutor.overLimit ? 'lesson-doubt-length' : undefined}
      onChange={event => tutor.change({ kind: 'draft', question: event.target.value })} />
    {tutor.overLimit && <p id="lesson-doubt-length" className="v-muted mt-1" role="status">{t('Shorten your question before saving it.')}</p>}
    {running && <p className="v-muted mt-3" role="status">
      {t(run.status === 'running' ? 'The tutor is working on your question…' : 'Your question is queued.')}
    </p>}
    {run?.status === 'ready' && tutor.action?.kind !== 'draft' && <div className="mt-4">
      <TutorSteps track="doubt" run={run} tutor={tutor} disabled={disabled || tutor.locked} t={t} />
    </div>}
    {tutor.runtime === 'ready' && run?.status !== 'ready' && !running && <ProductAction className="mt-3" variant="primary"
      disabled={disabled || tutor.locked || tutor.dirty || !answer.trim()} onClick={() => tutor.save({ kind: 'ask' })}>
      {t(run?.status === 'failed' ? 'Retry question' : 'Send to tutor')}
    </ProductAction>}
    {!running && run?.status !== 'ready' && tutor.runtime && tutor.runtime !== 'ready' &&
      <p className="v-muted mt-3" role="status">{t('You can save your question while the tutor is offline.')}</p>}
    <TutorSaveNotice tutor={tutor} disabled={disabled} t={t} />
  </section>;
}
