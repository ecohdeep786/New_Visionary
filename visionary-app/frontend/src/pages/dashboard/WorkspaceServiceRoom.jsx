import { Link } from 'react-router-dom';
import { History } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { learningProgressText } from '@/lib/learningProgressCopy';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import { roomCopy } from '@/lib/roomCopy';
import ConnectedLearningHistory from '@/components/dashboard/ConnectedLearningHistory';
import ConnectedPracticeTracks from '@/components/dashboard/ConnectedPracticeTracks';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import ClassroomCurriculumLibrary from '@/components/dashboard/ClassroomCurriculumLibrary';
import TeachingRooms from './TeachingRooms';
import OrganizationRooms from './OrganizationRooms';
import AccountCareer from './AccountCareer';

export default function WorkspaceServiceRoom({ area }) {
  const { ctx: { role, locale }, active } = useWorkspace();
  const { account } = useAuth();
  if (area === 'library' && role === 'teacher') return <ClassroomCurriculumLibrary />;
  if (area === 'library' && role === 'organization') return <OrganizationRooms area="library" />;
  if (area === 'growth' && (role === 'professional' || role === 'teacher')) return <AccountCareer growth />;
  if (area === 'library' || area === 'growth') return <TeachingRooms key={area} area={area} />;
  if (area !== 'progress') return <UnavailableRecord area={area} />;
  const t = key => learningProgressText(locale, key);
  if (role === 'parent') return <div className="v-page" lang="en"><h1 className="v-title">Learning evidence belongs to a learning workspace</h1>
    <Link className="v-button" to="/dashboard/reports">Open child reports</Link></div>;
  const sources = { en: 'Evidence sources and limits', hi: 'प्रमाण के स्रोत और सीमाएँ', bn: 'প্রমাণের উৎস ও সীমাবদ্ধতা' };
  const personal = active?.isPersonal && active.role === 'OWNER';
  return <div className="v-page v-progress-page" lang={locale}>
    <WorkspaceIntro title={t('title')} description={t('intro')} icon={History} />
    {personal ? <ConnectedPracticeTracks locale={locale} showEvidence /> : <section className="v-card v-progress-controls"><h2 className="text-lg font-medium">{t('overTime')}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm">{t('period')}<select disabled className="v-field mt-2">{['seven','thirty','all'].map(period => <option key={period}>{t(period)}</option>)}</select></label>
        <label className="text-sm">{t('find')}<input disabled className="v-field mt-2" /></label></div>
      <p className="v-muted mt-3">{roomCopy(locale).unavailable}</p>
      <details className="v-evidence-source-notes"><summary>{sources[locale] || sources.en}</summary><p className="v-muted mt-3">{t('accuracy')}</p></details>
    </section>}
    {personal && <ConnectedLearningHistory accountId={account.id} embedded />}
  </div>;
}
