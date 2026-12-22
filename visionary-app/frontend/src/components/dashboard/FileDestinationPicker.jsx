import { useId, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, ChevronRight, ClipboardList, Clock, FolderOpen, Link2, LockKeyhole, Star, UsersRound } from 'lucide-react';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import { roleName } from './FileAccess';
import { folderChoices, folderPath, forbiddenDestinations, moveChange, moveConsent, reviewIdentity } from '@/lib/fileMoveReview';
import './file-destination-picker.css';

const changes = { loss: 'Loses access', change: 'Changes role', gain: 'Gains access', keep: 'Keeps access' };
const tabs = [['suggested', 'Suggested'], ['starred', 'Starred'], ['all', 'All locations']];

function AccessLine({ person, multiple, t }) {
  const change = moveChange(person);
  return <li className="file-move-person" data-change={change}>
    <div>
      <strong dir="auto">{person.recipientEmail}</strong>
      <span className="file-move-state">{t(changes[change])}</span>
    </div>
    <div className="file-move-roles">
      {person.before && <span>{t(roleName(person.before))}</span>}
      {change === 'change' && <><ArrowRight size={14} aria-hidden="true" /><span className="sr-only">{t('Changes to')}</span></>}
      {person.after && change !== 'keep' && <span>{t(roleName(person.after))}</span>}
      {person.direct && <span>· {t('Direct access')}</span>}
      {person.viaLink && <span>· {t('Via link')}</span>}
      {multiple && <span>· {t(person.includesRoot ? 'Including this folder · {count}' : 'Items inside · {count}', { count: person.itemCount })}</span>}
    </div>
  </li>;
}

function AccessReview({ review, t }) {
  const title = useId();
  const count = review.classworkCount;
  const links = review.links;
  const rows = useMemo(() => Object.keys(changes).flatMap(change =>
    review.people.filter(person => moveChange(person) === change)), [review.people]);
  const privateMove = !rows.length && !links.before && !links.after && !review.suspendedCount;
  if (privateMove && !count && !review.shortcutCount) return <p className="file-move-private" role="status">
    <LockKeyhole size={16} aria-hidden="true" />{t('Only you have access.')}
  </p>;
  return <section className="file-move-review" role="region" aria-labelledby={title}>
    <h3 id={title}><UsersRound size={17} aria-hidden="true" />{t('Access after moving')}</h3>
    {count > 0 && <div className="file-move-classwork">
      <ClipboardList size={17} aria-hidden="true" />
      <p><strong>{t(count === 1 ? 'Used in 1 assignment' : 'Used in {count} assignments', { count })}</strong>
        {t('Students who lose access cannot open the original from class.')}</p>
    </div>}
    {rows.length > 0 && <ul aria-label={t('People with access')}>{rows.map((row, i) =>
      <AccessLine key={i} person={row} multiple={review.itemCount > 1} t={t} />)}</ul>}
    {Boolean(links.before || links.after) && <div className="file-move-links">
      <Link2 size={16} aria-hidden="true" /><div>
        {links.gained > 0 && <p>{t('Links gaining access · {count}', { count: links.gained })}</p>}
        {links.lost > 0 && <p>{t('Links losing access · {count}', { count: links.lost })}</p>}
        {links.retained > 0 && <p>{t('Links keeping access · {count}', { count: links.retained })}</p>}
      </div>
    </div>}
    {review.shortcutCount > 0 && <p>{t('Opening a shortcut still requires access to the original.')}</p>}
    {review.suspendedCount > 0 && <p className="file-move-held">{t('Suspended permissions may become active again · {count}', { count: review.suspendedCount })}</p>}
    {privateMove && <p>{t('Only you have access.')}</p>}
  </section>;
}

