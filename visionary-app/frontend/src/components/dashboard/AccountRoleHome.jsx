import { HomeHeading } from './HomeFeature';
import { HomeUpdates, HomeSearch } from './HomeWorkspace';
import { homeActivityCopy } from '@/lib/homeActivityCopy';
import { useHomeActivity } from '@/hooks/useHomeActivity';
import { useClassroomHome } from '@/hooks/useClassroomHome';
import StudyArt from '@/components/ui/StudyArt';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useContinuityNext } from '@/hooks/useContinuityNext';
import { homeCopy } from '@/lib/homeCopy';
import { onboardingLearningContext, learningSetupContextParts } from '@/lib/onboardingLearningContext';
import { cohortCopy } from '@/lib/cohortCopy';
import { memberCohortLink, memberCohortsEnabled } from '@/services/memberCohortsClient';
import { guideContinuityCopy } from '@/lib/guideContinuityCopy';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import { roleMentorCopy } from '@/lib/roleMentorCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { workspaceText } from '@/lib/workspaceStrings';
import GettingStarted from '@/components/onboarding/GettingStarted';
import GuideMark from './GuideMark';
import ConnectedTeacherHome from './ConnectedTeacherHome';
import StagePresentationSummary from './StagePresentationSummary';
import { RoleSetupCard } from './RoleSetup';
import StudentHome from '@/components/student/StudentHome';
import ProductAction from '@/components/ui/ProductAction';
import ContinueCard from '@/components/continuity/ContinueCard';
import './role-home.css';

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
    title: 'Your child’s progress', detail: 'Request permission to see a child’s learning summary. Family billing does not grant access.',
    action: ['Connect with a child', 'child'], alternative: ['Sharing settings', 'privacy'],
    reason: 'Read-only progress shared with you. Private questions, conversations, notes, and drafts remain private.',
  },
  professional: {
    title: 'What skill would you like to learn?', detail: 'Choose a work problem or career goal to guide your learning.',
    action: ['Set a skill goal', 'career'], alternative: ['Explore learning', 'learn'],
    source: 'Your selected professional role',
  },
  organization: {
    title: 'Invite your team', detail: 'Once people join, you can group them into cohorts.',
    action: ['Manage people', 'people'], alternative: ['Review cohorts', 'cohorts'],
  },
};

const overviews = {
  professional: {
    scope: 'Setting a goal helps you choose what to learn and build. It doesn’t share your personal work with your employer.',
    links: [['Set a career target','career'], ['Build your portfolio','build']],
  },
};

function TeacherTools({ locale, preparationLinked }) {
  const t = roleMentorCopy(locale);
  const items = [
    ...preparationLinked ? [] : [{ path: 'prepare', label: t('Lesson drafts') }],
    { path: 'library', label: t('Teaching library') },
    { path: 'insights', label: primaryWorkspaceCopy(locale)('Teaching insights') },
    { path: 'ask', label: homeActivityCopy(locale)('askVisionary') },
    { path: 'growth', label: t('Teaching goals') },
  ];
  return <nav className="v-teaching-tools" aria-labelledby="teacher-tools-title">
    <h2 id="teacher-tools-title" className="v-home-plan-title">{t('Teaching tools')}</h2>
    <div className="v-teaching-links">
      {items.map(({ path, label }) => <Link key={path} to={'/dashboard/' + path}>
        <StudyArt activity={path} />
        <span>{label}</span>
      </Link>)}
    </div>
  </nav>;
}

function RoleOverview({ role, locale }) {
  const t = roleMentorCopy(locale);
  const overview = overviews[role];
  return <details className="v-role-overview"><summary>{workspacePresentationCopy(locale)(role)}</summary>
    <div className="v-details-body">
      <p className="v-muted">{homeCopy(locale)(overview.scope)}</p>
      <div className="v-home-actions">{overview.links.map(([label, path]) =>
        <ProductAction key={path} to={'/dashboard/' + path}>{t(label)}</ProductAction>)}</div>
    </div>
  </details>;
}

