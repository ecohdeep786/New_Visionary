import { useState } from 'react';
import UnavailableRecord from '@/components/dashboard/UnavailableRecord';
import ProjectCriteria from '@/components/dashboard/ProjectCriteria';
import { Link, useSearchParams } from 'react-router-dom';
import { Shapes, Plus } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { projectCopy } from '@/lib/projectCopy';
import { roomCopy } from '@/lib/roomCopy';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import SpotIllustration from '@/components/landing/SpotIllustration';

export default function AccountProjects() {
  const { ctx: { locale } } = useWorkspace();
  const t = projectCopy(locale);
  const messages = roomCopy(locale);
  const [params] = useSearchParams();
  const [editor, setEditor] = useState(false);
  if (params.has('artifact')) return <UnavailableRecord area="project" />;
  if (editor) return <div className="v-page" lang={locale}>
    <h1 className="v-title">{t('Your project')}</h1>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <button className="v-button" onClick={() => setEditor(false)}>{t('Back to projects')}</button>
      <button className="v-button primary" disabled>{t('Save')}</button></header>
    <p className="v-notice">{messages.projects}</p>
    <label className="text-sm">{t('Project title')}<input disabled className="v-field mt-2" /></label>
    <div className="v-project-workbench grid gap-6 xl:grid-cols-[1.2fr_1fr]">
      <section className="v-project-document-editor"><label className="text-sm">{t('Your working document')}<textarea disabled className="v-field mt-2 min-h-[360px] leading-7" /></label></section>
      <section className="v-card v-project-preview"><h2 className="mb-5 text-lg font-medium">{t('Artifact preview')}</h2><p className="v-muted">{t('Untitled project')}</p></section>
    </div>
    <ProjectCriteria locale={locale} />
    <section className="v-card"><h2 className="mb-4 text-lg font-medium">{t('Milestones')}</h2>
      {['Define the idea and success criteria', 'Create and check your artifact', 'Reflect on evidence and limitations'].map(label =>
        <label className="my-4 flex items-center gap-3 text-sm" key={label}><input type="checkbox" disabled />{t(label)}</label>)}
      <label className="mt-5 block max-w-sm text-sm">{t('Project status')}<select className="v-field mt-2" disabled><option>{t('Draft')}</option></select></label></section>
  </div>;
  return <div className="v-page v-build-page" lang={locale}>
    <WorkspaceIntro eyebrow={t('Create and reflect')} title={t('Build something of your own')}
      description={t('Bring your ideas, evidence, and experiments together.')} icon={Shapes}>
      <button type="button" className="v-button primary" disabled aria-describedby="project-availability"><Plus size={16} />{t('New project')}</button>
    </WorkspaceIntro>
    <WorkspaceDetails title={workspacePresentationCopy(locale)('projects')}>
      <Link className="v-action-link" to="/dashboard/learn">{messages.learning}</Link>
    </WorkspaceDetails>
    <div className="v-filter-bar">
      <label className="min-w-0 flex-1"><span className="sr-only">{t('Search projects')}</span><input className="v-field" placeholder={t('Search projects')} disabled /></label>
      <select aria-label={t('Project status')} className="v-field !w-auto" disabled>{['all', 'draft', 'in-progress', 'completed'].map(value => <option key={value}>{t(value)}</option>)}</select>
    </div>
    <section className="v-card"><h2 className="mb-3 text-lg font-medium">{t('My projects')}</h2>
      <div className="v-workspace-empty"><SpotIllustration subject="build" className="v-empty-illustration v-empty-illustration-square" />
        <p id="project-availability" className="v-muted mt-2">{messages.projects}</p>
        <button type="button" className="v-button" onClick={() => setEditor(true)}>{messages.viewEditor}</button>
        <Link className="v-action-link" to="/dashboard/learn">{messages.learning}</Link>
      </div>
    </section>
  </div>;
}
