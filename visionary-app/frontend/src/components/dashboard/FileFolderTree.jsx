import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Folder, FolderOpen, FolderTree } from 'lucide-react';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import ProductAction from '@/components/ui/ProductAction';
import { directoryAncestors, directoryKey, directoryMatch, directoryRows, fileDirectory } from '@/lib/fileDirectory';
import './file-folder-tree.css';

function focusNode(node) {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

function Branches({ tree, current, onOpen, t, autoFocus }) {
  const hint = useId();
  const refs = useRef(new Map()), container = useRef(null);
  const typeAhead = useRef({ at: 0, text: '' });
  const pendingFocus = useRef(autoFocus);
  const path = useMemo(() => directoryAncestors(tree, current), [tree, current]);
  const location = JSON.stringify([...path, current]);
  const prior = useRef(location);
  const [expanded, setExpanded] = useState(() => new Set(path));
  const [active, setActive] = useState(current);
  const rows = useMemo(() => directoryRows(tree, expanded), [tree, expanded]);
  const tabStop = rows.some(row => row.id === active) ? active
    : rows.some(row => row.id === current) ? current : rows[0]?.id;

  // Open ancestors on navigation, including Back/Forward. A background
  // refresh of the same path must respect a deliberate collapse.
  useLayoutEffect(() => {
    if (location === prior.current) return;
    prior.current = location;
    if (current) {
      setExpanded(previous => new Set([...previous, ...path]));
      setActive(current);
      pendingFocus.current = container.current?.contains(document.activeElement);
    }
  }, [location, path, current]);
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    focusNode(refs.current.get(tabStop));
  }, [tabStop, rows]);

  function toggle(id) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function keyDown(event, row, index) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const command = directoryKey(rows, index, event.key);
    if (command) {
      event.preventDefault();
      typeAhead.current.text = '';
      if (command.toggle) toggle(row.id);
      if (command.focus) focusNode(refs.current.get(command.focus));
      if (command.open) onOpen(row.id);
    } else if (event.key.length === 1) {
      event.preventDefault();
      const now = event.timeStamp;
      const last = typeAhead.current;
      const text = now - last.at < 700 && last.text !== event.key ? last.text + event.key : event.key;
      typeAhead.current = { at: now, text };
      const id = directoryMatch(rows, index, text);
      if (id) focusNode(refs.current.get(id));
    }
  }
  return <>
    <span id={hint} className="sr-only">{t('Use arrow keys to browse folders and Enter to open one.')}</span>
    <div ref={container} className="file-folder-tree" role="tree" aria-label={t('Folders')} aria-describedby={hint}>
      {rows.map((row, index) => {
        const Icon = row.id === current || row.expanded ? FolderOpen : Folder;
        return <div key={row.id} role="treeitem" tabIndex={row.id === tabStop ? 0 : -1}
          ref={el => { if (el) refs.current.set(row.id, el); else refs.current.delete(row.id); }}
          aria-label={row.name} aria-current={row.id === current ? 'location' : undefined}
          aria-expanded={row.expanded} aria-selected={row.id === current} aria-level={row.level}
          aria-posinset={row.position} aria-setsize={row.size} style={{ '--indent': Math.min(row.level - 1, 5) }}
          onFocus={() => setActive(row.id)} onKeyDown={event => keyDown(event, row, index)}
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true });
            if (event.target.closest('[data-disclosure]')) toggle(row.id);
            else onOpen(row.id);
          }}>
          {row.expanded !== undefined && <span data-disclosure="" aria-hidden="true">
            {row.expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </span>}
          <Icon size={17} aria-hidden="true" />
          <span className="file-folder-label" dir="auto" title={row.name}>{row.name}</span>
        </div>;
      })}
    </div>
  </>;
}

function DirectoryData({ client, queryRoot, workspaceId, t, ...props }) {
  const result = useQuery({
    queryKey: [...queryRoot, 'folders'], queryFn: ({ signal }) => client.folders(signal),
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: 'always',
    refetchInterval: query => query.state.error ? false : 30000,
  });
  const tree = useMemo(() => fileDirectory(result.data || [], workspaceId), [result.data, workspaceId]);
  if (result.isError) return <>
    <p role="alert">{t('Files could not be loaded.')}</p>
    <ProductAction onClick={() => result.refetch()}>{t('Try again')}</ProductAction>
  </>;
  if (!result.isFetchedAfterMount || result.isPending) return <p role="status">{t('Loading files…')}</p>;
  if (!tree.roots.length) return <p role="status">{t('No folders available.')}</p>;
  return <Branches {...props} tree={tree} t={t} />;
}

function Directory({ online, available, t, ...props }) {
  if (!online || !available) return <p role="status">{t(online ? 'Files could not be loaded.' : 'Reconnect to load your files.')}</p>;
  return <DirectoryData {...props} t={t} />;
}

export function FileFolderDialog({ onClose, t, ...props }) {
  return <>
    <DialogHeader>
      <DialogTitle>{t('Folders')}</DialogTitle>
      <DialogDescription>{t('My files')}</DialogDescription>
    </DialogHeader>
    <div className="file-tree-branches file-folder-browser"><Directory {...props} t={t} autoFocus /></div>
    <DialogFooter className="files-dialog-actions"><ProductAction onClick={onClose}>{t('Close')}</ProductAction></DialogFooter>
  </>;
}

export default function FileFolderTree({ t, ...props }) {
  const id = useId();
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  return <div className="file-tree" onKeyDown={event => {
    if (open && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button type="button" className="files-nav-item" aria-expanded={open} aria-controls={open ? id : undefined}
      ref={trigger} onClick={() => setOpen(value => !value)}>
      <FolderTree size={18} aria-hidden="true" />{t('Folders')}<ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && <div className="file-tree-branches" id={id}><Directory {...props} t={t} /></div>}
  </div>;
}
