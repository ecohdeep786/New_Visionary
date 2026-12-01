import JourneyCatalogue from '@/components/dashboard/JourneyCatalogue';
import { useEffect, useRef, useState } from 'react';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import AuthoredOutline, { StudentExampleLesson } from '@/components/dashboard/AuthoredOutline';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Target } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { learningCopy } from '@/lib/learningCopy';
import { learningCatalogueCopy } from '@/lib/learningCatalogueCopy';
import { onboardingLearningContext } from '@/lib/onboardingLearningContext';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import ConnectedLearningHistory from '@/components/dashboard/ConnectedLearningHistory';
import { roomCopy } from '@/lib/roomCopy';

import { useLearningLibrary } from '@/hooks/useLearningLibrary';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';

function StudentLibraryStatus({ accountId, workspaceId, locale }) {
  const query = useLearningLibrary({accountId, workspaceId, locale});
  const t = connectedSurfaceCopy(locale);
  const denied = [401,403,409].includes(query.error?.status);
  let message;
  if (query.isPaused) message = t('Reconnect to check the library.');
  else if (query.isPending || query.isFetching) message = t('Checking available sources…');
  else if (query.error?.code === 'library_unavailable') message = t('Published sources are not available here yet.');
  else if (denied) message = t('This account cannot open this selection.');
  else if (query.isError) message = <>{t('The source catalogue is unavailable.')} <button type="button" className="underline" onClick={() => query.refetch()}>{t('Try again')}</button></>;
  else if (query.data?.checking) message = <Link className="underline" to={'/dashboard/learn/sources?after='+encodeURIComponent(query.data.next)}>{t('Continue checking sources')}</Link>;
  else if (query.data?.items.length) message = <Link className="underline" to="/dashboard/learn/sources">{t('Browse library')}</Link>;
  else message = roomCopy(locale).curriculum;
  return <span id="outline-status" role="status">{message}</span>;
}

export default function AccountLearning({ practice = false }) {
  const { account } = useAuth();
  const { ctx, presentation } = useWorkspace();
  const { locale, role } = ctx;
  const copy = learningCopy(locale);
  const catalogue = learningCatalogueCopy(locale);
  const t = roomCopy(locale);
  const context = onboardingLearningContext(account);
  const professional = role === 'professional';
  const studentLearn = role === 'student' && !practice;
  const subject = context?.subjects[0] || '';
  const [example, setExample] = useState(false);
  const focusTarget = useRef(null);
  const focusRequested = useRef(false);
  function showExample(next) {
    if (studentLearn) {
      if (next === example) {
        focusTarget.current?.focus();
        return;
      }
      focusRequested.current = true;
    }
    setExample(next);
  }
  useEffect(() => {
    if (focusRequested.current) {
      focusRequested.current = false;
      focusTarget.current?.focus();
    }
  }, [example]);
  const [params] = useSearchParams();
  if (['assignment', 'unit', 'chapter', 'book', 'bridgeTransition', 'fromClass'].some(key => params.has(key))) return <UnavailableRecord area="learn" />;
  if (params.get('legacy') === '1' || params.has('subject') && !practice) return <div className="v-page" lang={locale}>
    <WorkspaceIntro title={copy(practice ? 'Your next practice' : 'Your learning outline')} icon={practice ? Target : BookOpen} />
    <JourneyCatalogue practice={practice} />
  </div>;
  const foundational = presentation.tier === 'foundational';
  return <div className="v-page v-learn-page" lang={locale}>
    <WorkspaceIntro eyebrow={copy(practice ? 'Review and strengthen' : 'Explore and understand')}
      title={practice ? copy('Your next practice') : studentLearn ? copy('Learn') : foundational ? catalogue('Let’s learn') : copy('Your learning outline')}
      description={practice ? undefined : studentLearn ? <StudentLibraryStatus accountId={account.id} workspaceId={ctx.workspaceId} locale={locale} /> : professional ? copy('Connect a skill goal to concepts, practice and portfolio work.') : t.outline}
      icon={practice ? Target : BookOpen} />
    {practice ? <section className="v-card"><h2 className="text-lg font-medium">{copy('Ready to revisit')}</h2>
      <WorkspaceEmptyState illustration="practice" heading="h3" title={copy('Start in Learn')} description={t.practice}>
        <Link className="v-button primary" to="/dashboard/learn">{copy('Start in Learn')}<ArrowRight size={16} /></Link>
      </WorkspaceEmptyState>
    </section> : studentLearn ? (
      example === 'library' ? <>
        <AuthoredOutline locale={locale} library focusTarget={focusTarget} />
        <button type="button" className="v-button" onClick={() => showExample(false)}>{catalogue('Back to Learn')}</button>
      </> : <StudentExampleLesson locale={locale} open={example} focusTarget={focusTarget}
        onOpen={() => showExample(true)} onClose={() => showExample(false)} />
    ) : <>
      {example && <AuthoredOutline key={String(example)} locale={locale} professional={professional} library={example === 'library'} />}
      <div className="v-catalogue-controls"><details className="v-outline-selector" open={!example}>
        <summary className="cursor-pointer font-medium">{copy(professional ? 'Choose a capability' : 'Choose a subject')}</summary>
        <div className="mt-5 grid gap-4"><p id="outline-status" className="v-muted">{t.curriculum}</p>
          <label className="max-w-xl text-sm">{copy(professional ? 'Skill or capability (optional)' : 'Subject (optional)')}
            <input className="v-field mt-2" maxLength={100} disabled defaultValue={subject} placeholder={copy(professional ? 'For example, data interpretation' : 'For example, mathematics')} /></label>
          <details className="max-w-xl"><summary className="cursor-pointer text-sm text-[#0071e3]">{copy(professional ? 'Add goal and level' : 'Add board and class')}</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">{(professional ? ['Goal or industry (optional)', 'Level (optional)'] : ['Board (optional)', 'Class / level (optional)']).map((field, i) =>
              <label className="text-sm" key={field}>{copy(field)}<input className="v-field mt-2" disabled maxLength={100} defaultValue={i === 0 ? context?.board : context?.classLevel} /></label>)}</div>
          </details>
          <div className="flex flex-wrap gap-3"><button type="button" disabled aria-describedby="outline-status" className="v-button primary">{copy('Open my outline')}<ArrowRight size={16} /></button>
            <button type="button" className="v-button" onClick={() => { setExample(true); }}>{copy(professional ? 'Try a workplace example lesson' : 'Try an example lesson')}</button></div>
        </div>
      </details></div>
    </>}
    <WorkspaceDetails title={workspacePresentationCopy(locale)('learn')} className="v-learning-options">
      <div className="flex flex-wrap gap-3">{!practice && !professional && <button type="button" className="v-button" onClick={() => showExample('library')}>{catalogue('Try examples from more books')}</button>}</div>
      <ConnectedLearningHistory accountId={account.id} embedded />
    </WorkspaceDetails>
  </div>;
}
