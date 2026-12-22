import { useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HomeSearchHost } from './homeSearchHost';
import botAvif from '@/assets/brand/visionary-bot.avif';
import botWebp from '@/assets/brand/visionary-bot.webp';
import { Link, useNavigate } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, FileSearch, Search, X } from 'lucide-react';
import { homeFileDestination } from '@/lib/fileSearch';
import { workspaceFilesCopy } from '@/lib/workspaceFilesCopy';
import { homeActivityCopy } from '@/lib/homeActivityCopy';
import { collectActivityPages, loadActivity, matchesHome, nextActivityPage, recentWork } from '@/lib/homeActivity';
import { dateLocale } from '@/lib/datetime';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { classroomLink } from '@/services/classroomClient';
import { HomeClassArtwork, HomeSubjectArtwork, HomeReadingArtwork } from '@/components/student/HomeArtwork';
import { WorkspaceAppLogo } from './WorkspaceAppLogos';
import { workspaceApps } from './WorkspaceAppLauncher';
import './home-workspace.css';

const apps = workspaceApps.filter(item => item.available && item.to);
const names = Object.fromEntries(apps.map(app => [app.key, app.label]));
function displayName(item, appText, text) {
  if (item.kind === 'visit') return appText(item.name);
  if (item.kind === 'conversation' && item.name === 'Direct message') return text('direct');
  if (item.kind === 'conversation' && item.name === 'Notes to self') return text('self');
  return item.name;
}

function taggedWork(item, text, appText, tools) {
  const local = tools.find(tool => tool.key === item.app);
  if (local) return { to: local.to, name: local.label, app: item.app, detail: text('visited'), icon: <local.icon size={24} aria-hidden="true" /> };
  const label = appText(names[item.app]);
  const action = item.action === 'libraryUpdate' ? 'updated' : item.action;
  const verb = action === 'available' ? '' : text(action);
  const summary = ['updated', 'opened', 'created'].includes(action)
    ? text(action + 'In', { app: label })
    : [item.kind !== 'visit' && label, verb].filter(Boolean).join(' · ');
  return {
    to: item.to, name: displayName(item, appText, text), app: item.app,
    detail: [summary, item.shared && text('shared')].filter(Boolean).join(' · '),
    icon: <WorkspaceAppLogo app={item.app} />,
  };
}

function useWorkQuery(work, q, app, enabled) {
  return useInfiniteQuery({
    queryKey: [...work.queryKey, 'find', q, app],
    initialPageParam: undefined, getNextPageParam: q ? () => undefined : nextActivityPage, select: collectActivityPages,
    queryFn: ({ signal, pageParam }) => loadActivity(work.client, { q, app, limit: 50, after: pageParam }, signal),
    enabled: enabled && work.enabled && work.hostedFiles && Boolean(work.history.data) && !work.history.data.legacy && !work.history.isError,
    gcTime: 0, retry: false, staleTime: 0, refetchOnWindowFocus: 'always',
    refetchInterval: query => query.state.error ? false : 15000,
  });
}

function findLearning({ classrooms, readings, subjects }, query, t) {
  const rows = [];
  const learn = id => '/dashboard/learn?' + new URLSearchParams({ node: id });
  for (const room of classrooms || []) {
    if (matchesHome(query, room.name, room.subject, t('classroom'))) rows.push({
      name: room.name, detail: [t('classroom'), room.subject].filter(Boolean).join(' · '),
      to: classroomLink(room.classId), icon: <HomeClassArtwork room={room} />,
    });
    for (const task of room.assignments || []) {
      if (matchesHome(query, task.title, room.name, t('assignment'))) rows.push({
        name: task.title, detail: t('assignment') + ' · ' + room.name,
        to: classroomLink(room.classId, { assignment: task.assignmentId, submission: task.submissionId }),
        icon: <HomeClassArtwork room={room} />,
      });
    }
  }
  for (const item of subjects || []) {
    if (item?.id && matchesHome(query, item.title, t('subject'))) rows.push({
      name: item.title, detail: t('subject'), to: learn(item.id), icon: <HomeSubjectArtwork subject={item} />,
    });
  }
  for (const item of readings || []) {
    if (item?.nodeId && matchesHome(query, item.title, item.trail?.[0]?.title, t('topic'))) rows.push({
      name: item.title, detail: t('topic'), to: learn(item.nodeId), icon: <HomeReadingArtwork reading={item} />,
    });
  }
  return rows;
}

