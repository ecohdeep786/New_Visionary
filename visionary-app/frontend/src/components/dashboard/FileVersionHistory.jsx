import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Check, Download, LockKeyhole, LockKeyholeOpen, RotateCcw, Trash2, UploadCloud } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { DialogFooter } from '@/components/ui/dialog';
import { versionReview } from '@/lib/fileVersionHistory';
import './file-version-history.css';

const titles = { protect: 'Protect version {number}?', release: 'Remove protection from version {number}?', delete: 'Delete version {number} forever?' };
const choices = { protect: 'Protect version', release: 'Remove protection', delete: 'Delete version' };
const notices = { protect: 'Version protected', release: 'Protection removed', delete: 'Version deleted' };
const reasons = {
  comment: 'A pinned comment needs this version.',
  referenced: 'This version is still in use.',
  unavailable: 'Version changes are unavailable.',
};

export default function FileVersionHistory({
  detail, client, queryRoot, t, date, bytes, busy, setBusy, refresh, onUpload, onRestore, onDownload, onClose, children,
}) {
  const { item, capabilities } = detail;
  const owner = capabilities.manageVersions === true && item.kind === 'file' && !item.trashedAt && item.capability === 'owner';
  const history = useInfiniteQuery({
    queryKey: [...queryRoot, 'versions', item.id], enabled: owner, initialPageParam: null,
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always',
    queryFn: ({ pageParam, signal }) => client.versionHistory(item.id, pageParam, signal),
    getNextPageParam: last => last.before ?? undefined,
  });
  const [review, setReview] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const focus = useRef(null), heading = useRef(null), list = useRef(null);
  const pages = history.data?.pages ?? [];
  const head = pages[0]?.head;
  const stale = owner && pages.some(page => page.head !== head);
  const versions = owner ? pages.flatMap(page => page.versions) : detail.versions;
  const unavailable = owner && (history.isError || stale);
  const inFlight = busy || (owner && history.isFetching);
  const blocked = unavailable || inFlight;

  useEffect(() => {
    if (review) heading.current?.focus();
    else if (focus.current) {
      const target = list.current?.querySelector('[data-version-action="' + focus.current + '"]');
      (target ?? heading.current)?.focus();
      focus.current = null;
    }
  }, [review]);

  function choose(version, action) {
    if (!owner || blocked) return;
    focus.current = version.id + '-' + action;
    setFeedback(null);
    setReview(versionReview(item.id, head, version, action));
  }
  async function apply() {
    if (!review || !owner || busy || item.id !== review.itemId) return;
    setBusy(true);
    try {
      await client.manageVersion(review);
      setFeedback({ key: notices[review.command.action] });
    } catch (error) {
      setFeedback({ error: true, key: error?.code === 'history_changed'
        ? 'Version history changed. Review the latest versions.' : 'Your changes could not be saved. Try again.' });
    } finally {
      await refresh(item.id);
      setBusy(false);
      setReview(null);
    }
  }

  if (review && owner) {
    const { action, expectedHead, expectedSavings } = review.command;
    const removing = action === 'delete';
    return <>
      <section className="file-version-review" aria-labelledby="version-review-title">
        <h3 id="version-review-title" ref={heading} tabIndex={-1} aria-describedby="version-consequences">
          {t(titles[action], { number: review.revision })}
        </h3>
        <div className="files-version-copy">
          <strong dir="auto">{review.name}</strong>
          <span>{date(review.createdAt)} · {bytes(review.sizeBytes)}</span>
        </div>
        <div id="version-consequences">
          {removing ? <>
            <p>{t('No one can restore this version. It skips Trash. Version {number} stays current.', { number: expectedHead })}</p>
            <p>{expectedSavings ? t('Frees {size} of workspace storage.', { size: bytes(expectedSavings) })
              : t('Another version uses these bytes. Storage usage will stay the same.')}</p>
          </> : <p>{action === 'protect'
            ? t('This version stays in history and counts toward storage. Remove protection before permanently deleting the file or its folder.')
            : t('This keeps the version in history and allows deletion. Storage usage will stay the same.')}</p>}
        </div>
      </section>
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" disabled={busy} onClick={() => setReview(null)}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" className={removing ? 'files-danger' : undefined} busy={busy} onClick={apply}>
          {removing ? t('Delete forever') : t(choices[action])}
        </ProductAction>
      </DialogFooter>
    </>;
  }

  return <>
    {children}
    <p className="files-muted" tabIndex={-1} ref={heading} role={feedback?.error ? 'alert' : 'status'}>
      {feedback ? t(feedback.key) : t('Versions are kept in the order they were uploaded. Restoring an older version creates a new current version.')}
    </p>
    {capabilities.edit && <div className="files-versions-toolbar">
      <ProductAction variant="secondary" disabled={busy} onClick={() => onUpload(item)}><UploadCloud size={16} aria-hidden="true" />{t('Upload new version')}</ProductAction>
    </div>}
    {unavailable ? <div role="alert">
      <p>{t('Version history changed. Review the latest versions.')}</p>
      <ProductAction disabled={inFlight} onClick={() => history.refetch()}>{t('Try again')}</ProductAction>
    </div> : owner && history.isPending ? <p role="status">{t('Loading files…')}</p> :
      versions?.length ? <ol className="files-versions-list file-history" ref={list}>
        {versions.map(version => {
          const label = t('Version {number}', { number: version.revision });
          const alter = version.protected ? 'release' : 'protect';
          const Lock = version.protected ? LockKeyholeOpen : LockKeyhole;
          return <li key={version.id ?? version.revision} data-current={version.current || undefined}>
            <div className="file-history-row">
              <div className="files-version-copy">
                <strong>{label}
                  {version.current && <span className="files-current-badge"><Check size={13} aria-hidden="true" />{t('Current')}</span>}
                  {version.protected && <span className="files-current-badge"><LockKeyhole size={13} aria-hidden="true" />{t('Protected')}</span>}
                </strong>
                <span>{date(version.createdAt)} · {bytes(version.sizeBytes)}</span>
              </div>
              <div className="files-version-actions">
                <button type="button" className="files-icon-button" aria-label={t('Download version') + ' ' + version.revision} disabled={busy} onClick={() => onDownload(item, version)}><Download size={17} aria-hidden="true" /></button>
                {!version.current && capabilities.edit && <ProductAction variant="quiet" disabled={busy} onClick={() => onRestore(item, version)}>
                  <RotateCcw size={15} aria-hidden="true" />{t('Restore')}
                </ProductAction>}
              </div>
            </div>
            {owner && <div className="file-history-controls">
              {version.blocked !== 'unavailable' && <ProductAction variant="quiet" data-version-action={version.id + '-' + alter}
                aria-label={t(choices[alter]) + ' · ' + label} disabled={blocked} onClick={() => choose(version, alter)}>
                <Lock size={15} aria-hidden="true" />{t(choices[alter])}
              </ProductAction>}
              {!version.blocked && <ProductAction variant="quiet" className="file-history-remove" data-version-action={version.id + '-delete'}
                aria-label={t('Delete version') + ' · ' + label} disabled={blocked} onClick={() => choose(version, 'delete')}>
                <Trash2 size={15} aria-hidden="true" />{t('Delete version')}
              </ProductAction>}
              {reasons[version.blocked] && <span>{t(reasons[version.blocked])}</span>}
            </div>}
          </li>;
        })}
      </ol> : <p className="files-muted">{t('There are no versions yet.')}</p>}
    {owner && !unavailable && history.hasNextPage && <ProductAction variant="quiet" disabled={inFlight} onClick={() => history.fetchNextPage()}>
      {t('Show earlier versions')}
    </ProductAction>}
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="primary" disabled={busy} onClick={onClose}>{t('Done')}</ProductAction>
    </DialogFooter>
  </>;
}
