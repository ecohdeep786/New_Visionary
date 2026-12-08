import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen, Target } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { learningCopy } from '@/lib/learningCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import ConnectedLearningHistory from '@/components/dashboard/ConnectedLearningHistory';
import ConnectedLessonResume from '@/components/dashboard/ConnectedLessonResume';
import ConnectedPracticeQueue from '@/components/dashboard/ConnectedPracticeQueue';
import PersonalCurriculum from '@/components/dashboard/PersonalCurriculum';
import PersonalLearningWorkspace from '@/components/dashboard/PersonalLearningWorkspace';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';

export default function AccountLearning({ practice = false }) {
  const { account } = useAuth();
  const { ctx, active } = useWorkspace();
  const { locale, role, workspaceId } = ctx;
  const [params] = useSearchParams();
  const { topicId } = useParams();
  const t = connectedSurfaceCopy(locale);
  const copy = learningCopy(locale);

  if (topicId) return <Navigate replace to={'/dashboard/learn?' + new URLSearchParams({ node: topicId })} />;
  if (['assignment', 'unit', 'chapter', 'book', 'bridgeTransition', 'fromClass'].some(key => params.has(key))) {
    return <UnavailableRecord area="learn" />;
  }

  const resumeSession = practice ? null : params.get('session');
  const student = role === 'student';
  const personal = active?.isPersonal && active.role === 'OWNER';
  const title = copy(practice ? 'Your next practice' : 'Learn');
  const icon = practice ? Target : BookOpen;
  if ((student || practice || resumeSession) && !personal) {
    return <div className="v-page" lang={locale}>
      <WorkspaceIntro title={title} icon={icon} />
      <PersonalLearningWorkspace locale={locale} />
    </div>;
  }

  const explore = <ProductAction to="/dashboard/explore">{t('Explore published sources')}</ProductAction>;
  let content;
  if (practice) content = <ConnectedPracticeQueue locale={locale} />;
  else if (resumeSession) {
    content = <ConnectedLessonResume locale={locale} sessionId={resumeSession} openPractice={params.get('step') === 'practice'} />;
  } else if (student) content = <PersonalCurriculum accountId={account.id} workspaceId={workspaceId} locale={locale} />;
  else content = <ProductPanel aria-labelledby="live-learning-sources">
    <ProductState titleId="live-learning-sources" title={t('Published sources')} icon={BookOpen}
      description={t('Browse the curriculum sources available in this workspace.')} actions={explore} />
  </ProductPanel>;

  return <div className="v-page v-learn-page" lang={locale}>
    <WorkspaceIntro title={title} description={!practice && student && !resumeSession ? copy('Your curriculum, subject by subject.') : undefined} icon={icon}>
      {!practice && student && !resumeSession && explore}
    </WorkspaceIntro>
    {content}
    {personal && <WorkspaceDetails title={workspacePresentationCopy(locale)('learn')} className="v-learning-options">
      <ConnectedLearningHistory accountId={account.id} embedded />
    </WorkspaceDetails>}
  </div>;
}
