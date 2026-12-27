import { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { BookOpen, ChevronRight, CircleAlert, CloudOff } from 'lucide-react';
import SubjectGlyph from '@/components/ui/SubjectGlyph';
import GroupedList, { GroupedRow } from '@/components/ui/GroupedList';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useCurriculumOutline, useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { needsReadingSupport } from '@/services/personalCurriculum';
import ReadingPlaceHelp from './ReadingPlaceHelp';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { usePracticeQueue } from '@/hooks/usePracticeQueue';
import { useClassroomHome } from '@/hooks/useClassroomHome';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';
import { classroomCopy } from '@/lib/classroomCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { classroomLink } from '@/services/classroomClient';
import { classroomHomeKinds } from '@/services/continuityClient';
import { AssignmentDueDate } from './ClassroomAssessment';
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';

const subscribeOnline = callback => onlineManager.subscribe(callback);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;
const activeClasswork = item => item.state !== 'submitted' && item.state !== 'graded';
const byDueDate = (left, right) => String(left.dueDate ?? '9999').localeCompare(String(right.dueDate ?? '9999'));

function practiceSummaryFor(practice, t) {
  const count = practice.due.length;
  return practice.hasNextPage
    ? t('At least {count} lessons are ready for review.', { count })
    : t(count === 1 ? '1 lesson is ready for review.' : '{count} lessons are ready for review.', { count });
}

function HomeSectionHeading({ id, title, to, linkLabel }) {
  return <div className="v-home-section-heading">
    <h2 id={id} className="v-home-plan-title">{title}</h2>
    {to && <Link className="v-action-link" to={to}>{linkLabel}<ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" /></Link>}
  </div>;
}

function HomeInlineState({ tone = 'error', message, referenceId, locale, children }) {
  const Icon = tone === 'offline' ? CloudOff : tone === 'error' ? CircleAlert : BookOpen;
  return <div className="v-home-inline-state" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
    <span className="v-home-state-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.75} /></span>
    <div className="v-home-state-copy">
      <p>{message}</p>
      <RequestReference id={referenceId} locale={locale} />
      {children}
    </div>
  </div>;
}

function HomeSkeleton({ label, rows = 4, twoLine = false }) {
  return <div className="v-home-skeleton" role="status">
    <span className="sr-only">{label}</span>
    <GroupedList aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <li className="v-grouped-row-item" key={index}>
        <div className="v-grouped-row v-home-skeleton-row" data-leading="true" data-two-line={twoLine ? 'true' : undefined}>
          <span className="v-subject-glyph v-home-skeleton-badge" data-tone="neutral" />
          <span className="v-grouped-row-main">
            <span className="v-home-skeleton-bar v-home-skeleton-title" />
            {twoLine && <span className="v-home-skeleton-bar v-home-skeleton-meta" />}
          </span>
        </div>
      </li>)}
    </GroupedList>
  </div>;
}

