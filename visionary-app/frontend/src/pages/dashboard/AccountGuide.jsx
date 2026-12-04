import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, History, Plus, VolumeX } from 'lucide-react';
import GuideMark from '@/components/dashboard/GuideMark';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import { useWorkspace } from '@/hooks/useWorkspace';
import { guideCopy } from '@/lib/guideCopy';
import { roomCopy } from '@/lib/roomCopy';
import { eligibleJourneys } from '@/services/journeyEligibility';
import { useAuth } from '@/lib/AuthContext';
import JourneyPreview from '@/components/dashboard/JourneyPreview';
import { useConnectedLearningOverview } from '@/hooks/useConnectedLearningOverview';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { conceptLabel, phaseKey } from '@/lib/learningSessionPresentation';

export default function AccountGuide() {
  const { ctx: { role, locale } } = useWorkspace();
  const copy = guideCopy(locale);
  const messages = roomCopy(locale);
  const [params] = useSearchParams();
  const [opened, setOpened] = useState(() => params.get('journey'));
  const { account } = useAuth();
  const t = connectedSurfaceCopy(locale);
  const overview = useConnectedLearningOverview();
  const latest = overview.latest;
  const examples = eligibleJourneys(role, account.age_band, locale);
  return <div lang={locale} className="guide-shell guide-premium guide-fresh"><section className="guide-conversation" aria-label={copy('Guide conversation')}>
    <header className="flex flex-wrap items-start justify-between gap-4"><h1 className="flex items-center gap-2 text-lg font-medium"><GuideMark size={26} />Visionary Guide</h1>
      <div className="flex gap-2">{[[History, 'Conversation history'], [Plus, 'New conversation'], [VolumeX, 'Audio off for this session']].map(([Icon, label]) =>
        <button className="v-button !px-3" key={label} aria-label={copy(label)} disabled aria-describedby="guide-availability"><Icon size={18} /></button>)}</div>
    </header>
    <div className="guide-welcome-mark"><GuideMark size={68} /></div><h2 className="guide-entry-title">{copy('What would you like help with?')}</h2>
    <div className="guide-composer"><textarea disabled aria-label={copy('Message Visionary Guide')} placeholder={copy('Message Visionary Guide')} aria-describedby="guide-availability" /></div>
    <p id="guide-availability" className="v-muted">{messages.guide}</p>
    <div className="guide-messages"><div className="guide-entry-content">
      <section className="v-card" aria-labelledby="guide-context-title">
        <p className="v-section-label">{t('Lesson context')}</p>
        <h2 id="guide-context-title" className="mt-2 text-xl font-medium">{latest ? conceptLabel(latest.concept) : t('Ask a subject question in your own words.')}</h2>
        <p className="v-muted mt-2">{latest ? `${t(phaseKey(latest.phase, latest.status))} · ${t('Ask about this lesson')}` : t('Your lesson context appears here after you start learning.')}</p>
        {latest && <div className="mt-4 flex flex-wrap gap-3"><Link className="v-button" to={`/dashboard/learn?session=${encodeURIComponent(latest.id)}`}>{t('Open lesson')}</Link><span className="v-muted self-center text-sm">{t('Asking here keeps the same lesson context.')}</span></div>}
      </section>
      <section className="v-card" aria-labelledby="guide-how-title">
        <h2 id="guide-how-title" className="text-xl font-medium">{t('How Guide helps')}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[['Ask in your words', 'Type a doubt, or use voice when the voice service is connected. If it is not, the text composer stays available and its state is shown above.'],
            ['See each step', 'A useful answer explains one step at a time and checks the idea with you instead of only giving the final answer.'],
            ['Keep your place', 'A doubt opened from a lesson keeps that lesson context, so you can return to the same point.']].map(([title, body]) => <div className="v-student-action" key={title}><strong>{t(title)}</strong><span>{t(body)}</span></div>)}
        </div>
      </section>
      {examples.length > 0 && <section className="guide-example-section"><h3 className="guide-example-heading">{copy('Or try an authored example')}</h3>
        <div className="guide-example-grid">{examples.map(journey => <button key={journey.id} type="button" className="guide-example-card" aria-expanded={opened === journey.id} onClick={() => setOpened(opened === journey.id ? null : journey.id)}><span className={'guide-example-visual guide-example-' + journey.id}><JourneyPreview journeyId={journey.id} /></span>
            <span className="guide-example-copy"><span className="guide-example-title">{journey.title}</span><span className="guide-example-action">{copy('Start exploring')}<ArrowUpRight size={16} aria-hidden="true" /></span></span></button>)}</div>
        {opened && <p className="v-card">{examples.find(journey => journey.id === opened)?.explanation}</p>}
      </section>}
      <WorkspaceDetails title={copy('From your saved records')}><Link className="v-button" to="/dashboard/learn">{messages.learning}</Link></WorkspaceDetails>
    </div></div>
  </section></div>;
}
