import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronDown, FolderOpen, Search, Users } from 'lucide-react';
import { fileSearchPerson, personIssue, searchPeople } from '@/lib/fileSearch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';

const initial = {
  q: '', title: '', scope: 'all', type: 'all', date: 'any', from: '', to: '',
  view: 'home', folder: null, recursive: true, starred: false, owner: 'any', people: {},
};

function SearchFolderPicker({ t, client, queryRoot, selected, onPick, onCancel }) {
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 220);
    return () => clearTimeout(timer);
  }, [text]);
  const folders = useInfiniteQuery({
    queryKey: [...queryRoot, 'search-folders', term],
    queryFn: ({ pageParam, signal }) => client.list({
      view: 'home', type: 'folder', q: term, scope: 'name', sort: 'name', paths: true, after: pageParam,
    }, signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always',
    initialPageParam: null, getNextPageParam: page => page.nextCursor || undefined,
  });
  const loading = text.trim() !== term || folders.isPending;
  const rows = !loading && folders.isSuccess ? folders.data.pages.flatMap(page => page.items) : [];
  return <>
    <DialogHeader>
      <DialogTitle>{t('Choose a folder')}</DialogTitle>
      <DialogDescription>{t('Search your folders and those shared with you.')}</DialogDescription>
    </DialogHeader>
    <SearchField inputRef={input} value={text} onValueChange={setText} label={t('Find a folder')}
      clearLabel={t('Clear search')} inputProps={{ maxLength: 100 }} />
    <div className="file-search-folders" aria-busy={loading || folders.isFetching}>
      {loading ? <p role="status">{t('Loading folders…')}</p> : folders.isError ? <div role="alert">
        <p>{t(folders.error.code === 'file_search_unavailable' ? 'Advanced search is unavailable in this workspace.' : 'Could not load folders.')}</p>
        <ProductAction onClick={() => folders.refetch()}>{t('Try again')}</ProductAction>
      </div> : !rows.length ? <p role="status">{t('No folders found.')}</p> :
        <ul>{rows.map(folder => <li key={folder.id}>
          <button type="button" aria-current={selected === folder.id ? 'location' : undefined} onClick={() => onPick(folder)}>
            <FolderOpen aria-hidden="true" size={20} />
            <span><strong dir="auto">{folder.name}</strong>
              <small>{[t(folder.shared ? 'Shared with me' : 'My files'), ...folder.parentNames].join(' / ')}</small>
            </span>
            {folder.id === selected && <Check aria-hidden="true" size={18} />}
          </button>
        </li>)}</ul>}
      {folders.isSuccess && !loading && folders.hasNextPage &&
        <ProductAction busy={folders.isFetchingNextPage} onClick={() => folders.fetchNextPage()}>{t('Load more')}</ProductAction>}
    </div>
    <DialogFooter><ProductAction variant="quiet" onClick={onCancel}><ArrowLeft size={17} aria-hidden="true" />{t('Back')}</ProductAction></DialogFooter>
  </>;
}