function TeacherSearch({ work, scope }) {
  const home = useClassroomHome(scope);
  return <HomeSearch work={work} classrooms={home.classes.isSuccess && !home.paused
    ? home.rows.filter(row => ![400, 401, 403, 404, 409, 410].includes(row.error?.status)) : []} />;
}

export default function AccountRoleHome() {
  const { account } = useAuth();
  const { ctx, active, presentation } = useWorkspace();
  const { role, locale } = ctx;
  const copy = homeCopy(locale);
  const [params] = useSearchParams();
  const work = useHomeActivity(ctx);
  const recommendation = useContinuityNext(account.id, active.id, role);
  if (role !== 'organization' && ['journey','topic','session'].some(key => params.has(key))) {
    return <Navigate replace to={'/dashboard/ask?' + params.toString()} />;
  }
  const choice = priorities[role];
  const action = ([label, area]) => ({ label: copy(label), path: '/dashboard/' + area });
  const priority = {
    title: copy(choice.title), detail: copy(choice.detail), action: action(choice.action), alternative: action(choice.alternative),
    reason: choice.reason && copy(choice.reason), source: choice.source ? copy(choice.source) : workspaceText(locale, 'role_' + role),
  };
  const personalStudent = role === 'student' && active.isPersonal && active.role === 'OWNER';
  const setupContext = personalStudent ? learningSetupContextParts(onboardingLearningContext(account)) : [];
  if (role === 'student') {
    return <StudentHome account={account} active={active} locale={locale} recommendation={recommendation} setupContext={setupContext} />;
  }
  const setup = (role === 'parent' && recommendation.data?.kind === 'FIRST_STEP') ||
    (role === 'organization' && recommendation.data?.kind === 'FIRST_STEP' && recommendation.data.route === '/dashboard/workspaces') ||
    (role === 'organization' && active.isPersonal && !recommendation.data) ||
    (role === 'parent' && !account.account_features?.guardian);
  return <div className={'v-page v-home stage-' + presentation.tier} data-home={role === 'teacher' ? role : undefined} lang={locale}>
    <header className="v-home-header">
      {role === 'teacher'
        ? <HomeHeading locale={locale}><h1 className="v-title">{workspaceText(locale, 'home')}</h1></HomeHeading>
        : <h1 className="v-title">{workspaceText(locale, 'home')}</h1>}
      {role === 'teacher' ? <TeacherSearch key={work.scope} work={work} scope={ctx} /> : <HomeSearch key={work.scope} work={work} />}
      <div className="v-home-header-tools">
        <GettingStarted />
      </div>
    </header>
    {memberCohortsEnabled(account, active) && <ProductAction to={memberCohortLink()}>
      {cohortCopy(locale)('Open your cohorts')}
    </ProductAction>}
    {role === 'teacher' ? <ConnectedTeacherHome work={work} scope={ctx} recommendation={recommendation} priority={priority} /> : <div className="v-home-agenda">
      {setup ? <RoleSetupCard /> :
        <ContinueCard role={role} locale={locale} priority={priority} recommendation={recommendation} deferralsOnly={false} setupContext={setupContext} />}
    </div>}
    {role !== 'teacher' && <HomeUpdates key={work.scope} work={work} />}
    {role === 'professional' && <div className="v-home-secondary-context">
      <StagePresentationSummary presentation={presentation} locale={locale} label={copy('Study time')} />
      <RoleOverview role={role} locale={locale} />
    </div>}
    {role === 'teacher' && <TeacherTools locale={locale} preparationLinked={!recommendation.isError && !recommendation.isPaused && recommendation.data?.route === '/dashboard/prepare'} />}
    {role !== 'organization' && role !== 'student' && role !== 'teacher' && <Link to="/dashboard/ask" className="v-home-ask-link">
      <GuideMark size={28} />
      <span>{guideContinuityCopy(locale)('Ask a question')}</span>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>}
  </div>;
}
