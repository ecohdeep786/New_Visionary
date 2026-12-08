import { Link } from 'react-router-dom';
import { ArrowRight, History } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { learningProgressText } from '@/lib/learningProgressCopy';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import ConnectedLearningHistory from '@/components/dashboard/ConnectedLearningHistory';
import PersonalLearningWorkspace from '@/components/dashboard/PersonalLearningWorkspace';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import TeachingRooms from './TeachingRooms';
import OrganizationRooms from './OrganizationRooms';

function CurriculumPlace({ accountId, workspaceId, locale }) {
  const place = useCurriculumProgress(accountId, workspaceId);
  const t = personalCurriculumCopy(locale);
  const common = connectedSurfaceCopy(locale);
  const title = t('Continue where you left off');
  const titleId = 'progress-curriculum-place';
  const saved = place.data?.progress;

  let content;
  if (place.isPaused || place.isError) {
    const status = place.error?.status;
    const description = place.isPaused
      ? t('Reconnect to check your saved place.')
      : status === 401 ? common('Your session has ended. Sign in and try again.')
        : status === 403 ? common('This learning history is not available in the current workspace.')
          : t('Your saved place could not be checked. The curriculum is still available. Try again without losing any saved work.');
    const action = !place.isPaused && status === 401 ? <ProductAction to="/login">{common('Sign in')}</ProductAction>
      : !place.isPaused && status === 403 ? <ProductAction to="/dashboard/workspaces">{common('Workspaces')}</ProductAction>
        : <ProductAction busy={place.isFetching && !place.isPaused} onClick={() => place.refetch()}>{common('Try again')}</ProductAction>;
    content = <ProductState title={title} titleId={titleId} description={description}
      live={place.isPaused ? 'status' : 'alert'} actions={action} />;
  } else if (place.isPending || (!saved && place.isFetching)) {
    content = <ProductState title={title} titleId={titleId} description={t('Checking where you left off…')} live="status" />;
  } else if (!saved) {
    content = <ProductState title={title} titleId={titleId} description={t('Open the official source for a chapter or topic to save your place here.')}
      actions={<ProductAction to="/dashboard/learn">{common('Browse curriculum')}</ProductAction>} />;
  } else {
    const trail = saved.trail.slice(0, -1).map(item => item.title).join(' › ');
    const opened = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(new Date(saved.updatedAt));
    content = <ProductState title={title} titleId={titleId}
      actions={<ProductAction variant="primary" busy={place.isFetching} to={`/dashboard/learn?node=${encodeURIComponent(saved.nodeId)}`}>
        {t('Continue')}<ArrowRight size={16} aria-hidden="true" />
      </ProductAction>}>
      <p className="mt-3 text-lg font-semibold break-words">{saved.title}</p>
      {trail && <p className="v-muted mt-1 text-sm break-words">{trail}</p>}
      <time className="v-muted mt-1 block text-sm" dateTime={saved.updatedAt}>{t('Opened on {date}', { date: opened })}</time>
    </ProductState>;
  }

  return <ProductPanel variant="soft" aria-labelledby={titleId} aria-busy={place.isFetching}>{content}</ProductPanel>;
}

export default function WorkspaceServiceRoom({ area }) {
  const { ctx: { role, locale, workspaceId }, active } = useWorkspace();
  const { account } = useAuth();
  if (area === 'library' && role === 'organization') return <OrganizationRooms area="library" />;
  if (area === 'library' || area === 'growth') return <TeachingRooms key={area} area={area} />;
  if (area !== 'progress') return <UnavailableRecord area={area} />;
  const t = key => learningProgressText(locale, key);
  if (role === 'parent') return <div className="v-page" lang="en"><h1 className="v-title">Learning evidence belongs to a learning workspace</h1>
    <Link className="v-button" to="/dashboard/reports">Open child reports</Link></div>;
  const ownsPersonalWorkspace = active?.isPersonal && active.role === 'OWNER';
  return <div className="v-page v-progress-page" lang={locale}>
    <WorkspaceIntro title={t('title')} icon={History} />
    {ownsPersonalWorkspace ? <>
      {role === 'student' && <CurriculumPlace accountId={account.id} workspaceId={workspaceId} locale={locale} />}
      <ConnectedLearningHistory accountId={account.id} embedded />
    </> : <PersonalLearningWorkspace locale={locale} />}
  </div>;
}
