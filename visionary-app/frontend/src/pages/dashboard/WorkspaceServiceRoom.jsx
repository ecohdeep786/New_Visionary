import { ChartNoAxesCombined, ChevronRight, History } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { usePracticeQueue } from '@/hooks/usePracticeQueue';
import { useWorkspace } from '@/hooks/useWorkspace';
import { learningProgressText } from '@/lib/learningProgressCopy';
import { classroomCopy } from '@/lib/classroomCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import ConnectedLearningHistory from '@/components/dashboard/ConnectedLearningHistory';
import ConnectedPracticeTracks from '@/components/dashboard/ConnectedPracticeTracks';
import ProgressStory from '@/components/dashboard/ProgressStory';
import ExploreChecksPanel from '@/components/dashboard/ExploreChecksPanel';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import ClassroomCurriculumLibrary from '@/components/dashboard/ClassroomCurriculumLibrary';
import TeachingRooms from './TeachingRooms';
import OrganizationRooms from './OrganizationRooms';
import AccountCareer from './AccountCareer';

function LearningEvidence({ accountId, workspaceId, locale, teacher }) {
  const classroom = classroomCopy(locale);
  const t = connectedSurfaceCopy(locale);
  const reading = useCurriculumProgress(accountId, workspaceId, true, { includeRecent: true });
  const practice = usePracticeQueue();
  return <div className="v-page v-progress-page v-learning-evidence" lang={locale}>
    <header className="v-workspace-intro">
      <div className="v-workspace-intro-copy">
        <h1 className="v-title">{t('Progress')}</h1>
        {teacher && <>
          <p className="v-muted">{classroom('Your own reading and practice are saved here.')}</p>
          <ProductAction variant="quiet" className="progress-classes" to="/dashboard/insights">
            <ChartNoAxesCombined size={18} aria-hidden="true" />{classroom('View class progress')}<ChevronRight size={16} aria-hidden="true" />
          </ProductAction>
        </>}
      </div>
    </header>
    <ProgressStory locale={locale} reading={reading} practice={practice} />
    <ExploreChecksPanel locale={locale} limit={4} />
    <ConnectedLearningHistory accountId={accountId} embedded reading={reading} practice={practice} />
    <ConnectedPracticeTracks locale={locale} showEvidence emptyFallback="none" />
    <footer className="v-progress-sources">
      <ProductAction variant="quiet" to="/dashboard/learn/sources">{t('Learning library')}</ProductAction>
      <WorkspaceDetails className="v-evidence-source-notes" title={t('How to read your progress')}>
        <p className="v-muted">{t('Recent reading shows up to four places you opened in your curriculum. Opening a page doesn’t complete a lesson.')}</p>
        <p className="v-muted">{t('Lesson status comes from your saved sessions. Practice results show how many of your recent answers were correct.')}</p>
        <p className="v-muted">{t('Explore checks are self-checks saved on this device. They are not grades.')}</p>
        <p className="v-muted">{t('Only assessed checks count toward a familiarity estimate. Saved drafts and self-checks stay separate. An estimate is not a grade.')}</p>
      </WorkspaceDetails>
    </footer>
  </div>;
}

export default function WorkspaceServiceRoom({ area }) {
  const { ctx: { role, locale }, active } = useWorkspace();
  const { account } = useAuth();
  if (area === 'library' && role === 'teacher') return <ClassroomCurriculumLibrary />;
  if (area === 'library' && role === 'organization') return <OrganizationRooms area="library" />;
  if (area === 'growth' && (role === 'professional' || role === 'teacher')) return <AccountCareer growth />;
  if (area === 'library' || area === 'growth') return <TeachingRooms key={area} area={area} />;
  if (area !== 'progress') return <UnavailableRecord area={area} />;
  const t = key => learningProgressText(locale, key);
  const copy = connectedSurfaceCopy(locale);
  if (role === 'parent') return <div className="v-page" lang={locale}>
    <h1 className="v-title">{t('title')}</h1>
    <ProductPanel aria-labelledby="parent-evidence-title">
      <ProductState icon={History} title={copy('Learning evidence belongs to a learning workspace')} titleId="parent-evidence-title"
        actions={<ProductAction variant="primary" to="/dashboard/reports">{copy('Open child reports')}</ProductAction>} />
    </ProductPanel>
  </div>;
  const sources = { en: 'Evidence sources and limits', hi: 'प्रमाण के स्रोत और सीमाएँ', bn: 'প্রমাণের উৎস ও সীমাবদ্ধতা' };
  const personal = active?.isPersonal && active.role === 'OWNER';
  if ((role === 'student' || role === 'teacher') && personal) return <LearningEvidence key={account.id + ':' + active.id}
    accountId={account.id} workspaceId={active.id} locale={locale} teacher={role === 'teacher'} />;
  return <div className="v-page v-progress-page" lang={locale}>
    <WorkspaceIntro title={t('title')} description={t('intro')} icon={History} />
    {personal ? <>
      <ConnectedPracticeTracks locale={locale} showEvidence />
      <ConnectedLearningHistory accountId={account.id} embedded />
      <WorkspaceDetails className="v-evidence-source-notes" title={sources[locale] || sources.en}>
        <p className="v-muted">{t('sources')}</p>
        <p className="v-muted">{t('accuracy')}</p>
      </WorkspaceDetails>
    </> : <ProductPanel aria-labelledby="evidence-workspace-title">
      <ProductState
        icon={History}
        title={copy('Learning evidence stays in the workspace where you learned. Open your personal workspace to review it.')}
        titleId="evidence-workspace-title"
        actions={<ProductAction variant="primary" to="/dashboard/workspaces">{copy('Open your personal workspace')}</ProductAction>}
      />
    </ProductPanel>}
  </div>;
}
