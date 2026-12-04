import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, CheckCircle2, LibraryBig, RotateCcw } from 'lucide-react';
import { useLearningLibrary } from '@/hooks/useLearningLibrary';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { conceptLabel, phaseDescription, phaseKey } from '@/lib/learningSessionPresentation';

const groups = [
  ['stage', 'Stages'],
  ['board', 'Boards'],
  ['grade', 'Grades'],
  ['source', 'Sources'],
  ['subject', 'Subjects'],
  ['book', 'Books'],
  ['chapter', 'Chapters'],
  ['topic', 'Topics'],
];
const root = '/dashboard/learn/sources';
const address = id => `${root}?node=${encodeURIComponent(id)}`;

function ContinueCard({ session, t }) {
  if (!session) return <section className="v-card">
    <p className="v-section-label">{t('Continue learning')}</p>
    <h2 className="mt-2 text-xl font-medium">{t('No saved learning yet')}</h2>
    <p className="v-muted mt-2">{t('Start a lesson to see your progress here.')}</p>
    <div className="mt-4 flex flex-wrap gap-3"><Link className="v-button primary" to={root}>{t('Browse curriculum')}<ArrowRight size={16} aria-hidden="true" /></Link></div>
  </section>;
  const practiceReady = ['check_passed', 'review_suggested'].includes(session.phase);
  return <section className="v-card">
    <p className="v-section-label">{t('Continue where you left off')}</p>
    <h2 className="mt-2 text-xl font-medium">{conceptLabel(session.concept)}</h2>
    <p className="v-muted mt-2">{phaseDescription(session.phase, session.status)}</p>
    <p className="mt-3 text-sm font-medium">{t(phaseKey(session.phase, session.status))}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <Link className="v-button primary" to={practiceReady ? '/dashboard/practice' : `/dashboard/learn?session=${encodeURIComponent(session.id)}`}>{practiceReady ? t('Practice') : t('Continue learning')}<ArrowRight size={16} aria-hidden="true" /></Link>
      <Link className="v-button" to={`/dashboard/learn?session=${encodeURIComponent(session.id)}`}>{t('Open lesson')}</Link>
      <Link className="v-button" to={`/dashboard/ask?learning=${encodeURIComponent(session.id)}`}>{t('Ask about this lesson')}</Link>
    </div>
  </section>;
}

function ResumeSession({ session, t }) {
  if (!session) return <section className="v-card" role="status">
    <h2 className="text-xl font-medium">{t('This learning session is unavailable')}</h2>
    <p className="v-muted mt-2">{t('Open Learn to start another lesson or browse your curriculum.')}</p>
    <Link className="v-button mt-4" to="/dashboard/learn">{t('Back to Learn')}</Link>
  </section>;
  const current = session.phase === 'check' ? 1 : ['check_passed', 'review_suggested'].includes(session.phase) ? 2 : 0;
  return <section className="v-card" aria-labelledby="resume-session-title">
    <p className="v-section-label">{t('Your learning journey')}</p>
    <h2 id="resume-session-title" className="mt-2 text-xl font-medium">{conceptLabel(session.concept)}</h2>
    <p className="v-muted mt-2">{phaseDescription(session.phase, session.status)}</p>
    <div className="mt-4 flex flex-wrap gap-2 text-sm">{[['Understand', 'explain'], ['Check', 'check'], ['Practice', 'practice'], ['Build', 'build']].map(([label, key], index) => <span key={key} className="v-learning-step" aria-current={index === current ? 'step' : undefined}>{t(label)}</span>)}</div>
    <p className="v-notice mt-4" role="status">{t('The connected teaching view is being prepared. Your session, source and place are saved.')}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <Link className="v-button primary" to={`/dashboard/ask?learning=${encodeURIComponent(session.id)}`}>{t('Ask about this lesson')}</Link>
      <Link className="v-button" to="/dashboard/practice">{t('Practice')}</Link>
      <Link className="v-button" to="/dashboard/learn">{t('Back to Learn')}</Link>
    </div>
  </section>;
}

export default function ConnectedLearnHub({ account, workspaceId, locale }) {
  const t = connectedSurfaceCopy(locale);
  const [params] = useSearchParams();
  const sessionId = params.get('session');
  const sessions = useConnectedLearningOverview();
  const session = sessionId ? sessions.items.find(item => item.id === sessionId) : null;
  const library = useLearningLibrary({ accountId: account.id, workspaceId, locale, enabled: Boolean(account.id && workspaceId) });
  const items = library.data?.items || [];
  const availableGroups = groups.filter(([kind]) => items.some(item => item.kind === kind));
  const disabled = library.error?.code === 'library_unavailable';
  const loading = library.isPending || library.isFetching;

  if (sessionId) return <ResumeSession session={session} t={t} />;

  return <>
    <ContinueCard session={sessions.latest} t={t} />
    <section className="v-card" aria-labelledby="curriculum-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="v-section-label">{t('Your learning journey')}</p><h2 id="curriculum-title" className="mt-1 text-xl font-medium">{t('Your curriculum')}</h2></div>
        <Link className="v-button" to={root}>{t('Browse curriculum')}<ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      {loading && <p className="v-muted mt-4" role="status">{t('Checking available sources…')}</p>}
      {!loading && (disabled || library.isError) && <p className="v-notice mt-4" role="status">{t('Published sources are not available here yet.')}</p>}
      {!loading && !disabled && !library.isError && availableGroups.length === 0 && <div className="mt-5 rounded-2xl border border-[var(--v-border)] bg-[var(--v-canvas)] p-5">
        <p className="flex items-center gap-2 font-medium"><LibraryBig size={20} aria-hidden="true" />{t('Curriculum is being prepared')}</p>
        <p className="v-muted mt-2">{t('Your board, class and subjects are saved from setup. When your school or Visionary publishes sources, they will appear here.')}</p>
      </div>}
      {availableGroups.map(([kind, heading]) => <section key={kind} className="mt-5" aria-labelledby={`learn-${kind}`}>
        <h3 id={`learn-${kind}`} className="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--v-muted)]">{t(heading)}</h3>
        <div className="v-subject-grid mt-3">{items.filter(item => item.kind === kind).map(item => <Link className="v-subject-card" key={item.id} to={address(item.id)}>
          <span className="v-subject-symbol"><BookOpen size={22} aria-hidden="true" /></span>
          <span><strong>{item.title}</strong>{item.publication && <span className="v-muted">{item.publication.provider} · {item.publication.edition}</span>}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>)}</div>
      </section>)}
    </section>
    <section className="v-card"><p className="v-section-label">{t('Your learning journey')}</p><h2 className="mt-2 text-xl font-medium">{t('Understand, check, practise, build.')}</h2>
      <p className="v-muted mt-2">{t('Each lesson keeps your place, your checks and your project work together. Asking a doubt from a lesson returns you to the same point.')}</p>
      <div className="mt-4 flex flex-wrap gap-2 text-sm"><span className="v-learning-step"><CheckCircle2 size={15} aria-hidden="true" /> {t('Understand')}</span><span className="v-learning-step"><CheckCircle2 size={15} aria-hidden="true" /> {t('Check')}</span><span className="v-learning-step"><RotateCcw size={15} aria-hidden="true" /> {t('Practice')}</span><span className="v-learning-step"><BookOpen size={15} aria-hidden="true" /> {t('Build')}</span></div>
    </section>
  </>;
}