export default function FileDestinationPicker({ folders, mode, item, destination, recent, busy, error, client,
  canReviewMoves, queryRoot, online, onSubmit, onCancel, onChoose, t }) {
  const moving = mode === 'move';
  const [tab, setTab] = useState('suggested');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(destination !== undefined ? destination || '' : moving ? item.parentId || '' : '');
  const [accepted, setAccepted] = useState(null);
  const tabId = useId(), listId = useId();
  const options = useRef(null);
  const byId = useMemo(() => new Map(folders.map(folder => [folder.id, folder])), [folders]);
  const blocked = useMemo(() => forbiddenDestinations(folders, item, mode), [folders, item, mode]);
  const choices = useMemo(() => folderChoices({ folders, byId, blocked, tab, query, recent }),
    [folders, byId, blocked, tab, query, recent]);
  const source = item.parentId && byId.get(item.parentId);
  const target = selected && byId.get(selected);
  const destinationPath = target ? folderPath(target, byId) : selected ? t('Folder unavailable') : t('My files');
  const current = moving && (item.parentId || '') === selected;
  const invalid = current || Boolean(selected && (!target || blocked.has(selected)));
  const inspect = moving && canReviewMoves === true && !invalid;
  const parentId = selected || null;
  const review = useQuery({
    queryKey: [...queryRoot, 'move-review', item.id, parentId],
    queryFn: ({ signal }) => client.reviewMove(item.id, parentId, signal),
    enabled: inspect && online, retry: false, gcTime: 0, staleTime: 0,
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const result = inspect && online && review.isSuccess && !review.isFetching ? review.data : null;
  const changed = result && result.expectedUpdatedAt !== item.updatedAt;
  const waiting = inspect && (!result || changed);
  const sharedDestination = !moving && mode !== 'shortcut' && target?.audience;
  const consent = result && !changed ? moveConsent(result) : null;
  const key = consent ? reviewIdentity(result) : sharedDestination?.fingerprint || null;
  const selectedBlocked = !online || invalid || waiting || (moving && typeof canReviewMoves !== 'boolean') || Boolean(key && accepted !== key);
  const choose = id => {
    if (busy || blocked.has(id)) return;
    setSelected(id);
    setAccepted(null);
    onChoose();
  };
  const first = choices.some(folder => folder.id === selected && !folder.blocked) ? selected : '';
  function navigateOptions(event) {
    const rows = [...options.current.querySelectorAll('[role="option"]:enabled')];
    const index = rows.indexOf(event.target);
    const target = { Home: 0, End: rows.length - 1, ArrowDown: Math.min(rows.length - 1, index + 1), ArrowUp: Math.max(0, index - 1) }[event.key];
    if (typeof target !== 'number') return;
    event.preventDefault();
    rows[target]?.focus();
  }
  function activateTab(name) {
    setQuery('');
    setTab(name);
  }
  function moveTab(event, i) {
    const positions = { Home: 0, End: tabs.length - 1, ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length };
    const index = positions[event.key];
    if (typeof index !== 'number') return;
    event.preventDefault();
    activateTab(tabs[index][0]);
    event.currentTarget.parentElement.children[index].focus();
  }
  async function submit(event) {
    event.preventDefault();
    if (busy || selectedBlocked) return;
    setAccepted(null);
    const retry = await onSubmit(parentId, sharedDestination?.fingerprint || null, result);
    if (retry && inspect) await review.refetch();
  }
  return <form className="files-dialog-form files-picker file-destination" onSubmit={submit}>
    <DialogHeader className="file-destination-header">
      <DialogTitle>{moving ? t('Move to') : mode === 'copy' ? t('Copy to') : t('Add shortcut to {name}', { name: item.name })}</DialogTitle>
      <DialogDescription className="file-destination-name"><bdi>{item.name}</bdi></DialogDescription>
    </DialogHeader>
    {moving && <div className="file-current-path">
      <span>{t('Current location')}</span>
      <bdi>{source ? folderPath(source, byId) : item.parentId ? t('Folder unavailable') : t('My files')}</bdi>
    </div>}
    <div className="files-picker-tabs" role="tablist" aria-label={t('Select a folder')}>
      {tabs.map(([key, label], i) => <button key={key} type="button" role="tab" id={tabId + key} disabled={busy}
        aria-controls={listId} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} className="files-picker-tab"
        onKeyDown={event => moveTab(event, i)} onClick={() => activateTab(key)}>{t(label)}</button>)}
    </div>
    <SearchField value={query} onValueChange={next => { setQuery(next); if (next.trim()) setTab('all'); }}
      label={t('Search folders')} clearLabel={t('Clear search')} inputProps={{ maxLength: 180, disabled: busy,
        onKeyDown: event => {
          if (event.key === 'Enter' || event.key === 'ArrowDown') {
            event.preventDefault();
            options.current.querySelector('[role="option"]:enabled:not([data-root])')?.focus();
          }
        } }} />
    <div role="tabpanel" className="file-destination-panel" aria-labelledby={tabId + tab} id={listId}>
      <div className="files-picker-list" ref={options} role="listbox" aria-label={t('Select a folder')} onKeyDown={navigateOptions}>
        <button type="button" role="option" data-root="true" disabled={busy} aria-selected={selected === ''} tabIndex={!first ? 0 : -1}
          className="files-picker-row" data-active={selected === '' || undefined} onClick={() => choose('')}>
          <FolderOpen size={18} aria-hidden="true" /><span><strong>{t('My files')}</strong><small>{t('Root folder')}</small></span>
          {selected === '' && <Check size={17} aria-hidden="true" />}
        </button>
        {choices.map(folder => <button key={folder.id} type="button" role="option" aria-selected={selected === folder.id}
          aria-disabled={folder.blocked || undefined} disabled={busy || folder.blocked} tabIndex={first === folder.id ? 0 : -1}
          className="files-picker-row" data-active={selected === folder.id || undefined} data-color={folder.color || undefined}
          onClick={() => choose(folder.id)}>
          <FolderOpen size={18} aria-hidden="true" />
          <span><strong dir="auto">{folder.name}</strong>
            <small>{folder.blocked ? t('A folder cannot be moved inside itself.') : folder.parentId ? folder.path : t('My files')}</small>
          </span>
          {folder.recent ? <Clock aria-label={t('Recent')} role="img" size={15} /> : folder.starred && <Star aria-label={t('Starred')} role="img" size={15} />}
          {selected === folder.id && <Check size={17} aria-hidden="true" />}
        </button>)}
      </div>
      {!choices.length && <p role="status" className="files-muted files-picker-empty">{query ? t('No results') : t('No folders available.')}</p>}
    </div>
    <div className="file-destination-path">
      <ChevronRight size={16} aria-hidden="true" /><span dir="auto">{t('Destination')} · {destinationPath}</span>
    </div>
    {!online && <p role="alert" className="files-dialog-error">{t('Check your connection and try again.')}</p>}
    {inspect && online && (review.isError ? <div className="file-review-retry">
      <p role="alert">{t('Access could not be checked. The item has not moved.')}</p>
      <ProductAction variant="quiet" type="button" onClick={() => review.refetch()}>{t('Try again')}</ProductAction>
    </div> : changed ? <p role="alert" className="files-dialog-error">{t('The item changed. Reopen it to review the latest version.')}</p>
      : !result ? <p className="file-move-private" role="status">{t('Checking access…')}</p>
        : <AccessReview review={result} t={t} />)}
    {sharedDestination && <div className="file-move-warning">
      <strong>{t('This folder is shared')}</strong>
      <p>{t('People with access to this folder also get access to this item and its contents.')}</p>
      <p>{t(sharedDestination.people === 1 ? '1 person' : '{people} people', sharedDestination)}
        {' · '}{t(sharedDestination.links === 1 ? '1 link' : '{links} links', sharedDestination)}
        {' · '}{t(roleName(sharedDestination.role))}</p>
    </div>}
    {key && <label className="file-accept-access"><input type="checkbox" checked={accepted === key} disabled={busy}
      onChange={event => setAccepted(event.target.checked ? key : null)} />
      {t(consent === 'changes' ? 'Confirm access changes' : 'Allow this access')}</label>}
    {error && <p className="files-dialog-error" role="alert">{error}</p>}
    <DialogFooter className="files-dialog-actions">
      <ProductAction variant="quiet" type="button" disabled={busy} onClick={onCancel}>{t('Cancel')}</ProductAction>
      <ProductAction variant="primary" type="submit" busy={busy} disabled={selectedBlocked}>{moving ? t('Move here') : mode === 'copy' ? t('Copy here') : t('Add shortcut here')}</ProductAction>
    </DialogFooter>
  </form>;
}
