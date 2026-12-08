import ProductAction from '@/components/ui/ProductAction';

export default function ClassroomDraftStatus({ draft, copy: t, leaveLabel = 'Leave classroom editor?' }) {
  const { phase, dirty, save, resolve, blocker, leavePrompt } = draft;
  return <>
    <div className="v-classroom-actions">
      {phase === 'conflict' ? <>
        <p role="alert">{t(draft.conflictCode === 'curriculum_source_changed' ?
          'The curriculum source changed. Choose the topic again to save this draft.' : 'This draft changed on another device.')}</p>
        <ProductAction onClick={() => resolve(false)}>{t('Load saved draft')}</ProductAction>
        <ProductAction onClick={() => resolve(true)}>{t('Keep my edits')}</ProductAction>
      </> : <>
        <ProductAction busy={phase === 'saving'} disabled={(!dirty || !draft.canSave) && phase !== 'retry'} onClick={save}>
          {t(phase === 'retry' ? 'Retry save' : 'Save draft')}
        </ProductAction>
        <p className="v-muted text-sm" role="status">{t(phase === 'saving' ? 'Saving…' : phase === 'retry' ?
          'Save could not be confirmed.' : dirty ? 'Unsaved changes' : 'Saved to your account')}</p>
      </>}
    </div>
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
