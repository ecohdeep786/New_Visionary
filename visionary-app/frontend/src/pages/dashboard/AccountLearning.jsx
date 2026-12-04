import JourneyCatalogue from '@/components/dashboard/JourneyCatalogue';
import { useEffect, useRef, useState } from 'react';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import AuthoredOutline, { StudentExampleLesson } from '@/components/dashboard/AuthoredOutline';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, Target } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { learningCopy } from '@/lib/learningCopy';
import { learningCatalogueCopy } from '@/lib/learningCatalogueCopy';
import { onboardingLearningContext } from '@/lib/onboardingLearningContext';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import ConnectedLearningHistory from '@/components/dashboard/ConnectedLearningHistory';
import ConnectedLessonResume from '@/components/dashboard/ConnectedLessonResume';
import ConnectedPracticeQueue from '@/components/dashboard/ConnectedPracticeQueue';
import PersonalCurriculum from '@/components/dashboard/PersonalCurriculum';
import { roomCopy } from '@/lib/roomCopy';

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
  // A saved lesson reopened from Home, Practice or Ask keeps its own view.
  const resumeSession = params.get('session');
  return <div className="v-page v-learn-page" lang={locale}>
    <WorkspaceIntro eyebrow={copy(practice ? 'Review and strengthen' : 'Explore and understand')}
      title={practice ? copy('Your next practice') : studentLearn ? copy('Learn') : foundational ? catalogue('Let’s learn') : copy('Your learning outline')}
      description={practice ? undefined : studentLearn ? copy('Your curriculum, subject by subject.') : professional ? copy('Connect a skill goal to concepts, practice and portfolio work.') : t.outline}
      icon={practice ? Target : BookOpen} />
    {practice ? <ConnectedPracticeQueue locale={locale} /> : studentLearn ? (
      resumeSession ? <ConnectedLessonResume locale={locale} sessionId={resumeSession} />
      : example === 'library' ? <>
        <AuthoredOutline locale={locale} library focusTarget={focusTarget} />
        <button type="button" className="v-button" onClick={() => showExample(false)}>{catalogue('Back to Learn')}</button>
      </> : example ? <StudentExampleLesson locale={locale} open={example} focusTarget={focusTarget}
        onOpen={() => showExample(true)} onClose={() => showExample(false)} />
        : <PersonalCurriculum accountId={account.id} workspaceId={ctx.workspaceId} locale={locale} />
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
      <div className="flex flex-wrap gap-3">{studentLearn && !example && <button type="button" className="v-button" onClick={() => showExample(true)}>{copy('Try an example lesson')}</button>}{!practice && !professional && <button type="button" className="v-button" onClick={() => showExample('library')}>{catalogue('Try examples from more books')}</button>}</div>
      <ConnectedLearningHistory accountId={account.id} embedded />
    </WorkspaceDetails>
  </div>;
}