export default function FileAdvancedSearch({ t, locale, client, queryRoot, seed, typeOptions, dateOptions, ownerOptions, onClose, onApply }) {
  const [draft, setDraft] = useState(() => ({ ...initial, ...seed.values }));
  const [picking, setPicking] = useState(false);
  const [showPeople, setShowPeople] = useState(() => Boolean(draft.people.from || draft.people.to || draft.people.creator));
  const [error, setError] = useState(null);
  const form = useRef(null);
  const location = useRef(null);

  function change(fields) {
    setDraft(previous => ({ ...previous, ...fields }));
    setError(null);
  }
  function reset() {
    change(initial);
    setShowPeople(false);
    form.current?.elements.namedItem('file-q')?.focus();
  }
  function chooseFolder(folder) {
    if (folder) change({
      folder: folder.id, folderName: folder.name, view: folder.shared ? 'shared' : 'my', recursive: true,
    });
    setPicking(false);
    requestAnimationFrame(() => location.current?.focus());
  }
  function submit(event) {
    event.preventDefault();
    function reject(field, message) {
      if (field.startsWith('person-')) setShowPeople(true);
      setError({ field, message });
      requestAnimationFrame(() => form.current?.elements.namedItem('file-' + field)?.focus());
    }
    const custom = draft.date === 'custom';
    if (custom && !(draft.from || draft.to)) return reject('from', 'Choose a start or end date.');
    if (custom && draft.from && draft.to && draft.from > draft.to) return reject('to', 'Choose an end date on or after the start date.');
    const people = {};
    for (const field of Object.keys(searchPeople)) {
      if (field === 'owner' ? draft.owner !== 'person' : !draft.people[field]?.trim()) continue;
      people[field] = fileSearchPerson(draft.people[field] || '');
      if (!people[field]) return reject('person-' + field, personIssue);
    }
    if (people.from === 'me' && people.to === 'me') return reject('person-to', 'Choose a different sender or recipient.');
    const tree = draft.folder ? draft.recursive : ['my', 'shared'].includes(draft.view);
    onApply({
      q: draft.q.trim(), title: draft.title.trim(), type: draft.type, scope: draft.scope,
      owner: draft.owner === 'person' ? 'any' : draft.owner,
      date: draft.date, from: custom ? draft.from : null, to: custom ? draft.to : null,
      folder: draft.folder, view: draft.view, depth: tree ? 'tree' : null, star: draft.starred ? '1' : null,
    }, people);
  }
  function state(field) {
    return {
      name: 'file-' + field, 'aria-invalid': error?.field === field || undefined,
      'aria-describedby': error?.field === field ? 'file-search-error' : undefined,
    };
  }
  function options(values) {
    return values.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>);
  }
  function person(field) {
    return <label className="file-search-field">
      {t(field === 'owner' ? 'Owner email' : searchPeople[field])}
      <input {...state('person-' + field)} inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
        placeholder={t('Email address or “me”')} value={draft.people[field] || ''} maxLength={254}
        onChange={event => change({ people: { ...draft.people, [field]: event.target.value } })} />
    </label>;
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="files-dialog file-advanced-search" lang={locale}
      onOpenAutoFocus={event => {
        if (seed.focus === 'owner') { event.preventDefault(); form.current?.elements.namedItem('file-person-owner')?.focus(); }
        if (seed.focus === 'location') { event.preventDefault(); location.current?.focus(); }
      }}
      onCloseAutoFocus={event => { event.preventDefault(); seed.trigger?.focus(); }}
      onEscapeKeyDown={event => { if (picking) { event.preventDefault(); chooseFolder(); } }}>
      {picking ? <SearchFolderPicker client={client} t={t} queryRoot={queryRoot} selected={draft.folder} onPick={chooseFolder} onCancel={() => chooseFolder()} /> :
        <form onSubmit={submit} ref={form} autoComplete="off">
          <DialogHeader>
            <DialogTitle>{t('Advanced search')}</DialogTitle>
            <DialogDescription>{t('Only items you can access appear in results.')}</DialogDescription>
          </DialogHeader>
          <div className="file-search-fields">
            <label className="file-search-field">{t('Contains the words')}
              <input {...state('q')} value={draft.q} maxLength={100} onChange={event => change({ q: event.target.value })} />
            </label>
            <label className="file-search-field">{t('Item name')}
              <input value={draft.title} maxLength={100} onChange={event => change({ title: event.target.value })} />
            </label>
            <label className="file-search-field">{t('Type')}
              <select value={draft.type} onChange={event => change({ type: event.target.value })}>{options(typeOptions)}</select>
            </label>
            <label className="file-search-field">{t('Date modified')}
              <select value={draft.date} onChange={event => change({ date: event.target.value })}>
                {options([...dateOptions, ['custom', 'Custom range']])}
              </select>
            </label>
            {draft.date === 'custom' && <>
              <label className="file-search-field">{t('Start date')}
                <input {...state('from')} type="date" min="0001-01-01" max="9999-12-31" value={draft.from} onChange={event => change({ from: event.target.value })} />
              </label>
              <label className="file-search-field">{t('End date')}
                <input {...state('to')} type="date" min="0001-01-01" max="9999-12-31" value={draft.to} onChange={event => change({ to: event.target.value })} />
              </label>
            </>}
            <label className="file-search-field">{t('Location')}
              <select ref={location} value={draft.folder ? 'folder' : draft.view} onChange={event => {
                const view = event.target.value;
                if (view === 'pick') { setPicking(true); return; }
                if (view !== 'folder') change({ view, folder: null });
              }}>
                {options([['home', 'Everywhere'], ['my', 'My files'], ['shared', 'Shared with me'], ['trash', 'Trash'],
                  ['recent', 'Recent'], ...(seed.values.view === 'requests' ? [['requests', 'Access requests']] : [])])}
                {draft.folder && <option value="folder">{draft.folderName || t('Current folder')}</option>}
                <option value="pick">{t('Choose a folder…')}</option>
              </select>
            </label>
            <label className="file-search-field">{t('Owner')}
              <select value={draft.owner} onChange={event => change({ owner: event.target.value })}>
                {options([...ownerOptions, ['person', 'Specific person']])}
              </select>
            </label>
            {draft.owner === 'person' && person('owner')}
            <div className="file-search-checks">
              <label><input type="checkbox" checked={draft.starred} onChange={event => change({ starred: event.target.checked })} />{t('Starred')}</label>
              {draft.folder && <label><input type="checkbox" checked={draft.recursive}
                onChange={event => change({ recursive: event.target.checked })} />{t('Include subfolders')}</label>}
              <label><input type="checkbox" checked={draft.scope === 'name'} onChange={event => change({ scope: event.target.checked ? 'name' : 'all' })} />{t('Search names only')}</label>
            </div>
            <button type="button" className="file-search-people" aria-expanded={showPeople} aria-controls="file-search-people"
              onClick={() => setShowPeople(value => !value)}>
              <Users size={17} aria-hidden="true" />{t('Creator and sharing')}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            <div id="file-search-people" hidden={!showPeople}>
              {person('creator')}{person('from')}{person('to')}
              <p>{t('Use exact addresses. You can search recipients on files you own. People filters clear when you reload.')}</p>
            </div>
            <p className="file-search-coverage">{t('Search checks names, descriptions and the first 64 KiB of text, Markdown, CSV and JSON files. Preview older text files once to include them.')}</p>
            {error && <p role="alert" id="file-search-error" className="files-dialog-error">{t(error.message)}</p>}
          </div>
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" onClick={reset}>{t('Reset')}</ProductAction>
            <ProductAction onClick={onClose}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit"><Search size={16} aria-hidden="true" />{t('Search')}</ProductAction>
          </DialogFooter>
        </form>}
    </DialogContent>
  </Dialog>;
}
