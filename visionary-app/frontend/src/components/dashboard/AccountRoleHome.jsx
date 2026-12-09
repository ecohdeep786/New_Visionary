import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { guardianClient, guardianKey, guardianMode, guardianRoute, guardianSelection, loadGuardianPage } from '@/services/guardianClient';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useContinuityNext } from '@/hooks/useContinuityNext';
import { supportsContinuityHome } from '@/services/continuityClient';
import { homeCopy } from '@/lib/homeCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import { roomCopy } from '@/lib/roomCopy';
import { roleMentorCopy } from '@/lib/roleMentorCopy';
import { workspaceText } from '@/lib/workspaceStrings';
import GettingStarted from '@/components/onboarding/GettingStarted';
import GuideMark from './GuideMark';
import HomePriority from './HomePriority';
import ConnectedStudentHome from './ConnectedStudentHome';
import PersonalLearningWorkspace from './PersonalLearningWorkspace';
import StagePresentationSummary from './StagePresentationSummary';
import ProductAction from '@/components/ui/ProductAction';
import ContinueCard from '@/components/continuity/ContinueCard';

const priorities = {
  student: {
    title: 'Choose something to understand', detail: 'Begin with one idea, explore it, then put it to use.',
    action: ['Choose a learning journey', 'learn'], alternative: ['Explore a project', 'build'],
    reason: 'A starting point, not an assessment of what you know.', source: 'Your selected learner role',
  },
  teacher: {
    title: 'Prepare your next lesson', detail: 'Review the objective, explanation and checks before sharing with a class.',
    action: ['Open preparation', 'prepare'], alternative: ['View classwork', 'classes'],
    reason: 'Start with the idea you want your learners to understand.', source: 'Your selected teacher role',
  },
  parent: {
    title: 'Connect before viewing progress', detail: 'Request permission to see a child’s learning summary. Family billing does not grant access.',
    action: ['Connect with a child', 'child'], alternative: ['Review sharing boundaries', 'privacy'],
    reason: 'Read-only progress shared with you. Private questions, conversations, notes, and drafts remain private.',
  },
  professional: {
    title: 'Give your next skill a clear purpose', detail: 'Choose a work problem or career goal to guide your learning.',
    action: ['Set a skill goal', 'career'], alternative: ['Explore learning', 'learn'],
    reason: 'Your professional workspace starts with the outcome you want.', source: 'Your selected professional role',
  },
  organization: {
    title: 'Bring your people together', detail: 'Start with invitations, then organize connected people into cohorts.',
    action: ['Manage people', 'people'], alternative: ['Review cohorts', 'cohorts'],
    reason: 'Only connected work belongs here',
  },
};

const overviews = {
  teacher: {
    title: 'Teaching workspace', scope: 'Class evidence and your own learning stay separate. Private learner doubts are not included.',
    links: [['Open classes','classes'], ['Open lesson drafts','prepare'], ['Your own growth','growth']],
  },
  parent: {
    title: 'Your child’s week', scope: 'Read-only progress shared with you. Private questions, conversations, notes, and drafts remain private.',
    links: [['Manage child connections','child']],
  },
  professional: {
    title: 'Your next capability', scope: 'Your target guides the same learning, practice, and building loop. An employer does not gain access to this personal evidence.',
    links: [['Set a career target','career'], ['Build your portfolio','build']],
  },
  organization: {
    title: 'Organization readiness', scope: 'Operational totals and explicitly shared class evidence only. Individual personal learning is not included.',
    links: [['People and permissions','people'], ['Cohorts','cohorts'], ['Curriculum','curriculum'], ['Teaching library','library']],
  },
};

function RoleOverview({ role, locale }) {
  const t = roleMentorCopy(locale);
  const overview = overviews[role];
  return <details className="v-details v-role-overview"><summary>{workspacePresentationCopy(locale)(role)}</summary>
    <div className="v-details-body"><h2 className="text-lg font-medium">{t(overview.title)}</h2>
      <p className="v-muted mt-2">{t(overview.scope)}</p>
      <p className="v-muted mt-3">{roomCopy(locale).unavailable}</p>
      {role === 'organization' && <dl className="grid grid-cols-2 gap-4 mt-5">
        {['Linked classes','Active memberships','Learners in linked classes','Submissions awaiting review'].map(label =>
          <div key={label}><dt className="v-muted">{t(label)}</dt><dd className="text-xl" aria-label={roomCopy(locale).unavailable}>—</dd></div>)}</dl>}
      <div className="v-home-actions">{overview.links.map(([label, path]) =>
        <ProductAction key={path} to={'/dashboard/' + path}>{t(label)}</ProductAction>)}</div>
    </div>
  </details>;
}

