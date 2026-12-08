import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, BookOpen, ChevronRight, LibraryBig } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createPersonalCurriculum } from '@/services/personalCurriculum';
import { useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import './personal-curriculum.css';

/* Reference basis: Apple HIG Navigation and Search /path-controls — explicit ancestry;
 * /layout — progressive disclosure and adaptable rows; /writing — specific, calm
 * status language; /accessibility — keyboard-only operation, visible focus,
 * scalable text, reduced motion and 44px controls. Principles only; no Apple assets,
 * branding or interaction code copied. */
const address = id => id ? `/dashboard/learn?node=${encodeURIComponent(id)}` : '/dashboard/learn';
const plural = { subject: 'books', book: 'chapters', chapter: 'topics', topic: 'concepts', concept: 'concepts' };
const singular = { subject: 'book', book: 'chapter', chapter: 'topic', topic: 'concept', concept: 'concept' };
const levelTitles = { subject: 'Books', book: 'Chapters', chapter: 'Topics', topic: 'Concepts', concept: 'Concepts' };
const kindTitles = { subject: 'Subject', book: 'Book', chapter: 'Chapter', topic: 'Topic', concept: 'Concept' };
// The published sources name what they are; the action never claims a textbook
// when the verified document is the board's syllabus.
const sourceNouns = { syllabus: 'syllabus', textbook: 'textbook', 'exam-notification': 'exam notification' };
const learnable = ['chapter', 'topic', 'concept'];

function languageName(locale, tag) {
  try { return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) || tag; }
  catch { return tag; }
}
function sourceDate(locale, value) {
  try { return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00.000Z`)); }
  catch { return value; }
}
function openedDate(locale, value) {
  try { return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value)); }
  catch { return value; }
}

function SourceFacts({ source, release, locale, t }) {
  if (!source) return null;
  return <details className="pc-source">
    <summary>{t('Verified source')}</summary>
    <dl>
      <div><dt>{t('Provider')}</dt><dd>{source.provider}</dd></div>
      <div><dt>{t('Source version')}</dt><dd>{source.version}</dd></div>
      <div><dt>{t('Source language')}</dt><dd>{languageName(locale, source.medium)}</dd></div>
      <div><dt>{t('Verified on')}</dt><dd><time dateTime={source.verifiedOn}>{sourceDate(locale, source.verifiedOn)}</time></dd></div>
      <div><dt>{t('Official source')}</dt><dd><a href={source.officialUrl} target="_blank" rel="noopener noreferrer">{t('View official source')}<span className="sr-only"> {t('Opens in a new tab')}</span></a></dd></div>
      {release && <div><dt>{t('Curriculum release')}</dt><dd>{release.academicYear} · {t('Revision {revision}', { revision: release.revision })}</dd></div>}
    </dl>
    <p className="pc-source-note">{t('Outline references and normalized titles organize the cited source. They are not official assessment identifiers.')}</p>
  </details>;
}

export default function PersonalCurriculum({ accountId, workspaceId, locale }) {
  const t = personalCurriculumCopy(locale);
  const queryClient = useQueryClient();
  const client = useMemo(() => createPersonalCurriculum(() => firebaseAuth.currentProfile()?.id), []);
  const [params] = useSearchParams();
  const nodeId = params.get('node');
  const viewKey = `${accountId}:${workspaceId}:${nodeId || 'root'}`;
  const heading = useRef(null), focusedView = useRef(''), releaseBaseline = useRef(null);
  const preparationController = useRef(null), attempted = useRef(''), placeController = useRef(null);
  const query = useQuery({
    queryKey: ['account', accountId, 'personal-curriculum', workspaceId, nodeId || 'root'],
    queryFn: ({ signal }) => nodeId ? client.node(accountId, workspaceId, nodeId, signal) : client.overview(accountId, workspaceId, signal),
    enabled: Boolean(accountId && workspaceId), retry: false, gcTime: 0, staleTime: 0,
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always', refetchInterval: 30000,
  });
  // The saved place is a separate read: a place that cannot be checked must never
  // block the outline, and an outline error must never hide a usable place.
  const place = useCurriculumProgress(accountId, workspaceId);
  const preparation = useMutation({
    mutationFn: ({ signal, account, workspace }) => client.prepare(account, workspace, signal),
    onSuccess: (_result, request) => {
      if (!request.signal.aborted && request.account === accountId && request.workspace === workspaceId && firebaseAuth.currentProfile()?.id === request.account) query.refetch();
    },
  });
  const start = useMutation({
    mutationFn: async ({ signal, account, workspace, command }) => {
      // If the page has never read a place, confirm its revision before the
      // first write. Once assigned, the command keeps this revision on retry.
      if (command.expectedRevision === undefined) {
        command.expectedRevision = (await client.progress(account, workspace, signal)).revision;
      }
      return client.start(account, workspace, command, signal);
    },
    onSettled: async (_result, _error, request) => {
      const stillCurrent = () => !request.signal.aborted && request.account === accountId &&
        request.workspace === workspaceId && firebaseAuth.currentProfile()?.id === request.account;
      if (!stillCurrent()) return;
      const scope = { queryKey: ['account', accountId, 'personal-curriculum-place', workspaceId], exact: true };
      // Discard an in-flight read that may have begun before the write.
      await queryClient.cancelQueries(scope);
      if (stillCurrent()) await queryClient.invalidateQueries(scope);
    },
  });
  function requestPreparation() {
    preparationController.current?.abort();
    const controller = new AbortController();
    preparationController.current = controller;
    preparation.mutate({ signal: controller.signal, account: accountId, workspace: workspaceId });
  }
  function submitPlace(command) {
    placeController.current?.abort();
    const controller = new AbortController();
    placeController.current = controller;
    start.mutate({ signal: controller.signal, account: accountId, workspace: workspaceId, command });
  }
  function recordPlace() {
    // The official document opens natively. A retry of an unconfirmed save
    // keeps the command that the server may already have committed.
    if (place.error?.code === 'curriculum_place_unconfirmed') return;
    const previous = start.variables?.command;
    if (previous?.nodeId === nodeId && start.isPending) return;
    if (previous?.nodeId === nodeId && start.isError && start.error?.status !== 409 &&
        Number.isSafeInteger(previous.expectedRevision)) {
      submitPlace(previous);
      return;
    }
    submitPlace({ nodeId, commandId: crypto.randomUUID(), expectedRevision: place.data?.revision });
  }
  function replaceUnconfirmedPlace() {
    const previous = start.variables?.command;
    if (start.isError && previous?.nodeId === nodeId && previous.replaceUnconfirmed && start.error?.status !== 409) {
      submitPlace(previous);
      return;
    }
    submitPlace({ nodeId, commandId: crypto.randomUUID(), expectedRevision: 0, replaceUnconfirmed: true });
  }
  const preparationKey = data => data ? `${accountId}:${workspaceId}:${data.selection?.kind}:${data.selection?.board || data.selection?.exam || ''}:${data.selection?.classLevel || ''}:${data.selection?.medium || ''}` : '';
  useEffect(() => {
    attempted.current = '';
    preparationController.current?.abort();
    placeController.current?.abort();
    preparation.reset();
    start.reset();
  }, [accountId, workspaceId]);
  // The save status belongs only to the node whose official link was activated.
  useEffect(() => { start.reset(); }, [nodeId]);
  useEffect(() => () => { preparationController.current?.abort(); placeController.current?.abort(); }, []);
  useEffect(() => {
    const data = query.data;
    if (!data || nodeId || data.status !== 'preparing' || data.preparation?.status !== 'not_requested' || preparation.isPending) return;
    const key = preparationKey(data);
    if (attempted.current === key) return;
    attempted.current = key;
    requestPreparation();
  }, [query.data, nodeId]);
  useEffect(() => {
    if ((!query.data && !query.isError) || focusedView.current === viewKey) return;
    const initial = focusedView.current === '';
    focusedView.current = viewKey;
    if ((nodeId || !initial) && heading.current) heading.current.focus();
  }, [viewKey, nodeId, query.data, query.isError]);
  const currentRelease = query.data?.release;
  // The release notice is state, not a flag derived during one render: it stays
  // on screen for the rest of the visit to this view instead of flashing once.
  const [releaseNotice, setReleaseNotice] = useState('');
  useEffect(() => {
    const previous = releaseBaseline.current;
    const releaseChanged = Boolean(currentRelease && previous?.viewKey === viewKey && previous.id &&
      (previous.id !== currentRelease.id || previous.digest !== currentRelease.manifestDigest));
    if (releaseChanged) setReleaseNotice(`${currentRelease.academicYear} · ${t('Revision {revision}', { revision: currentRelease.revision })}`);
    releaseBaseline.current = currentRelease
      ? { viewKey, id: currentRelease.id, digest: currentRelease.manifestDigest }
      : { viewKey, id: null, digest: null };
  }, [viewKey, currentRelease]);
  useEffect(() => { setReleaseNotice(''); }, [viewKey]);
  // A new release may retire the saved node: re-check the place as soon as the
  // outline shows a different release instead of offering a node that is gone.
  const releaseKey = currentRelease ? `${currentRelease.id}:${currentRelease.manifestDigest}` : '';
  const seenRelease = useRef('');
  useEffect(() => {
    if (releaseKey && seenRelease.current && seenRelease.current !== releaseKey) place.refetch();
    if (releaseKey) seenRelease.current = releaseKey;
  }, [releaseKey]);

  if (query.isPaused) return <p className="pc-status" role="status">{t('Reconnect to check your curriculum.')}</p>;
  if (query.isPending) return <p className="pc-status" role="status">{t('Checking your curriculum…')}</p>;
  if (query.isError) {
    const missing = query.error?.status === 404;
    const denied = [401, 403, 409].includes(query.error?.status);
    const title = denied ? t('Curriculum access unavailable') : missing ? t('Curriculum selection unavailable') : t('Curriculum temporarily unavailable');
    const message = denied ? t('This account cannot open this curriculum selection.')
      : missing ? t('This curriculum selection is not available.')
        : t('Your curriculum could not be checked. Your saved work is unaffected.');
    return <ProductPanel className="pc-state" role="alert" aria-labelledby="pc-error-title">
      <LibraryBig size={30} strokeWidth={1.5} aria-hidden="true" />
      <h2 id="pc-error-title" ref={heading} tabIndex={-1}>{title}</h2>
      <p>{message}</p>
      <div className="pc-actions">{nodeId && <ProductAction to={address()}>{t('Back to subjects')}</ProductAction>}
        {!denied && <ProductAction onClick={() => query.refetch()}>{t('Try again')}</ProductAction>}</div>
    </ProductPanel>;
  }
  const data = query.data;
  if (!data) return null;

  if (data.status === 'preparing') {
    const selection = [data.selection?.board || data.selection?.exam, data.selection?.classLevel, languageName(locale, data.selection?.medium)].filter(Boolean).join(' · ');
    const saved = ['open', 'ready'].includes(data.preparation?.status);
    return <ProductPanel className="pc-state pc-preparing" lang={locale} aria-labelledby="pc-preparing-title" aria-busy={preparation.isPending}>
      <LibraryBig size={34} strokeWidth={1.5} aria-hidden="true" />
      <h2 id="pc-preparing-title" ref={heading} tabIndex={-1}>{t('We’re preparing your curriculum')}</h2>
      {selection && <p className="pc-context">{selection}</p>}
      <p>{t('This selection has no verified published curriculum yet. Your learning preferences and saved work remain available.')}</p>
      {saved ? <p role="status" className="pc-saved">{t('Preparation request saved. The verified curriculum will appear here when it is published.')}</p>
        : <ProductAction variant="primary" busy={preparation.isPending} onClick={requestPreparation}>{t(preparation.isPending ? 'Saving request…' : 'Save preparation request')}</ProductAction>}
      {preparation.isError && !preparationController.current?.signal.aborted && <p role="alert" className="v-notice v-error">{t('The preparation request could not be saved. Try again when connected.')}</p>}
    </ProductPanel>;
  }
  if (data.status === 'not_applicable') return null;

  const isRoot = !nodeId;
  const trail = data.trail || [];
  const selected = isRoot ? null : data.node;
  const source = isRoot ? null : data.source;
  const title = isRoot ? t('Subjects') : selected.title;
  const selection = data.selection ? [data.selection.board || data.selection.exam, data.selection.classLevel].filter(Boolean).join(' · ') : '';
  const children = isRoot ? data.subjects : data.children;
  const level = isRoot ? 'Subjects' : levelTitles[selected?.kind] || 'Concepts';
  const leaf = selected?.kind === 'concept';
  const count = (kind, value) => t(`{count} ${value === 1 ? singular[kind] : plural[kind]}`, { count: value });
  const placeUnavailable = place.isError || place.isPaused;
  const saved = placeUnavailable ? null : place.data?.progress || null;
  const savedHere = Boolean(selected && saved?.nodeId === selected.id);
  const official = source ? t('official {source}', { source: t(sourceNouns[source.kind] || 'source') }) : '';
  const starting = selected && start.variables?.command.nodeId === selected.id ? start : null;
  let placeStatus = null;
  if (starting?.isPending) placeStatus = { role: 'status', text: t('Saving your place…') };
  else if (starting?.isError && !starting.variables.signal.aborted && starting.error?.status === 409) {
    placeStatus = { role: 'alert', text: t('Your saved place changed on another device. Check where you left off before saving here again.'),
      action: saved && saved.nodeId !== nodeId ? <ProductAction to={address(saved.nodeId)}>{t('Open saved place')}</ProductAction>
        : <ProductAction busy={place.isFetching} onClick={() => place.refetch()}>{t('Check saved place')}</ProductAction> };
  } else if (!place.isPaused && (place.error?.code === 'curriculum_place_unconfirmed' ||
      starting?.error?.code === 'curriculum_place_unconfirmed')) {
    placeStatus = { role: 'alert', text: t('Your saved place needs attention. You can set this topic as your new place.'),
      action: <ProductAction onClick={replaceUnconfirmedPlace}>{t('Replace saved place')}</ProductAction> };
  } else if (savedHere) placeStatus = { role: 'status', text: `${t('Your place is saved to your account.')} ${t('Opened on {date}', { date: openedDate(locale, saved.updatedAt) })}` };
  else if (starting && !starting.variables.signal.aborted && (starting.isError || starting.isSuccess)) {
    placeStatus = { role: 'alert', text: t('Your saved place could not be confirmed.'), action:
      starting.isError && Number.isSafeInteger(starting.variables.command.expectedRevision)
        ? <ProductAction onClick={recordPlace}>{t('Try again')}</ProductAction>
        : <ProductAction busy={place.isFetching} onClick={() => place.refetch()}>{t('Check saved place')}</ProductAction> };
  }

  return <section className="personal-curriculum" lang={locale} aria-labelledby="pc-title" aria-busy={query.isFetching} data-view={isRoot ? 'root' : 'node'}>
    {!isRoot && <nav className="pc-trail" aria-label={t('Curriculum navigation')}>
      <Link to={address()}>{t('Personal curriculum')}</Link>
      {trail.map((item, index) => <span className="pc-crumb" key={item.id}>
        <span aria-hidden="true">/</span>
        {index === trail.length - 1
          ? <span aria-current="page" lang={source?.medium || locale}>{item.title}</span>
          : <Link to={address(item.id)} lang={source?.medium || locale}>{item.title}</Link>}
      </span>)}
    </nav>}
    <header className={isRoot ? 'pc-header pc-header-root' : 'pc-header'}>
      <p className="pc-eyebrow">{isRoot ? selection : t(kindTitles[selected.kind] || 'Concept')}</p>
      <h2 id="pc-title" ref={heading} tabIndex={-1} lang={source?.medium || locale}>{title}</h2>
      {isRoot && data.release && <p className="pc-context">{t('Curriculum release {release}', { release: data.release.academicYear })} · {languageName(locale, data.release.medium)}</p>}
      {selected?.sourceSection && <p className="pc-context">{t('Source section')}: {selected.sourceSection}</p>}
    </header>
    {releaseNotice && <p className="pc-release-note" role="status">{t('Curriculum updated to release {release}. This page now shows the latest published version.', { release: releaseNotice })}</p>}
    {isRoot && place.isPending && !place.isPaused && <p className="pc-status" role="status">{t('Checking where you left off…')}</p>}
    {isRoot && (place.isError || place.isPaused) && <div className="pc-place-recovery" role={place.isError ? 'alert' : 'status'}>
      <p>{place.isPaused ? t('Reconnect to check your saved place.') : t('Your saved place could not be checked. The curriculum is still available. Try again without losing any saved work.')}</p>
      <ProductAction busy={place.isFetching} onClick={() => place.refetch()}>{t('Try again')}</ProductAction>
    </div>}
    {isRoot && saved && <ProductPanel variant="soft" className="pc-continue" aria-labelledby="pc-continue-title">
      <p className="pc-eyebrow">{t('Continue where you left off')}</p>
      <h3 id="pc-continue-title"><Link to={address(saved.nodeId)}>{saved.title}</Link></h3>
      <p className="pc-context">{saved.trail.map(item => item.title).join(' › ')} · {t('Opened on {date}', { date: openedDate(locale, saved.updatedAt) })}</p>
    </ProductPanel>}
    {!isRoot && learnable.includes(selected?.kind) && source && <ProductPanel variant="soft" className="pc-start" aria-labelledby="pc-start-title">
      <h3 id="pc-start-title">{t('Start with the {source}', { source: official })}</h3>
      <p>{t('Read this {kind} in the {source}. Your place is saved to your account when you open it.', { kind: t(kindTitles[selected.kind]).toLocaleLowerCase(locale), source: official })}</p>
      <ProductAction variant="primary" href={source.officialUrl} target="_blank" rel="noopener noreferrer" onClick={recordPlace}
        aria-describedby={placeStatus ? 'pc-place-status' : undefined}>{t('Read in the {source}', { source: official })}<ArrowUpRight size={18} aria-hidden="true" /><span className="sr-only"> {t('Opens in a new tab')}</span></ProductAction>
      {placeStatus && <p id="pc-place-status" className={placeStatus.role === 'alert' ? 'pc-place-status v-error' : 'pc-place-status'} role={placeStatus.role}>{placeStatus.text}</p>}
      {placeStatus?.action}
    </ProductPanel>}
    {!isRoot && <SourceFacts source={source} release={data.release} locale={locale} t={t} />}
    {!leaf && <section className="pc-level" aria-labelledby={!isRoot ? 'pc-level-title' : undefined}>
      {!isRoot && <h3 id="pc-level-title">{t(level)}</h3>}
      {children.length > 0 && <ul className={isRoot ? 'pc-subjects' : 'pc-rows'}>
        {children.map(item => <li key={item.id}>
          <Link to={address(item.id)} lang={source?.medium || data.release?.medium || locale}>
            {isRoot && <BookOpen size={23} strokeWidth={1.5} aria-hidden="true" />}
            <span className="pc-item-copy">
              <strong>{item.title}</strong>
              <small>{isRoot ? [item.preferred ? t('From your interests') : null, item.source.provider, count('subject', item.bookCount), count('book', item.chapterCount)].filter(Boolean).join(' · ')
                : [item.pointNumber ? t('Derived outline reference: {number}', { number: item.pointNumber }) : null, item.sourceSection, item.childCount !== undefined ? count(item.kind, item.childCount) : null].filter(Boolean).join(' · ')}</small>
            </span><ChevronRight size={18} aria-hidden="true" />
          </Link>
        </li>)}
      </ul>}
      {!children.length && selected?.kind === 'topic' && <div className="pc-note" role="status"><h4>{t('Concepts are being curated')}</h4><p>{t('This topic belongs to the published outline. Teaching concepts are not published yet.')}</p></div>}
      {!children.length && selected?.kind !== 'topic' && <p className="pc-status" role="status">{t('No published {level} in this selection yet.', { level: t(level).toLocaleLowerCase(locale) })}</p>}
    </section>}
    {!!data.prerequisites?.length && <section className="pc-prerequisites" aria-labelledby="pc-prerequisites-title"><h3 id="pc-prerequisites-title">{t('Prerequisites')}</h3><ul className="pc-rows">{data.prerequisites.map(item => <li key={item.id}><Link to={address(item.id)}><span className="pc-item-copy"><strong>{item.title}</strong><small>{item.pointNumber ? t('Derived outline reference: {number}', { number: item.pointNumber }) : null}</small></span><ChevronRight size={18} aria-hidden="true" /></Link></li>)}</ul></section>}
  </section>;
}
