import { useEffect, useId, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { exportRows, gradebookCsv } from '@/lib/gradebookExport';
import { classroomStateName } from './ClassroomWorkPanels';

export default function GradebookDownload({ client, filters, classroom, t }) {
  const dialog = useRef(null);
  const title = useId();
  const request = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const filtered = filters.status !== 'all' || filters.assignmentId;
  useEffect(() => () => request.current?.abort(), [client, classroom.classId]);
  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setNotice('');
  }
  async function download(all) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice('');
    try {
      const selection = all ? { assignmentId: null, status: 'all' } : filters;
      const rows = await exportRows(client, classroom.classId, selection, controller.signal);
      controller.signal.throwIfAborted();
      if (!rows.length) {
        setNotice('No submitted work matches this selection.');
        return;
      }
      const csv = new Blob([gradebookCsv(rows, t, classroomStateName)], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(csv);
      link.download = all ? 'visionary-grades.csv' : 'visionary-grades-filtered.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      dialog.current?.close();
    } catch {
      if (!controller.signal.aborted) setNotice('Could not download grades. Try again.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <>
    <ProductAction aria-haspopup="dialog" variant="quiet" onClick={() => dialog.current.showModal()}>
      <Download size={16} aria-hidden="true" />{t('Download CSV')}
    </ProductAction>
    <dialog ref={dialog} className="class-code-dialog" aria-labelledby={title} onClose={cancel} onCancel={cancel}>
      <header><h2 id={title}>{t('Download grades')}</h2>
        <ProductAction variant="quiet" onClick={() => { cancel(); dialog.current.close(); }}>{t('Cancel')}</ProductAction>
      </header>
      <div className="teaching-comments-body">
        <strong dir="auto">{classroom.name}</strong>
        <p className="v-muted">{t('The CSV includes student names, assignments, submission status and scores. Keep this file private.')}</p>
        {filtered && <ProductAction variant="primary" disabled={busy} onClick={() => download(false)}>
          {t('Download filtered grades')}
        </ProductAction>}
        <ProductAction variant={filtered ? 'secondary' : 'primary'} disabled={busy} onClick={() => download(true)}>
          {t('Download all grades')}
        </ProductAction>
        {busy && <p role="status">{t('Preparing CSV…')}</p>}
        {notice && <p role="alert">{t(notice)}</p>}
      </div>
    </dialog>
  </>;
}
