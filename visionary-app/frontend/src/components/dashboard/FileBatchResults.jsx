import { useState } from 'react';
import { Check, CircleAlert, Clock, RotateCcw, X } from 'lucide-react';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import ProductAction from '@/components/ui/ProductAction';
import { retryableRow } from '@/lib/fileBatch';
import './file-batch-results.css';

function summary(batch, t) {
  return t('{done} of {total} complete', {
    done: batch.rows.filter(row => row.status === 'complete').length, total: batch.rows.length,
  });
}

function operation(batch, t) {
  if (batch.action === 'star') return t(batch.starred ? 'Star' : 'Remove star');
  return t({ move: 'Move', trash: 'Move to trash', restore: 'Restore', delete: 'Delete forever' }[batch.action]);
}

function resultLabel(row, t) {
  if (row.status === 'pending') return t('Waiting');
  if (row.status === 'complete') return t('Complete');
  if (row.code === 'audience_changed') return t('Access changed. Review the move again.');
  if (row.code === 'folder_cycle') return t('A folder cannot be moved inside itself.');
  if (row.code === 'item_changed' || row.code === 'command_conflict') return t('Item changed. Review it again.');
  return retryableRow(row) ? t('Could not confirm. Retry to check.') : t('This item is no longer available.');
}

export function FileBatchSummary({ batch, busy, onReview, onDismiss, t }) {
  const failed = batch.rows.some(row => row.status === 'failed');
  const Icon = busy ? Clock : failed ? CircleAlert : Check;
  return <div className="file-batch-summary" role="region" aria-label={t('Batch results')} data-failed={failed || undefined}>
    <Icon className="file-batch-icon" size={18} aria-hidden="true" />
    <div role="status" aria-atomic="true">
      <strong>{operation(batch, t)}</strong>
      <span>{summary(batch, t)}</span>
    </div>
    {!busy && <>
      <button type="button" className="file-batch-review" onClick={onReview}>{t('Review results')}</button>
      <button type="button" className="file-batch-dismiss" aria-label={t('Close')} onClick={onDismiss}>
        <X size={16} aria-hidden="true" />
      </button>
    </>}
  </div>;
}

export function FileBatchDetail({ batch, online, busy, onRetry, onClose, t }) {
  const [confirm, setConfirm] = useState(false);
  const [ids, setIds] = useState(false);
  const attention = batch.rows.filter(row => row.status !== 'complete');
  const retryable = attention.filter(retryableRow);
  const finished = batch.rows.filter(row => row.status === 'complete');
  function retry() {
    if (batch.action === 'delete' && !confirm) {
      setConfirm(true);
      return;
    }
    setConfirm(false);
    onRetry();
  }
  return <>
    <DialogHeader>
      <DialogTitle>{t(confirm ? 'Delete selected items?' : 'Batch results')}</DialogTitle>
      <DialogDescription role="status" aria-atomic="true">{confirm
        ? t('This action cannot be undone.') + ' ' + t('{count} selected', { count: retryable.length })
        : operation(batch, t) + ' · ' + summary(batch, t)}</DialogDescription>
    </DialogHeader>
    <ul className="file-batch-list" tabIndex={0} aria-label={t('Batch results')}>
      {(confirm ? retryable : [...attention, ...finished]).map(row => {
        const Icon = row.status === 'complete' ? Check : row.status === 'failed' ? CircleAlert : Clock;
        return <li className="file-batch-item" key={row.id} data-status={row.status}>
          <Icon size={17} className="file-batch-icon" aria-hidden="true" />
          <div><bdi>{row.name}</bdi>
            {ids && <code dir="ltr">{row.id}</code>}
            {!confirm && <span>{resultLabel(row, t)}</span>}
          </div>
        </li>;
      })}
    </ul>
    <label className="file-batch-ids">
      <input type="checkbox" checked={ids} onChange={event => setIds(event.target.checked)} />{t('Show item IDs')}
    </label>
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="quiet" disabled={busy} onClick={confirm ? () => setConfirm(false) : onClose}>
        {t(confirm ? 'Cancel' : 'Done')}
      </ProductAction>
      {(busy || retryable.length > 0) && <ProductAction variant="primary" className={confirm ? 'files-danger' : undefined}
        busy={busy} disabled={!online} onClick={retry}>
        {!confirm && <RotateCcw size={16} aria-hidden="true" />}{t(confirm ? 'Delete forever' : 'Retry failed items')}
      </ProductAction>}
    </DialogFooter>
  </>;
}
