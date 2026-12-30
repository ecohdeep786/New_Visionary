import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronRight, CircleAlert, Search } from 'lucide-react';
import { appAccessLost, nativeLabels, recentAppWork } from '@/lib/recentAppWork';
import { dateLocale } from '@/lib/datetime';
import { workPath } from '@/lib/homeActivity';
import ProductAction from '@/components/ui/ProductAction';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { WorkspaceAppLogo } from './WorkspaceAppLogos';
import './saved-app-library.css';

const pageSize = 24;

export default function SavedAppLibrary({ client, queryRoot, role, ...props }) {
  const ownedOnly = props.view === 'my';
  const query = useQuery({
    queryKey: [...queryRoot, 'saved-app-library', role, ownedOnly],
    queryFn: ({ signal }) => recentAppWork(client, signal, { reportLimits: true, ownedOnly }),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  return <LibraryView query={query} {...props} />;
}

function Limits({ limits, locale, t }) {
  const groups = new Map();
  for (const [kind, count] of Object.entries(limits ?? {})) {
    if (!groups.has(count)) groups.set(count, []);
    groups.get(count).push(t(nativeLabels[kind]));
  }
  return [...groups].map(([count, labels]) =>
    <p key={count} className="saved-caption">{t(labels.length > 1
      ? 'Search covers the latest {count} items per app in {apps}.'
      : 'Search covers the latest {count} items in {apps}.', {
      count: new Intl.NumberFormat(locale).format(count), apps: new Intl.ListFormat(locale).format(labels),
    })}</p>);
}

export function LibraryView({ query, view, namesOnly, search = '', t, locale }) {
  const [value, setValue] = useState(search);
  const [limit, setLimit] = useState(pageSize);
  const mine = view === 'my';
  const normalize = text => text.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase(locale);
  const term = normalize(value);
  const dates = new Intl.DateTimeFormat(dateLocale(locale), { day: 'numeric', month: 'short', year: 'numeric' });
  const result = query.isSuccess && !query.isPaused && !query.isError ? query.data : null;
  const rows = (result?.items ?? []).filter(item => {
    if (mine && item.shared !== false) return false;
    if (!workPath(item)) return false;
    const label = nativeLabels[item.kind];
    return !term || normalize(item.name).includes(term) ||
      (!namesOnly && [label, t(label)].some(name => normalize(name).includes(term)));
  });
  const limited = result?.partial || Object.keys(result?.searchLimits ?? {}).length > 0;
  const denied = appAccessLost(query.error);
  const retry = <ProductAction variant="quiet" onClick={() => query.refetch()} busy={query.isFetching}>
    {t('Try again')}
  </ProductAction>;
  const title = term ? t('Results ({count})', { count: new Intl.NumberFormat(locale).format(rows.length) })
    : t(mine ? 'My files' : 'Recent app work');
  return <div className="v-page v-apps-page saved-library" lang={locale}>
    <header className="saved-head">
      <h1 className="v-title">{t('File')}</h1>
      <SearchField value={value} label={t(namesOnly ? 'Search by title' : 'Search by title or app')}
        clearLabel={t('Clear search')} inputProps={{ maxLength: 200, 'aria-controls': 'saved-results' }}
        onValueChange={next => { setValue(next); setLimit(pageSize); }} />
    </header>
    <p className="saved-caption">{t('Uploads and folders are unavailable. You can still open work saved in your apps.')}</p>
    <section id="saved-results" aria-labelledby="saved-title" aria-busy={Boolean(query.isFetching)}>
      <div className="saved-bar">
        <h2 id="saved-title" aria-live="polite" aria-atomic="true">{result ? title : t('Recent app work')}</h2>
        <Link to={mine ? '/dashboard/files?view=recent' : '/dashboard/files?view=my'}>{t(mine ? 'Recent' : 'My files')}</Link>
      </div>
      {query.isPaused ? <StateMessage title={t('Reconnect to load your files.')} /> :
        query.isError ? <StateMessage tone="error" icon={CircleAlert}
          title={t(denied ? 'This workspace is unavailable.' : query.error?.status === 429
            ? 'Too many requests. Wait a moment and try again.' : 'Files could not be loaded.')}>
          {retry}
        </StateMessage> : !result ? <WorkspaceSkeleton rows={4} label={t('Loading files…')} /> : <>
          {result.partial && <div className="saved-warning" role="status">
            <span>{t('Some apps could not be checked. Try again to refresh the list.')}</span>{retry}
          </div>}
          {rows.length > 0 ? <>
            <ul className="saved-list">
              {rows.slice(0, limit).map(item =>
                <li key={item.id}>
                  <Link className="saved-row" to={workPath(item)}>
                    <WorkspaceAppLogo app={item.app} />
                    <span className="saved-name">
                      <strong dir="auto">{item.name}</strong>
                      <span>{t(nativeLabels[item.kind])}{item.shared && ' · ' + t('Shared')}</span>
                    </span>
                    <time dateTime={item.updatedAt}>{dates.format(new Date(item.updatedAt))}</time>
                    <ChevronRight size={17} strokeWidth={1.8} aria-hidden="true" />
                  </Link>
                </li>)}
            </ul>
            {rows.length > limit && <ProductAction variant="quiet" onClick={() => setLimit(n => n + pageSize)}>{t('Show more')}</ProductAction>}
          </> : term || limited ? <StateMessage icon={Search}
            title={t(limited ? 'No matches in the items checked.' : 'No matching items.')} /> :
            <StateMessage title={t('Work you save in Visionary apps appears here.')}>
              <ProductAction to="/dashboard/documents">{t('Open Documents')}</ProductAction>
            </StateMessage>}
          <Limits limits={result.searchLimits} locale={locale} t={t} />
        </>}
    </section>
  </div>;
}
