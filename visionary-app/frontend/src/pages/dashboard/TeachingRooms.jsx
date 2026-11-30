import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useWorkspace } from '@/hooks/useWorkspace';
import { teacherCopy } from '@/lib/teacherCopy';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { roomCopy } from '@/lib/roomCopy';
import { listJourneys } from '@/services/journeys';
import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import JourneyPreview from '@/components/dashboard/JourneyPreview';

export default function TeachingRooms({ area }) {
  const { ctx: { locale, role } } = useWorkspace();
  const copy = teacherCopy(locale);
  const t = primaryWorkspaceCopy(locale);
  const message = roomCopy(locale).unavailable;
  const [selected, setSelected] = useState(null);
  const tools = {
    prepare: ['Prepare a lesson', 'Start with an objective. Shape the explanation, then review it before sharing.', 'New lesson', 'Your next lesson starts here'],
    growth: ['Teacher Growth', 'Your own learning, separate from class administration.', 'Add growth goal', 'What would you like to develop?'],
    library: ['Your library', 'Keep reviewed lessons and resources together.', 'New resource', 'Build your resource library'],
  };
  const tool = tools[area];
  if (tool) return <div className="v-page v-workspace-tools" lang={locale}>
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="v-title">{copy(tool[0])}</h1>
      <p className="v-muted mt-2">{copy(tool[1])}</p></div>
      <button type="button" disabled className="v-button primary" aria-describedby="lesson-status">{copy(tool[2])}</button></header>
    {area === 'prepare' && <section className="v-card"><h2 className="text-lg font-medium">{copy('Organization preparation inbox')}</h2><p className="v-muted mt-2">{message}</p></section>}
    {area !== 'library' && <section><h2 className="text-lg font-medium">{copy('Start from a curated journey')}</h2>
      <div className="guide-example-grid">{listJourneys(locale).map(journey => <button type="button" className="guide-example-card" key={journey.id} aria-expanded={selected?.id === journey.id}
        onClick={() => setSelected(selected?.id === journey.id ? null : journey)}>
        <span className={'guide-example-visual guide-example-' + journey.id}><JourneyPreview journeyId={journey.id} /></span>
        <span className="guide-example-copy"><span className="guide-example-title">{journey.title}</span></span>
      </button>)}</div>{selected && <div className="v-card" role="status"><p>{selected.objective}</p><p className="v-muted mt-2">{selected.explanation}</p></div>}
    </section>}
    <input className="v-field" disabled placeholder={copy('Search saved items')} aria-label={copy('Search saved items')} />
    <section className="v-card"><WorkspaceEmptyState illustration={area === 'growth' ? 'growth' : 'document'} title={copy(tool[3])} description={<span id="lesson-status">{message}</span>} /></section>
  </div>;
  if (area === 'learners') return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t('Learners')}</h1><p className="v-muted mt-2">{t('Classwork evidence you can act on. Personal conversations and independent learning are not included.')}</p></header>
    <label className="text-sm">{t('Find a learner')}<input className="v-field mt-2" disabled /></label>
    <section className="v-card"><WorkspaceEmptyState illustration="handshake" title={t('Your class connections start here')} description={message}>
      <Link className="v-button" to="/dashboard/classes">{t('Open classes')}</Link></WorkspaceEmptyState></section>
  </div>;
  const teaching = role === 'teacher';
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t('Your classes')}</h1>
      {teaching && <p className="v-muted mt-2">{t('Create a class, add students, and start teaching')}</p>}</header>
    <section className="v-card"><WorkspaceEmptyState illustration="document" title={t(teaching ? 'Create your first class' : 'Join a class')} description={message}>
      <button type="button" disabled className="v-button primary">{t(teaching ? 'Create class' : 'Join a class')}</button>
    </WorkspaceEmptyState></section>
    {teaching && <WorkspaceDetails title={t('Grow as a teacher')}><Link className="v-button" to="/dashboard/growth">{copy('Teacher Growth')}</Link></WorkspaceDetails>}
  </div>;
}