function FamilyHome({ account, context, priority, params }) {
  const { personId, workspaceId, locale } = context;
  const selection = guardianSelection(params);
  const current = useQuery({
    queryKey: guardianKey(personId, workspaceId, 'home', selection),
    queryFn: ({ signal }) => loadGuardianPage(guardianClient(personId, workspaceId, () => firebaseAuth.currentProfile()?.id),
      'home', selection, account, signal),
    retry: false, staleTime: 0, refetchOnWindowFocus: 'always',
  });
  const list = current.isError ? null : current.data?.list;
  const saved = list?.position;
  const selected = list?.items.find(item => item.state === 'active' && item.id === saved?.linkId)
    ?? list?.items.find(item => item.state === 'active');
  if (!selected) return <HomePriority role="parent" priority={priority} locale={locale} />;
  const resume = selected.id === saved?.linkId;
  return <HomePriority role="parent" locale={locale} priority={{
    title: resume ? 'Your report is ready to resume' : 'A shared report is ready',
    detail: selected.learnerName,
    action: { label: resume ? 'Continue report' : 'Open report', path: guardianRoute('reports', {
      child: selected.id, ...(resume && { period: saved.snapshotId, section: saved.section, question: saved.questionId }),
    }) },
    alternative: { label: 'View children', path: guardianRoute('children') },
    reason: resume ? 'Your place is saved to your account.' : 'View the period shared with you.',
    source: 'Shared learning report',
  }} />;
}

export default function AccountRoleHome() {
  const { account } = useAuth();
  const { ctx, active, presentation } = useWorkspace();
  const { role, locale } = ctx;
  const copy = homeCopy(locale);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const family = guardianMode(account, active, pathname) === 'home';
  const recommendation = useContinuityNext(account.id, active.id, role);
  const connectedHome = supportsContinuityHome(role);
  if (role !== 'organization' && ['journey','topic','session'].some(key => params.has(key))) {
    return <Navigate replace to={'/dashboard/ask?' + params.toString()} />;
  }
  const choice = priorities[role];
  const action = ([label, area]) => ({ label: copy(label), path: '/dashboard/' + area });
  const priority = {
    title: copy(choice.title), detail: copy(choice.detail), action: action(choice.action), alternative: action(choice.alternative),
    reason: copy(choice.reason), source: choice.source ? copy(choice.source) : workspaceText(locale, 'role_' + role),
  };
  const roleName = workspaceText(locale, 'role_' + role);
  const workspaceName = active.isPersonal ? (role === 'organization' ? account.org_name || active.name : roleName) : active.name;
  const name = account.full_name?.trim().split(/\s+/)[0] || account.email?.split('@')[0] || active.name;
  const learningRole = role === 'student' || role === 'professional';
  const personalStudent = role === 'student' && active.isPersonal && active.role === 'OWNER';
  return <div className={'v-page v-home stage-' + presentation.tier} lang={locale}>
    <header className="v-home-header">
      <div><p className="v-home-eyebrow">{workspaceName}</p><h1 className="v-title">{copy('Welcome back, {name}.', { name })}</h1>
        <div className="v-home-context"><p className="v-home-boundary">{copy(role === 'organization' ? 'Only connected work belongs here' : 'Sharing is always scoped')}</p>
          {learningRole && <StagePresentationSummary presentation={presentation} locale={locale} />}
        </div>
      </div>
      <div className="v-home-header-tools"><GettingStarted /></div>
    </header>
    {connectedHome && <ContinueCard role={role} locale={locale} priority={priority} recommendation={recommendation} />}
    {personalStudent && <ConnectedStudentHome account={account} active={active} locale={locale} recommendation={recommendation} />}
    {role === 'student' && !personalStudent && <PersonalLearningWorkspace locale={locale} />}
    {family ? <FamilyHome account={account} context={ctx} priority={priority} params={params} />
      : !connectedHome && <HomePriority role={role} priority={priority} locale={locale} />}
    {personalStudent && <details className="v-home-module v-home-memory">
      <summary>{copy('Things I remember about you')}</summary>
      <p className="v-muted">{roomCopy(locale).memory}</p>
      <div className="v-home-actions mt-4"><ProductAction to="/dashboard/learn">{copy('Open learning outline')}</ProductAction>
        <ProductAction to="/dashboard/privacy">{copy('Review sharing boundaries')}</ProductAction></div>
    </details>}
    {!family && role !== 'student' && (role !== 'teacher' || !recommendation.isPending && !recommendation.data?.teaching) &&
      <RoleOverview role={role} locale={locale} />}
    {role !== 'organization' && role !== 'student' && <section className="v-home-guide" aria-labelledby="home-guide">
      <GuideMark size={32} /><div><h2 id="home-guide">Visionary Guide</h2></div>
      <ProductAction to="/dashboard/ask">{connectedSurfaceCopy(locale)('Open Guide')}<ArrowRight size={16} aria-hidden="true" /></ProductAction>
    </section>}
  </div>;
}