// Time-sensitive work sits directly under the continuation object, modelled on
// Apple Schoolwork's Due Next priority without turning Home into a task board.
function HomeDueNext({ classroom, practice, locale, currentAction, workspaceId, online }) {
  const t = classroomCopy(locale);
  const home = connectedSurfaceCopy(locale);
  const local = !currentAction?.targetWorkspaceId || currentAction.targetWorkspaceId === workspaceId;
  const heroAssignmentId = local && classroomHomeKinds.includes(currentAction?.kind) ? currentAction?.activityId : null;
  const tasks = [];
  for (const row of classroom.rows) {
    for (const item of row.assignments ?? []) {
      if (!activeClasswork(item) || item.assignmentId === heroAssignmentId) continue;
      tasks.push({ ...item, row });
    }
  }
  tasks.sort(byDueDate);
  const practiceDue = practice.due.length;
  const showPractice = practiceDue > 0 && Boolean(practice.data) && !practice.isError && !practice.isPaused
    && !(local && currentAction?.kind === 'PRACTICE');
  const practiceUnavailable = practice.isError || (practice.isPaused && !practice.data);
  const partial = classroom.more || (classroom.classes.data?.items?.length ?? 0) > classroom.rows.length
    || classroom.rows.some(row => row.detail?.nextAfter);
  if (!tasks.length && !showPractice && !practiceUnavailable && !partial) return null;
  const shown = tasks.slice(0, 2);
  const practiceSummary = practiceSummaryFor(practice, home);
  return <section className="v-home-module v-home-due" aria-labelledby="student-due-title">
    <HomeSectionHeading id="student-due-title" title={t('Due next')}
      to={tasks.length > 0 || partial ? '/dashboard/classes' : undefined} linkLabel={tasks.length > 0 || partial ? t('All classes') : undefined} />
    {(shown.length > 0 || showPractice) && <GroupedList>
      {shown.map(item => {
        const status = item.state === 'draft' ? t('Draft saved') : item.state === 'returned' ? t('Returned for revision') : null;
        const meta = [item.row.subject, item.row.name, status].filter(Boolean).join(' · ');
        return <GroupedRow key={item.assignmentId}
          to={classroomLink(item.row.classId, { assignment: item.assignmentId, submission: item.submissionId })}
          leading={<SubjectGlyph subject={item.row.subject || item.row.name} />}
          title={item.title} meta={meta || undefined}
          trailing={item.dueDate ? <AssignmentDueDate dueDate={item.dueDate} locale={locale} t={t} /> : undefined} />;
      })}
      {showPractice && <GroupedRow to="/dashboard/practice" leading={<SubjectGlyph glyph="practice" />}
        title={home('Practice due')} meta={practiceSummary} />}
    </GroupedList>}
    {partial && <HomeInlineState tone="info" message={t('Open each class to check for more work.')} />}
    {practiceUnavailable && <HomeInlineState tone={practice.isError ? 'error' : 'offline'}
      message={home('Your unfinished practice could not be checked.')}>
      {practice.isError && !practice.isPaused && <ProductAction variant="quiet" disabled={!online} busy={practice.isFetching}
        onClick={() => practice.refetch()}>{home('Try again')}</ProductAction>}
    </HomeInlineState>}
  </section>;
}

function RecentLearning({ sessions, accountId, workspaceId, locale, currentAction, online }) {
  const place = useCurriculumProgress(accountId, workspaceId, true, { includeRecent: true });
  const t = connectedSurfaceCopy(locale);
  const denied = [sessions.error?.status, place.error?.status].some(status => [401, 403, 404, 409].includes(status));
  // A saved chapter and a session can share an ID. Only suppress the hero in
  // its own namespace and workspace, even when the position includes a step.
  const local = !currentAction?.targetWorkspaceId || currentAction.targetWorkspaceId === workspaceId;
  const currentActivityId = local ? currentAction?.activityId : null;
  const currentSession = ['LEARN', 'PRACTICE'].includes(currentAction?.kind) ? currentActivityId : null;
  const currentNode = currentAction?.kind === 'CURRICULUM' ? currentActivityId : null;
  const rows = (denied ? [] : sessions.items).filter(item => item.id !== currentSession).map(item => ({
    to: '/dashboard/learn?' + new URLSearchParams({ session: item.id }), title: item.title ?? conceptLabel(item.concept),
    detail: t(phaseKey(item.phase, item.status)), updatedAt: item.updatedAt,
  }));
  const readingHelp = !denied && needsReadingSupport(place.error);
  if (!denied && !readingHelp && place.data) {
    const seen = new Set([currentNode]);
    for (const saved of [place.data.progress, ...(place.data.previous || [])]) {
      if (!saved || seen.has(saved.nodeId)) continue;
      seen.add(saved.nodeId);
      rows.push({ to: '/dashboard/learn?' + new URLSearchParams({ node: saved.nodeId }),
        title: saved.title, detail: t('Curriculum reading'), updatedAt: saved.updatedAt });
    }
  }
  rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const date = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  const failed = sessions.isError || place.isError;
  const offline = sessions.isPaused || place.isPaused;
  const pending = sessions.isPending || place.isPending;
  const retry = () => Promise.all([sessions.refetch(), !readingHelp && place.refetch()]);

  // An archived lesson may only be reachable from Progress. Preserve that
  // destination without creating an entire module for the current lesson.
  const onlyCurrent = currentSession && sessions.saved === 1 && sessions.items[0]?.id === currentSession && !sessions.more;
  const otherHistory = !rows.length && (sessions.saved > 0 || sessions.more) && !onlyCurrent;
  const confirmedEmpty = !failed && !offline && !pending && !rows.length && !otherHistory;
  if (confirmedEmpty) return null;
  const retrying = sessions.isFetching || place.isFetching;

  return <section className="v-home-module v-home-recent" aria-labelledby="student-activity-title">
    <HomeSectionHeading id="student-activity-title" title={t('Recent learning')}
      to="/dashboard/progress" linkLabel={t('Saved learning')} />
    {rows.length > 0 && <GroupedList>
      {rows.slice(0, 3).map(row => <GroupedRow key={row.to} to={row.to}
        leading={<SubjectGlyph glyph="reading" />} title={row.title}
        meta={<><span>{row.detail}</span><span className="v-home-recent-date"> · <time dateTime={row.updatedAt}>{date.format(new Date(row.updatedAt))}</time></span></>} />)}
    </GroupedList>}
    {readingHelp && <ReadingPlaceHelp error={place.error} locale={locale} />}
    {failed && (!readingHelp || sessions.isError) ? <HomeInlineState tone="error" message={t('Saved learning could not be loaded. Try again.')}
      referenceId={sessions.error?.requestId ?? place.error?.requestId} locale={locale}>
      <ProductAction variant="quiet" disabled={!online} busy={retrying} onClick={retry}>{t('Try again')}</ProductAction>
    </HomeInlineState>
      : offline ? <HomeInlineState tone="offline" message={t('Reconnect to check your saved learning.')} />
      : pending && !rows.length ? <HomeSkeleton label={t('Checking your saved sessions…')} rows={2} twoLine />
      : null}
  </section>;
}