function Entry({ row }) {
  return <>
    <span className="hw-icon" aria-hidden="true">{row.icon}</span>
    <span className="hw-caption">
      <b dir="auto">{row.name}</b>
      {row.detail && <span dir="auto">{row.detail}</span>}
    </span>
  </>;
}

export function HomeSearch(props) {
  const host = useContext(HomeSearchHost);
  const { role, locale } = props.work;
  if (role !== 'student' && role !== 'teacher') return <WorkspaceSearch {...props} />;
  return <>
    <Link className="home-ask" to="/dashboard/ask">
      <picture aria-hidden="true">
        <source type="image/avif" srcSet={botAvif} />
        <img src={botWebp} alt="" width={1400} height={1774} />
      </picture>
      <span>{homeActivityCopy(locale)('askVisionary')}</span>
    </Link>
    {host && createPortal(<WorkspaceSearch {...props} />, host)}
  </>;
}

function WorkspaceSearch({ work, ...learning }) {
  const id = useId();
  const input = useRef(null);
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [ready, setReady] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState('');
  const [issue, setIssue] = useState('');
  const q = value.trim();
  const localOnly = /[@:?#]/u.test(q);
  const pending = Boolean(q) && ready !== q;
  const t = homeActivityCopy(work.locale);
  const appText = workspaceAppsCopy(work.locale);
  const results = useWorkQuery(work, open && !pending && !localOnly ? ready : '', '',
    open && !localOnly && Boolean(ready) && !pending && Boolean(q));
  const legacy = work.history.data?.legacy || !work.hostedFiles;
  const busy = !localOnly && !legacy && (pending || results.isFetching || work.history.isLoading);
  // A fresh search can legitimately remove a title that is still present in
  // an older activity response (rename, revocation, trash or grant expiry).
  const matches = !q || legacy || localOnly ? work.rows : !pending && !results.isError && !results.isPaused &&
    !work.history.isPaused && work.enabled && !work.history.isError ? results.data?.items || [] : [];
  const rows = [];
  const seen = new Set();
  const add = row => {
    if (seen.has(row.to)) return;
    seen.add(row.to);
    rows.push(row);
  };
  if (open) {
    if (q) {
      for (const app of apps) {
        if (matchesHome(q, appText(app.label), app.label)) add({
          name: appText(app.label), detail: appText(app.description), icon: <WorkspaceAppLogo app={app.key} />, app: app.key, to: app.to,
        });
      }
      for (const tool of work.tools) {
        if (matchesHome(q, tool.label, tool.key)) add({
          name: tool.label, icon: <tool.icon size={24} aria-hidden="true" />, to: tool.to,
        });
      }
      findLearning(learning, q, t).forEach(add);
    }
    for (const item of matches) {
      const row = taggedWork(item, t, appText, work.tools);
      if (!q || matchesHome(q, row.name, row.detail)) add(row);
      if (!q && rows.length === 5) break;
    }
    if (!q && !rows.length) {
      for (const app of apps) add({ name: appText(app.label), detail: appText(app.description),
        app: app.key, to: app.to, icon: <WorkspaceAppLogo app={app.key} /> });
    }
    if (q && work.usage && q.length <= 100 && (!busy || results.isSuccess)) add({ name: t('searchMore'), detail: q, app: 'files',
      to: 'search-files', inFile: true, icon: <FileSearch size={22} /> });
  }
  const selected = rows.findIndex(row => row.to === highlight);

  useEffect(() => {
    const timer = setTimeout(() => setReady(q), 240);
    return () => clearTimeout(timer);
  }, [q]);
  useEffect(() => {
    if (open && selected >= 0) document.getElementById(id + '-' + selected)?.scrollIntoView({ block: 'nearest' });
  }, [open, id, selected]);
  useEffect(() => {
    function focus(event) {
      if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented ||
        event.target.closest('input,textarea,select,[contenteditable],[role="dialog"],[role="menu"]') ||
        document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      input.current?.focus();
      setOpen(true);
    }
    document.addEventListener('keydown', focus);
    return () => document.removeEventListener('keydown', focus);
  }, []);
  function close() { setIssue(''); setOpen(false); setHighlight(''); }
  function choose(row) {
    if (!row) return;
    const destination = row.inFile ? homeFileDestination(q, work.fileSearch) : row;
    if (destination.issue) { setIssue(workspaceFilesCopy(work.locale)(destination.issue)); return; }
    close();
    navigate(destination.to, { state: row.app ? work.state : undefined });
  }
  function keyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (open) close();
      else setValue('');
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      setOpen(true);
      if (!rows.length) return;
      const next = event.key === 'ArrowDown' ? (selected + 1) % rows.length : selected < 1 ? rows.length - 1 : selected - 1;
      setHighlight(rows[next].to);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (selected !== -1) choose(rows[selected]);
      else if (q && (!busy || !rows[0]?.inFile)) choose(rows[0]);
    }
  }
  return <div role="search" className="hw-search" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <div className="hw-field">
      <Search size={19} aria-hidden="true" />
      <input type="text" role="combobox" aria-label={t('search')} placeholder={t('prompt')} ref={input}
        maxLength={120} value={value} autoComplete="off" spellCheck="false" enterKeyHint="search"
        aria-expanded={open} aria-controls={open ? id : undefined} aria-autocomplete="list"
        aria-activedescendant={selected >= 0 ? id + '-' + selected : undefined}
        onChange={event => { setIssue(''); setValue(event.target.value); setOpen(true); setHighlight(''); }}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={keyDown} />
      {value ? <button type="button" aria-label={t('clear')} onClick={() => {
        setIssue(''); setValue(''); setReady(''); setHighlight(''); input.current?.focus(); setOpen(true);
      }}><X size={17} /></button> : <kbd aria-hidden="true">/</kbd>}
    </div>
    {open && <div className="hw-popover">
      <div className="hw-search-summary" role="status">
        {issue || (busy ? t('working') : rows.length ? (q ? t('results') : work.rows.length ? t('recentItems') : t('all')) : t('empty'))}
        {results.isError && ready === q && ' · ' + t('partial')}
      </div>
      <div id={id} role="listbox" aria-label={t('results')}>
        {rows.map((row, index) => <div key={row.to} role="option" id={id + '-' + index}
          className="hw-row" aria-selected={index === selected}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(row)}>
          <Entry row={row} /><ChevronRight size={16} aria-hidden="true" />
        </div>)}
      </div>
    </div>}
  </div>;
}

