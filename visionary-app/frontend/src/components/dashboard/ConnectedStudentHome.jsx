import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, CheckCircle2, ClipboardCheck, Hammer, RotateCcw, Sparkles } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import GuideMark from './GuideMark';
import { homeCopy } from '@/lib/homeCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { onboardingLearningContext } from '@/lib/onboardingLearningContext';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { conceptLabel, phaseDescription, phaseKey } from '@/lib/learningSessionPresentation';
import { dateLocale } from '@/lib/datetime';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';

function SessionLine({ item, locale, t }) {
  const formatter = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  return <Link className="v-home-row" to={`/dashboard/learn?session=${encodeURIComponent(item.id)}`}>
    <div className="v-home-row-copy">
      <p className="v-home-row-title">{conceptLabel(item.concept)}</p>
      <p className="v-muted">{t(phaseKey(item.phase, item.status))} · <time dateTime={item.updatedAt}>{formatter.format(new Date(item.updatedAt))}</time></p>
    </div>
    <span className="v-home-row-action" aria-hidden="true"><ArrowRight size={18} /></span>
  </Link>;
}

export default function ConnectedStudentHome({ account, active, locale }) {
  const t = connectedSurfaceCopy(locale);
  const curriculumCopy = personalCurriculumCopy(locale);
  const copy = homeCopy(locale);
  const sessions = useConnectedLearningOverview();
  // Counts describe the one loaded page of saved sessions; a further page is
  // shown as "n+" rather than implying a total.
  const count = value => sessions.more ? `${value}+` : value;
  // The saved place in the personal curriculum comes from the same server-owned
  // release as the outline; a saved lesson follows it, and a fresh start follows both.
  const place = useCurriculumProgress(account.id, active.id);
  const context = onboardingLearningContext(account);
  const subjects = Array.isArray(context?.subjects) ? context.subjects.filter(Boolean) : [];
  const latest = sessions.latest;
  const practiceDue = sessions.practiceDue.length;
  const practiceReady = Boolean(latest && ['check_passed', 'review_suggested'].includes(latest.phase));
  const askHref = latest ? `/dashboard/ask?learning=${encodeURIComponent(latest.id)}` : '/dashboard/ask';
  const saved = place.data?.progress || null;
  // Unknown and failed reads are not empty learning records. Preserve any valid
  // saved state, but never replace an unavailable first read with a fresh start.
  const waiting = query => query.isPending && !query.isPaused && !query.data;
  const failed = query => query.isError || query.isPaused;
  const checking = waiting(place) || waiting(sessions);
  const unavailable = !checking && !saved && !latest && (failed(place) || failed(sessions));
  const retrySavedState = () => { void Promise.all([place.refetch(), sessions.refetch()]); };
  const opened = value => new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(new Date(value));
  const next = saved
    ? { eyebrow: curriculumCopy('Continue where you left off'), title: saved.title,
      detail: `${saved.trail.map(item => item.title).join(' › ')} · ${curriculumCopy('Opened on {date}', { date: opened(saved.updatedAt) })}`,
      primary: { to: `/dashboard/learn?node=${encodeURIComponent(saved.nodeId)}`, label: curriculumCopy('Continue') },
      secondary: { to: '/dashboard/learn', label: t('Browse curriculum') },
      reason: curriculumCopy('Your place is saved to your account.') }
    : latest
      ? { eyebrow: t('Continue where you left off'), title: conceptLabel(latest.concept), detail: t(phaseDescription(latest.phase, latest.status)),
        primary: { to: practiceReady ? '/dashboard/practice' : `/dashboard/learn?session=${encodeURIComponent(latest.id)}`, label: practiceReady ? t('Practice') : t('Continue learning') },
        secondary: { to: practiceReady ? `/dashboard/learn?session=${encodeURIComponent(latest.id)}` : '/dashboard/learn', label: practiceReady ? t('Open lesson') : t('Browse curriculum') },
        reason: t('Your place is saved. Continue when you are ready.') }
      : { eyebrow: copy('Next for you'), title: t('Start learning'), detail: copy('Begin with one idea, explore it, then put it to use.'),
        primary: { to: '/dashboard/learn', label: t('Start learning') },
        secondary: { to: '/dashboard/learn', label: t('Browse curriculum') },
        reason: t('Start with a subject from your curriculum, or explore a short example lesson first.') };

  return <>
    <ProductPanel variant="soft" className="v-home-priority v-student-hero" aria-labelledby="student-next-step" data-role="student">
      <div className="v-home-priority-copy">
        {checking
          ? <><p className="v-home-priority-label"><Sparkles size={16} aria-hidden="true" />{copy('Next for you')}</p>
            <h2 id="student-next-step">{curriculumCopy('Checking where you left off…')}</h2>
            <div className="v-home-actions"><Link className="v-home-secondary" to="/dashboard/learn">{t('Browse curriculum')}</Link></div></>
          : unavailable ? <ProductState icon={RotateCcw} titleId="student-next-step" title={t('Learning state could not be checked.')}
            description={t('Your saved place and sessions are unavailable right now. Try again without losing your saved work.')} live="alert"
            actions={<><ProductAction variant="primary" busy={place.isFetching || sessions.isFetching} onClick={retrySavedState}>{t('Try again')}</ProductAction><Link className="v-home-secondary" to="/dashboard/learn">{t('Browse curriculum')}</Link></>} />
          : <>
            <p className="v-home-priority-label"><Sparkles size={16} aria-hidden="true" />{next.eyebrow}</p>
            <h2 id="student-next-step">{next.title}</h2>
            <p className="v-muted">{next.detail}</p>
            <div className="v-home-actions">
              <ProductAction variant="primary" to={next.primary.to}>{next.primary.label}<ArrowRight size={18} aria-hidden="true" /></ProductAction>
              {next.primary.to !== next.secondary.to && <Link className="v-home-secondary" to={next.secondary.to}>{next.secondary.label}</Link>}
            </div>
            <details className="v-home-reason"><summary>{copy('Why this?')}</summary>
              <p>{next.reason}</p>
              <p>{[context?.board, context?.classLevel].filter(Boolean).join(' · ') || t('Your learning journey')} · {t('Saved sessions')}: {sessions.data ? count(sessions.saved) : '—'}</p>
            </details>
            {failed(place) && <div className="mt-4" role="alert"><p className="v-muted">{t('Some saved learning could not be checked. Retry before relying on this context.')}</p><ProductAction className="mt-3" busy={place.isFetching} onClick={() => place.refetch()}>{t('Try again')}</ProductAction></div>}
          </>}
      </div>
      <SpotIllustration subject="learn" className="v-home-priority-art" />
    </ProductPanel>

    <ProductPanel variant="plain" className="v-student-stats" aria-labelledby="student-week-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="v-section-label">{t('Your learning')}</p><h2 id="student-week-title" className="mt-1 text-xl font-medium">{t('At a glance')}</h2></div>
        <Link className="v-action-link text-sm" to="/dashboard/learn">{t('Browse curriculum')}<ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [sessions.active.length, t('Active lessons'), BookOpen],
          [sessions.passed.length, t('Checks passed'), CheckCircle2],
          [practiceDue, t('Practice due'), RotateCcw],
          [sessions.saved, t('Saved sessions'), ClipboardCheck],
        ].map(([value, label, Icon]) => <div className="v-student-stat" key={label}>
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
          <strong>{sessions.data ? count(value) : '—'}</strong><span>{label}</span>
        </div>)}
      </div>
      {sessions.isError && <div className="mt-4" role="alert"><p className="v-muted">{t('Saved learning could not be loaded. Check your connection and retry.')}</p><ProductAction className="mt-3" busy={sessions.isFetching} onClick={() => sessions.refetch()}>{t('Try again')}</ProductAction></div>}
      {sessions.isPaused && <p className="v-muted mt-4" role="status">{t('Reconnect to check your saved learning.')}</p>}
      {sessions.isPending && !sessions.isPaused && !sessions.data && <p className="v-muted mt-4" role="status">{t('Checking your saved sessions…')}</p>}
    </ProductPanel>

    <div className="v-home-modules">
      <section className="v-home-module" aria-labelledby="student-subjects-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="student-subjects-title" className="v-home-plan-title">{t('Your subjects')}</h2>
          <Link className="v-action-link text-sm" to="/dashboard/learn">{t('Browse curriculum')}<ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        {subjects.length ? <div className="v-subject-grid mt-4">{subjects.map(subject => <Link className="v-subject-card" key={subject} to="/dashboard/learn">
          <span className="v-subject-symbol"><BookOpen size={24} aria-hidden="true" /></span>
          <span><strong>{subject}</strong><span className="v-muted">{context?.board || ''}{context?.classLevel ? ` · ${context.classLevel}` : ''}</span></span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>)}</div> : <p className="v-muted mt-3">{t('Browse the published curriculum to find your subjects.')}</p>}
      </section>

      <section className="v-home-module" aria-labelledby="student-activity-title">
        <h2 id="student-activity-title" className="v-home-plan-title">{t('Recent activity')}</h2>
        {sessions.data
          ? sessions.items.length
            ? <div className="mt-3">{sessions.items.slice(0, 4).map(item => <SessionLine key={item.id} item={item} locale={locale} t={t} />)}</div>
            : <p className="v-muted mt-3">{t('No saved learning yet')}. {t('Start a lesson to see your progress here.')}</p>
          : sessions.isError
            ? <p className="v-muted mt-3" role="alert">{t('Saved learning could not be loaded. Check your connection and retry.')}</p>
            : sessions.isPaused
              ? <p className="v-muted mt-3" role="status">{t('Reconnect to check your saved learning.')}</p>
              : <p className="v-muted mt-3" role="status">{t('Checking your saved sessions…')}</p>}
      </section>

      <section className="v-home-module" aria-labelledby="student-next-actions">
        <h2 id="student-next-actions" className="v-home-plan-title">{t('What next?')}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link className="v-student-action" to="/dashboard/practice">
            <RotateCcw size={20} aria-hidden="true" /><strong>{t('Practice due')}</strong>
            <span>{!sessions.data ? t('Practice availability could not be checked.') : practiceDue ? t(practiceDue === 1 ? '1 lesson is ready for review.' : '{count} lessons are ready for review.', { count: practiceDue }) : t('No practice due')}</span>
          </Link>
          <Link className="v-student-action" to="/dashboard/build">
            <Hammer size={20} aria-hidden="true" /><strong>Build</strong>
            <span>{t('Turn an idea into a private project.')}</span>
          </Link>
        </div>
      </section>
    </div>

    <section className="v-home-guide" aria-labelledby="student-guide-title">
      <GuideMark size={32} />
      <div><h2 id="student-guide-title">{copy('Need help along the way?')}</h2><p className="v-muted">{latest ? t('Ask about this lesson') : t('Ask a subject question in your own words.')}</p></div>
      <ProductAction to={askHref}>{copy('Ask Visionary Guide')}<ArrowRight size={16} aria-hidden="true" /></ProductAction>
    </section>
    <p className="v-muted text-sm">{t('Your learning journey')} · {active?.name || ''}</p>
  </>;
}
