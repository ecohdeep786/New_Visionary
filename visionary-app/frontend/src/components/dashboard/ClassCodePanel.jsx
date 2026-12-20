import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Ban, Check, Maximize2, RefreshCw } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import InviteValue from './InviteValue';

export default function ClassCodePanel({ classroom, client, reload, t }) {
  const dialog = useRef(null);
  const cancel = useRef(null);
  const trigger = useRef(null);
  const location = useLocation();
  const title = useId();
  const action = useClassroomCommand();
  const [presenting, setPresenting] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const [updated, setUpdated] = useState(null);
  const current = updated?.codeRevision > classroom.codeRevision ? updated : classroom;
  const code = current.joinCode;
  const conflict = confirming && confirming.revision !== current.codeRevision;
  const disabling = confirming?.kind === 'disable';

  useEffect(() => {
    if (location.hash === '#class-code') trigger.current?.focus();
  }, [location.key, location.hash]);

  function requestChange(kind) {
    setConfirming({ kind, revision: current.codeRevision });
    requestAnimationFrame(() => cancel.current?.focus());
  }
  function cancelChange() {
    setConfirming(null);
    requestAnimationFrame(() => dialog.current?.querySelector('[data-change="' + confirming.kind + '"]')?.focus());
  }
  async function change({ kind, revision }) {
    if (conflict || action.readOnly || action.busy) return;
    await action.run([current.classId, kind, revision].join(':'), async commandId => {
      const receipt = await client.changeCode(current.classId, { commandId, action: kind, expectedRevision: revision });
      const { classroom: saved } = await client.detail(current.classId);
      if (saved.codeRevision !== receipt.revision || saved.joinCode === code ||
        (saved.joinCode === null) !== (kind === 'disable')) throw Error();
      if (!dialog.current) return;
      setUpdated(saved);
      setConfirming(null);
      reload();
      requestAnimationFrame(() => dialog.current?.querySelector('.v-invite-value button, [data-enable]')?.focus());
    });
  }
  return <div className="class-access-code">
    <button ref={trigger} id="class-code" className="class-access-trigger" type="button" aria-haspopup="dialog" onClick={() => {
      setPresenting(true);
      dialog.current.showModal();
    }}>
      <span>{t(code ? 'Class code' : 'Class code is off')}</span>
      <Maximize2 size={16} aria-hidden="true" />
    </button>
    <dialog ref={dialog} className="class-code-dialog" aria-labelledby={title}
      onCancel={event => {
        if (action.busy || confirming) event.preventDefault();
        if (!action.busy && confirming) cancelChange();
      }} onClose={() => { setPresenting(false); setConfirming(null); setUpdated(null); }}>
      <header>
        <h2 id={title}>{t(confirming ? disabling ? 'Turn off class code?' : 'Reset class code?' : 'Class code')}</h2>
        {!confirming && <ProductAction variant="quiet" disabled={action.busy} onClick={() => dialog.current.close()}>{t('Done')}</ProductAction>}
      </header>
      {presenting && <div className="class-code-display">
        <strong dir="auto">{classroom.name}</strong>
        {confirming ? <>
          <p>{t('The current code will stop working. Students and pending requests stay in this class.')}</p>
          {conflict && <p role="alert">{t('The classroom record changed. Refresh and try again.')}</p>}
          {action.notice && <p role="alert" className="v-join-error">{t(action.notice)}</p>}
          <div className="v-classroom-actions">
            <ProductAction ref={cancel} disabled={action.busy} onClick={cancelChange}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" disabled={conflict || action.readOnly} busy={action.busy} onClick={() => change(confirming)}>
              {t(disabling ? 'Turn off' : 'Reset code')}
            </ProductAction>
          </div>
        </> : !code ? <>
          <p role="status">{t('Class code is off. Turn it on to get a new code.')}</p>
          {action.notice && <p className="v-join-error" role="alert">{t(action.notice)}</p>}
          <ProductAction data-enable variant="primary" disabled={action.readOnly} busy={action.busy}
            onClick={() => change({ kind: 'enable', revision: current.codeRevision })}>{t('Turn on class code')}</ProductAction>
        </> : <>
          {updated && <span className="class-saved" role="status"><Check size={16} aria-hidden="true" />{t('Class code updated.')}</span>}
          <InviteValue key={code} value={code} label="Join code" action="Copy class code" t={t} />
          <p className="v-muted">{t('Students use a class code to request access. You approve requests before they join.')}</p>
          {current.codeRevision != null && <div className="v-classroom-actions">
            <ProductAction variant="quiet" data-change="reset" disabled={action.readOnly} onClick={() => requestChange('reset')}>
              <RefreshCw size={16} aria-hidden="true" />{t('Reset class code')}
            </ProductAction>
            <ProductAction variant="quiet" data-change="disable" disabled={action.readOnly} onClick={() => requestChange('disable')}>
              <Ban size={16} aria-hidden="true" />{t('Turn off class code')}
            </ProductAction>
          </div>}
        </>}
      </div>}
    </dialog>
  </div>;
}
