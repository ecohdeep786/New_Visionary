import { Link } from 'react-router-dom';
import { ArrowRight, BriefcaseBusiness, Layers, Target } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { professionalCopy } from '@/lib/professionalCopy';
import { roomCopy } from '@/lib/roomCopy';
import SpotIllustration from '@/components/landing/SpotIllustration';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';

const steps = [['career-direction', '1. Set your direction', Target], ['career-evidence', '2. Build skill evidence', Layers], ['career-work', '3. Show your work', BriefcaseBusiness]];
export default function AccountCareer() {
  const { ctx: { locale }, active } = useWorkspace();
  const t = professionalCopy(locale);
  const unavailable = roomCopy(locale).unavailable;
  return <div className="v-page v-career-page" lang={locale}>
    <header className="v-career-heading"><div><p className="v-home-eyebrow">{active.isPersonal ? t('Personal professional workspace') : active.name}</p>
      <h1 className="v-title mt-2">{t('Your next capability')}</h1><p className="v-muted mt-2">{t('Set a purpose, practise one skill, then keep work you can explain. Saved work stays in this workspace until you explicitly share an artifact.')}</p>
    </div><SpotIllustration subject="briefcase" className="v-career-illustration" /></header>
    <nav className="v-capability-route" aria-label={t('Your next capability')}>{steps.map(([id, label, Icon]) =>
      <a className="v-capability-route-step" key={id} href={'#' + id}><Icon size={20} aria-hidden="true" /><span>{t(label)}</span><ArrowRight size={16} aria-hidden="true" /></a>)}</nav>
    <WorkspaceDetails title={t(active.isPersonal ? 'Your personal professional space' : 'Company learning space')}><p>{active.name}</p></WorkspaceDetails>
    <section id="career-direction" className="v-card v-career-step"><h2 className="text-lg font-medium">{t(steps[0][1])}</h2>
      <p className="v-muted mt-2">{t('A target is your choice, not a prediction about your career.')}</p>
      <p id="career-status" className="v-notice mt-4">{unavailable}</p>
      <fieldset disabled aria-describedby="career-status" className="mt-4 grid gap-4"><label className="text-sm">{t('Career or skill goal')}<input className="v-field mt-2" placeholder={t('For example, make evidence-based decisions')} /></label>
        <label className="text-sm">{t('What would useful progress look like?')}<textarea className="v-field mt-2" rows={3} placeholder={t('Describe a work problem or outcome without confidential details.')} /></label>
        <label className="text-sm">{t('Connect to a capability you started')}<select className="v-field mt-2"><option>{t('Not linked yet')}</option></select></label>
        <button className="v-button primary justify-self-start" type="button">{t('Save direction')}</button></fieldset>
      <WorkspaceDetails title={t('Latest saved direction')}><p className="v-muted">{unavailable}</p></WorkspaceDetails>
    </section>
    <section id="career-evidence" className="v-card v-career-step"><h2 className="text-lg font-medium">{t(steps[1][1])}</h2>
      <Link className="v-button mt-4" to="/dashboard/learn">{t('Explore capabilities')}</Link></section>
    <section id="career-work" className="v-card v-career-step"><div className="flex flex-wrap items-center justify-between gap-3"><div>
      <h2 className="text-lg font-medium">{t(steps[2][1])}</h2><p className="v-muted mt-2">{t('Completed work is application evidence, not automatic mastery or a credential.')}</p></div>
      <Link className="v-button" to="/dashboard/build">{t('Open Build')}</Link></div></section>
  </div>;
}