function StaleRefreshNotice({ paused, error, locale, online, busy, onRetry }) {
  const home = connectedSurfaceCopy(locale);
  return <HomeInlineState tone={paused ? 'offline' : 'error'}
    message={home('Could not refresh. The latest confirmed content is still shown.')}
    referenceId={error?.requestId} locale={locale}>
    <ProductAction variant="quiet" disabled={!online} busy={busy} onClick={onRetry}>{home('Try again')}</ProductAction>
  </HomeInlineState>;
}

function HomeSubjects({ accountId, workspaceId, locale, online }) {
  const query = useCurriculumOutline(accountId, workspaceId);
  const t = personalCurriculumCopy(locale);
  const home = connectedSurfaceCopy(locale);
  let content;
  const denied = [401, 403, 404, 409].includes(query.error?.status);
  const stale = Boolean(query.data) && (query.isError || query.isPaused) && !denied;
  const total = query.data?.status === 'ready' ? query.data.subjects.length : 0;
  if (denied || ((query.isError || query.isPaused) && !query.data)) {
    content = <HomeInlineState tone={query.isPaused ? 'offline' : 'error'}
      message={t(query.isPaused ? 'Reconnect to check your curriculum.' : 'Your curriculum could not be checked. Your saved work is unaffected.')}
      referenceId={query.error?.requestId} locale={locale}>
      <ProductAction variant="quiet" disabled={!online} busy={query.isFetching} onClick={() => query.refetch()}>{t('Try again')}</ProductAction>
    </HomeInlineState>;
  } else if (query.isPending && !query.data) {
    content = <HomeSkeleton label={t('Checking your curriculum…')} rows={4} />;
  } else if (query.data?.status === 'ready') {
    /* Interests first, then the rest in the server's verified order. */
    const subjects = [...query.data.subjects].sort((left, right) => Number(right.preferred) - Number(left.preferred)).slice(0, 4);
    const selection = query.data.selection;
    const classMatch = /^(?:class-|Class\s+)(\d+)$/i.exec(selection?.classLevel || '');
    const grade = classMatch ? t('Class {number}', { number: classMatch[1] }) : selection?.exam;
    const board = selection?.board || (selection?.exam !== grade ? selection?.exam : '');
    const context = [...new Set([grade, board, query.data.release?.academicYear].filter(Boolean))].join(' · ');
    content = subjects.length > 0
      ? <><GroupedList>{subjects.map(subject =>
        <GroupedRow key={subject.id} to={'/dashboard/learn?' + new URLSearchParams({ node: subject.id })}
          leading={<SubjectGlyph subject={subject.id} />}
          title={<span lang={subject.source.medium}>{subject.title}</span>}
          trailing={t(subject.chapterCount === 1 ? '{count} chapter' : '{count} chapters', { count: subject.chapterCount })} />)}
      </GroupedList>
      {context && <p className="v-home-context-line">{context}</p>}</>
      : <HomeInlineState tone="info" message={home('Your subjects are saved during setup. Published subjects and chapters will appear here.')} />;
  } else if (query.data) {
    content = <HomeInlineState tone="info" message={t(query.data.status === 'preparing' ? 'We’re preparing your curriculum' : 'This curriculum selection is not available.')} />;
  }
  if (stale) content = <>{content}<StaleRefreshNotice paused={query.isPaused} error={query.error} locale={locale}
    online={online} busy={query.isFetching} onRetry={() => query.refetch()} /></>;
  return <section className="v-home-module v-home-subjects" aria-labelledby="student-subjects-title">
    <HomeSectionHeading id="student-subjects-title" title={home('Your subjects')}
      to="/dashboard/learn" linkLabel={total ? home('All {count} subjects', { count: total }) : home('View all')} />
    {content}
  </section>;
}

