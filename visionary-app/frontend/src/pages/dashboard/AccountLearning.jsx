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
import TopicPractice from '@/components/dashboard/TopicPractice';
import { exampleParams, requestedCurriculum } from '@/lib/curriculumLinks';
import PersonalCurriculum from '@/components/dashboard/PersonalCurriculum';
import PublishedStudyEntry from '@/components/dashboard/PublishedStudyEntry';
import PersonalLearningWorkspace from '@/components/dashboard/PersonalLearningWorkspace';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import ConnectedCurriculumDrafts from '@/components/dashboard/ConnectedCurriculumDrafts';
import { curriculumDraftLink, curriculumDraftSelection } from '@/services/localMigrationClient';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';

export default function AccountLearning({ practice = false }) {
  const { account } = useAuth();
  const { ctx, active, workspaces } = useWorkspace();
  const { locale, role, workspaceId } = ctx;
  const [params] = useSearchParams();
  const { topicId } = useParams();
  const t = connectedSurfaceCopy(locale);
  const copy = learningCopy(locale);
  const hasEarlierCurriculum = account.account_features?.curriculum_draft_transfer &&
    ['student', 'teacher', 'professional'].includes(account.identity);

  if (topicId) return <Navigate replace to={'/dashboard/learn?' + new URLSearchParams({ node: topicId })} />;
  if (!practice && params.get('view') === 'earlier-outlines' && hasEarlierCurriculum) {
    const workspace = workspaces?.find(row => row.isPersonal && row.role === 'OWNER');
    return <ConnectedCurriculumDrafts workspaceId={workspace?.id} selection={curriculumDraftSelection(params)} locale={locale} />;
  }
  if (['assignment', 'unit', 'chapter', 'book', 'bridgeTransition', 'fromClass'].some(key => params.has(key))) {
    return <UnavailableRecord area="learn" />;
  }

  const resumeSession = practice ? null : params.get('session');
  const selectedTopic = params.get('node');
  const history = !practice && !resumeSession && params.get('view') === 'history';
  const student = role === 'student';
  const personal = active?.isPersonal && active.role === 'OWNER';
  const personalCurriculum = personal && (student || role === 'professional');
  const title = copy(practice ? 'Practice' : 'Learn');
  const icon = practice ? Target : BookOpen;
  if ((student || practice || resumeSession || history) && !personal) {
    return <div className="v-page" lang={locale}>
      <WorkspaceIntro title={title} icon={icon} />
      <PersonalLearningWorkspace locale={locale} />
    </div>;
  }

  if (student && practice && params.get('explore') === '1' && params.has('curriculum')) {
    const nodeId = requestedCurriculum(params);
    const options = exampleParams(params);
    return <div className="v-page v-learn-page v-practice-page" lang={options.teach || locale}>
      <TopicPractice key={JSON.stringify([account.id, workspaceId, nodeId, options.lab, options.teach])}
        accountId={account.id} workspaceId={workspaceId} nodeId={nodeId} options={options} locale={options.teach || locale} />
    </div>;
  }

  let content;
  if (practice) content = <ConnectedPracticeQueue locale={locale} />;
  else if (resumeSession) {
    content = <ConnectedLessonResume locale={locale} sessionId={resumeSession} openPractice={params.get('step') === 'practice'} />;
  } else if (history) content = <ConnectedLearningHistory accountId={account.id} embedded />;
  else if (personalCurriculum) content = <>
    <PersonalCurriculum accountId={account.id} workspaceId={workspaceId} locale={locale} lab={student ? exampleParams(params).lab : undefined}>
      {selectedTopic && <PublishedStudyEntry key={`${account.id}:${workspaceId}:${selectedTopic}`}
        accountId={account.id} workspaceId={workspaceId} topicId={selectedTopic} locale={locale} />}
    </PersonalCurriculum>
    {role === 'professional' && <ProductAction to="/dashboard/learn/sources">{t('Open learning library')}</ProductAction>}
  </>;
  else content = <ProductPanel aria-labelledby="learning-library-title">
    <ProductState titleId="learning-library-title" title={t('Learning library')} icon={BookOpen}
      description={t('Browse the curriculum sources available in this workspace.')}
      actions={<ProductAction to="/dashboard/learn/sources">{t('Open learning library')}</ProductAction>} />
  </ProductPanel>;

  return <div className={'v-page v-learn-page' + (practice ? ' v-practice-page' : '')} lang={locale}>
    {!resumeSession && !(personalCurriculum && selectedTopic && !practice && !resumeSession && !history) && <WorkspaceIntro title={title} icon={practice ? undefined : icon} />}
    {content}
    {practice && <ConnectedLearningHistory accountId={account.id} embedded disclosureTitle={t('Recent learning')} />}
    {personal && !practice && !history && !resumeSession && <WorkspaceDetails title={workspacePresentationCopy(locale)('learn')} className="v-learning-options">
      {hasEarlierCurriculum && <ProductAction to={curriculumDraftLink()}>
        {deviceTransferCopy(locale, 'Earlier curriculum drafts')}
      </ProductAction>}
      <ConnectedLearningHistory accountId={account.id} embedded />
    </WorkspaceDetails>}
  </div>;
}
