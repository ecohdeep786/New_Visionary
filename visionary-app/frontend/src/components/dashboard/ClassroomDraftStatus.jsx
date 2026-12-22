import ProductAction from '@/components/ui/ProductAction';

export default function ClassroomDraftStatus({ draft, copy: t, leaveLabel = 'Leave classroom editor?', disabled = false, statusLabel, autoSaveOnly = false }) {
  const { phase, dirty, save, resolve, blocker, leavePrompt, readOnly } = draft;
  const status = readOnly ? '' : statusLabel ?? (phase === 'saving' ? 'Saving…' : phase === 'retry' ?
    'Save could not be confirmed.' : dirty ? 'Unsaved changes' : 'Saved to your account');
  return <>
    {(!autoSaveOnly || status || phase === 'retry' || phase === 'conflict') && <div className="v-classroom-actions">
      {phase === 'conflict' ? <>
        <p role="alert">{t(draft.conflictCode === 'assignment_file_unavailable' ?
          'Check the original in Visionary File or remove it from the draft.' : draft.conflictCode === 'curriculum_source_changed' ?
          'The curriculum source changed. Choose the topic again to save this draft.' : 'This draft changed on another device.')}</p>
        <ProductAction disabled={disabled || readOnly} onClick={() => resolve(false)}>{t('Load saved draft')}</ProductAction>
        <ProductAction disabled={disabled || readOnly} onClick={() => resolve(true)}>{t('Keep my edits')}</ProductAction>
      </> : <>
        {(!autoSaveOnly || phase === 'retry') && <ProductAction busy={phase === 'saving'} disabled={disabled || readOnly || (!dirty || !draft.canSave) && phase !== 'retry'} onClick={save}>
          {t(phase === 'retry' ? 'Retry save' : 'Save draft')}
        </ProductAction>}
        {status && <p className="v-muted text-sm" role="status">{t(status)}</p>}
      </>}
    </div>}
    <dialog ref={leavePrompt} className="v-card v-classroom-dialog" aria-label={t(leaveLabel)}
      onCancel={event => { event.preventDefault(); blocker.reset?.(); }}>
      <h2>{t(leaveLabel)}</h2>
      <p>{t('Keep editing to save the changes in this window.')}</p>
      <div className="v-classroom-actions">
        <ProductAction autoFocus onClick={() => blocker.reset?.()}>{t('Keep editing')}</ProductAction>
        <ProductAction onClick={() => blocker.proceed?.()}>{t('Leave editor')}</ProductAction>
      </div>
    </dialog>
  </>;
}