function when(iso, locale, text) {
  const date = new Date(iso);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const fmt = options => new Intl.DateTimeFormat(dateLocale(locale), options).format(date);
  if (date.toDateString() === now.toDateString()) return fmt({ hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === yesterday.toDateString()) return text('yesterday');
  return fmt({ day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
}

function ActivityList({ rows, work, t, appText }) {
  if (!rows.length) return null;
  return <ul className="hw-list">{rows.map(item => <li key={item.to}>
    <Link className="hw-row" to={item.to} state={work.state}>
      <Entry row={taggedWork(item, t, appText, work.tools)} />
      <time dateTime={item.at} title={new Date(item.at).toLocaleString(dateLocale(work.locale))}>{when(item.at, work.locale, t)}</time>
      <ChevronRight size={16} aria-hidden="true" />
    </Link>
  </li>)}</ul>;
}

export function HomeActivity({ work }) {
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(5);
  const [updateLimit, setUpdateLimit] = useState(3);
  const { history, locale, visits } = work;
  const t = homeActivityCopy(locale);
  const appText = workspaceAppsCopy(locale);
  const activeApp = Object.hasOwn(names, filter);
  const filtered = useWorkQuery(work, '', filter, activeApp);
  const query = activeApp && work.hostedFiles && !history.data?.legacy && history.data && !history.isError ? filtered : history;
  const source = query === history ? work.rows : query.isError || query.isPaused || history.isPaused || !work.enabled ? [] : query.data?.items || [];
  const list = recentWork(source, visits, [...apps, ...work.tools]).filter(row => !filter || row.app === filter);
  const updates = source.filter(item => item.action === 'libraryUpdate' && (!filter || item.app === filter));
  const error = query.isError || query.isPaused;
  const local = !filter || filter === 'files' ? work.localHistory : null;
  const more = (query.hasNextPage && (!filter || activeApp)) || local?.hasNextPage;
  const fold = limit >= list.length && !more;
  function changeLimit() {
    if (fold) { setLimit(5); return; }
    if (more && limit + 10 > list.length) {
      if (query.hasNextPage) void query.fetchNextPage({ cancelRefetch: false });
      if (local?.hasNextPage) void local.fetchNextPage({ cancelRefetch: false });
    }
    setLimit(value => value + 10);
  }
  return <div className="hw-activity">
    <section aria-labelledby="hw-activity-title">
      <div className="hw-head">
        <h2 id="hw-activity-title">{t('recent')}</h2>
        <label className="hw-filter">
          <select value={filter} aria-label={t('filter')} onChange={event => { setFilter(event.target.value); setLimit(5); setUpdateLimit(3); }}>
            <option value="">{t('all')}</option>
            {work.tools.map(tool => <option key={tool.key} value={tool.key}>{tool.label}</option>)}
            {apps.map(app => <option key={app.key} value={app.key}>{appText(app.label)}</option>)}
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </label>
      </div>
      {local?.isError && !error && <div className="hw-status" role="status">{t('localMissing')}
        <button type="button" className="hw-action" onClick={() => local.refetch()} disabled={local.isFetching}>{t('retry')}</button></div>}
      {error && <div className="hw-status" role="status">{t('unavailable')}
        <button type="button" className="hw-action" onClick={() => query.refetch()} disabled={query.isFetching}>{t('retry')}</button></div>}
      {history.data?.partial && <p className="hw-note">{t('partial')}</p>}
      {!list.length && !updates.length && !error && <p role="status" className="hw-note">{t(query.isLoading ? 'loading' : filter ? 'none' : 'start')}</p>}
      <ActivityList rows={list.slice(0, limit)} work={work} t={t} appText={appText} />
      {(list.length > 5 || more) && !error && <button type="button" className="hw-action" disabled={query.isFetchingNextPage || local?.isFetchingNextPage} onClick={changeLimit}>
        {t(query.isFetchingNextPage || local?.isFetchingNextPage ? 'loading' : fold ? 'less' : 'more')} <ChevronDown size={16} aria-hidden="true" className={fold ? 'hw-fold' : ''} />
      </button>}
      {updates.length > 0 && <div className="hw-updates">
        <h3>{t('updates')}</h3>
        <ActivityList rows={updates.slice(0, updateLimit)} work={work} t={t} appText={appText} />
        {updates.length > 3 && <button type="button" className="hw-action"
          onClick={() => setUpdateLimit(value => value >= updates.length ? 3 : value + 10)}>
          {t(updateLimit >= updates.length ? 'less' : 'more')}
          <ChevronDown size={16} aria-hidden="true" className={updateLimit >= updates.length ? 'hw-fold' : ''} />
        </button>}
      </div>}
    </section>
  </div>;
}