function HomeClasses({ classroom, locale, online }) {
  const t = classroomCopy(locale);
  const p = primaryWorkspaceCopy(locale);
  let content;
  const denied = [401, 403, 404, 409].includes(classroom.classes.error?.status);
  const stale = Boolean(classroom.classes.data) && (classroom.classes.isError || classroom.classes.isPaused) && !denied;
  if (denied || (classroom.classes.isError && !classroom.classes.data)) {
    content = <HomeInlineState tone="error" message={p('We couldn’t load your classes. Please try again.')}
      referenceId={classroom.classes.error?.requestId} locale={locale}>
      <ProductAction variant="quiet" disabled={!online} busy={classroom.classes.isFetching || classroom.pending} onClick={() => classroom.refetch()}>{p('Try again')}</ProductAction>
    </HomeInlineState>;
  } else if (!classroom.classes.data && classroom.paused) {
    content = <HomeInlineState tone="offline" message={t('Reconnect to check your classes.')} />;
  } else if (!classroom.classes.data) {
    content = <HomeSkeleton label={t('Checking your classes…')} rows={2} twoLine />;
  } else if (classroom.rows.length === 0) {
    if (!stale) return null;
  } else {
    /* The class list is already usable once it arrives. Classwork details
       are secondary: each row reports its own read state instead of hiding
       every class while a detail request settles. */
    content = <GroupedList>
      {classroom.rows.slice(0, 4).map(row => {
        const workState = row.failed ? t("Classwork couldn't be checked. Open the class to try again.")
          : classroom.paused && !row.assignments ? t('Reconnect to check classwork.')
          : row.pending && !row.assignments ? t('Checking classwork…')
          : null;
        const meta = row.subject || workState ? <>
          {row.subject && <span>{row.subject}</span>}
          {workState && <span className="v-home-class-state" role={row.failed ? 'alert' : 'status'}>{row.subject ? ' · ' : ''}{workState}</span>}
        </> : undefined;
        return <GroupedRow key={row.classId} to={classroomLink(row.classId)}
          leading={<SubjectGlyph subject={row.subject || row.name} />} title={row.name} meta={meta} />;
      })}
    </GroupedList>;
  }
  if (stale) content = <>{content}<StaleRefreshNotice paused={classroom.classes.isPaused} error={classroom.classes.error}
    locale={locale} online={online} busy={classroom.classes.isFetching || classroom.pending} onRetry={() => classroom.refetch()} /></>;
  return <section className="v-home-module v-home-classes" aria-labelledby="student-classes-title">
    <HomeSectionHeading id="student-classes-title" title={p('Your classes')} to="/dashboard/classes" linkLabel={p('All classes')} />
    {content}
  </section>;
}

export default function ConnectedStudentHome({ account, active, locale, recommendation }) {
  const classroom = useClassroomHome({ personId: account.id, workspaceId: active.id, role: 'student', locale, detailLimit: 4 });
  const sessions = useConnectedLearningOverview();
  const practice = usePracticeQueue();
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const currentAction = recommendation.isError || recommendation.isPaused ? null : recommendation.data;
  const emptySessions = sessions.data && !sessions.isError && !sessions.isPaused && !sessions.more && sessions.saved === 0;

  return <div className="v-home-student-sections" data-history={emptySessions ? 'empty' : 'available'}>
    <HomeDueNext classroom={classroom} practice={practice} locale={locale} currentAction={currentAction} workspaceId={active.id} online={online} />
    <HomeSubjects accountId={account.id} workspaceId={active.id} locale={locale} online={online} />
    <div className="v-home-activity-grid">
      <HomeClasses classroom={classroom} locale={locale} online={online} />
      <RecentLearning sessions={sessions} accountId={account.id} workspaceId={active.id} locale={locale} currentAction={currentAction} online={online} />
    </div>
  </div>;
}
