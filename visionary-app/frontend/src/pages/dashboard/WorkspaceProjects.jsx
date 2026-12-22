import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2, Circle, ExternalLink, FolderKanban, Link as LinkIcon, List, Map as MapIcon, Plus, Trash2, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  CommentsPanel, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, useNativeItem, VersionHistoryPanel, formatWhen,
} from '@/components/dashboard/WorkspaceAppsShared';
import { PROJECT_HEALTH, latestProjectHealth, localDateKey, milestoneTiming, projectProgress, sortedProjectUpdates, sortedRoadmapMilestones } from '@/lib/projectFormat';
import '@/styles/workspace-apps.css';

const ARTIFACT_ROUTES = { file: '/dashboard/files', document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas' };
const HEALTH_LABEL = { 'on-track': 'On track', 'at-risk': 'At risk', 'off-track': 'Off track' };
const TIMING_LABEL = { done: 'Done', overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', none: 'No due date' };
function blankProject(name) { return { title: name, summary: '', status: 'active', milestones: [], links: [], artifacts: [], updates: [], notes: '' }; }
function learningProject(name) {
  return { ...blankProject(name), summary: 'Plan, build and review a project grounded in what I am learning.', milestones: [
    { id: crypto.randomUUID(), title: 'Choose a question and gather sources', due: '', done: false },
    { id: crypto.randomUUID(), title: 'Create the first artifact', due: '', done: false },
    { id: crypto.randomUUID(), title: 'Review feedback and submit a revision', due: '', done: false },
  ] };
}

export default function WorkspaceProjects() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <NativeAppLibrary app="projects" title={t('Projects')} Icon={FolderKanban} t={t} client={client} queryRoot={queryRoot} locale={locale}
    description={t('Plan milestones, attach artifacts and keep project work together.')}
    templates={[{ id: 'learning', label: t('Learning project'), description: t('Question, first artifact, review and revision'), content: learningProject }]} />;
  return <ProjectEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

function ProjectEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const navigate = useNavigate(); const [, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const [content, setContent] = useState(null); const contentRef = useRef(null); const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved'); const [message, setMessage] = useState('');
  const [panel, setPanel] = useState(null); const [shareOpen, setShareOpen] = useState(false); const [pickerOpen, setPickerOpen] = useState(false);
  const [milestoneTitle, setMilestoneTitle] = useState(''); const [milestoneDue, setMilestoneDue] = useState('');
  const [linkLabel, setLinkLabel] = useState(''); const [linkUrl, setLinkUrl] = useState('');
  const [updateText, setUpdateText] = useState(''); const [updateHealth, setUpdateHealth] = useState('on-track'); const [milestoneView, setMilestoneView] = useState('list');
  const loaded = useRef(false); const saving = useRef(false);
  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true; const next = { ...blankProject(query.data.item.name), ...query.data.content };
    contentRef.current = next; setContent(next); revisionRef.current = query.data.revision; setLastSaved(JSON.stringify(next)); setSaveState('saved');
  }, [query.data]);
  async function saveNow(explicit = null) {
    const next = explicit || contentRef.current; if (!next || saving.current) return null;
    if (JSON.stringify(next) === lastSaved) return null;
    saving.current = true; setSaveState('saving');
    try { const result = await client.save(itemId, next, revisionRef.current); revisionRef.current = result.revision; setLastSaved(JSON.stringify(result.content)); setSaveState('saved'); queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result); return result; }
    catch (cause) { setSaveState('error'); setMessage(cause?.code === 'revision_conflict' ? t('This project changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.')); return null; }
    finally { saving.current = false; }
  }
  useEffect(() => {
    if (!loaded.current || !content) return undefined;
    if (JSON.stringify(content) === lastSaved) return undefined;
    setSaveState('saving'); const timer = setTimeout(() => { void saveNow(content); }, 850); return () => clearTimeout(timer);
  }, [content, lastSaved]);
  function update(patch) { const next = { ...contentRef.current, ...patch }; contentRef.current = next; setContent(next); if (JSON.stringify(next) !== lastSaved) setSaveState('saving'); }
  function addMilestone(event) { event.preventDefault(); if (!milestoneTitle.trim()) return; update({ milestones: [...(content.milestones || []), { id: crypto.randomUUID(), title: milestoneTitle.trim(), due: milestoneDue, done: false }] }); setMilestoneTitle(''); setMilestoneDue(''); }
  function toggleMilestone(id) { update({ milestones: content.milestones.map(row => row.id === id ? { ...row, done: !row.done } : row) }); }
  function addLink(event) {
    event.preventDefault(); if (!linkLabel.trim() || !/^(https?:|mailto:)/i.test(linkUrl.trim())) { setMessage(t('Enter a label and an http(s) link.')); return; }
    update({ links: [...(content.links || []), { id: crypto.randomUUID(), label: linkLabel.trim(), url: linkUrl.trim() }] }); setLinkLabel(''); setLinkUrl(''); setMessage('');
  }
  function addArtifact(item) {
    if ((content.artifacts || []).some(row => row.id === item.id)) return;
    update({ artifacts: [...(content.artifacts || []), { id: item.id, name: item.name, kind: item.kind, mimeType: item.mimeType || null }] });
  }
  function postUpdate(event) {
    event.preventDefault(); if (!updateText.trim()) return;
    const health = PROJECT_HEALTH.includes(updateHealth) ? updateHealth : 'on-track';
    update({ updates: [...(contentRef.current.updates || []), { id: crypto.randomUUID(), text: updateText.trim().slice(0, 2000), health, createdAt: new Date().toISOString() }] });
    setUpdateText('');
  }
  function removeUpdate(id) { update({ updates: (contentRef.current.updates || []).filter(row => row.id !== id) }); }
  function openArtifact(artifact) { const route = ARTIFACT_ROUTES[artifact.kind]; if (route) navigate(route + '?view=my&item=' + encodeURIComponent(artifact.id)); }
  async function restored(result) {
    loaded.current = false; const next = { ...blankProject(result.item.name), ...result.content }; contentRef.current = next; setContent(next);
    revisionRef.current = result.revision; setLastSaved(JSON.stringify(next)); setSaveState('saved'); setPanel(null); queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }
  if (query.isPending) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="status">{t('Loading…')}</div>;
  if (query.isError || !content) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert"><h1>{t('Project unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  const editable = query.data?.capabilities?.edit !== false;
  const progress = projectProgress(content.milestones);
  const updates = sortedProjectUpdates(content.updates);
  const health = latestProjectHealth(content.updates);
  const roadmap = sortedRoadmapMilestones(content.milestones);
  const todayKey = localDateKey();
  return <div className="v-page v-apps-page v-apps-editor-page v-projects-page" lang={locale}>
    <EditorHeader item={{ ...query.data.item, name: content.title || query.data.item.name }} t={t} onBack={() => { void saveNow(); setParams({}); }} onShare={() => setShareOpen(true)}
      onHistory={() => setPanel(panel === 'history' ? null : 'history')} onComments={() => setPanel(panel === 'comments' ? null : 'comments')} saveState={saveState}>
      <ProductAction variant="quiet" onClick={() => navigate('/dashboard/build')}><ExternalLink size={15} aria-hidden="true" />{t('Open Build studio')}</ProductAction>
    </EditorHeader>
    {message && <div className="apps-notice" role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className={`projects-layout ${panel ? 'has-panel' : ''}`}>
      <div className="projects-main">
        <section className="apps-card projects-header-card">
          <div className="projects-title-row">
            <div><label className="apps-field">{t('Project title')}<input className="projects-title-input" value={content.title || ''} disabled={!editable} maxLength={180} onChange={event => update({ title: event.target.value })} /></label>
              <label className="apps-field">{t('Summary')}<textarea className="v-field" rows={2} maxLength={2000} value={content.summary || ''} disabled={!editable} placeholder={t('What are you making or investigating?')} onChange={event => update({ summary: event.target.value })} /></label></div>
            <label className="apps-field projects-status">{t('Status')}<select className="v-field" value={content.status || 'active'} disabled={!editable} onChange={event => update({ status: event.target.value })}><option value="active">{t('Active')}</option><option value="paused">{t('Paused')}</option><option value="done">{t('Done')}</option></select></label>
          </div>
          <div className="projects-progress"><div role="progressbar" aria-label={t('Milestones complete')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}><span style={{ inlineSize: `${progress.percent}%` }} /></div><span>{t('{done} of {total} milestones complete', { done: progress.done, total: progress.total })}</span><span className="project-health-chip" data-health={health}>{t(HEALTH_LABEL[health])}</span></div>
        </section>
        <section className="apps-card projects-section projects-updates" aria-label={t('Project updates')}>
          <header className="projects-updates-head"><h2>{t('Project updates')}</h2><span className="project-health-chip" data-health={health}>{t(HEALTH_LABEL[health])}</span></header>
          {editable && <form className="project-update-form" onSubmit={postUpdate}>
            <label className="apps-field projects-update-health">{t('Health')}<select className="v-field" value={updateHealth} onChange={event => setUpdateHealth(event.target.value)}><option value="on-track">{t('On track')}</option><option value="at-risk">{t('At risk')}</option><option value="off-track">{t('Off track')}</option></select></label>
            <label className="apps-field projects-update-text">{t('Share an update')}<textarea className="v-field" rows={2} maxLength={2000} value={updateText} onChange={event => setUpdateText(event.target.value)} placeholder={t('What changed since the last update?')} /></label>
            <ProductAction variant="primary" type="submit" disabled={!updateText.trim()}><Plus size={15} aria-hidden="true" />{t('Post update')}</ProductAction>
          </form>}
          {updates.length === 0 ? <p className="apps-muted">{t('No updates yet. Post progress, risks and decisions for this project.')}</p> : <ul className="project-update-list">{updates.map(update => <li key={update.id} className="project-update-item" data-health={update.health}>
            <div><header><span className="project-health-chip" data-health={update.health}>{t(HEALTH_LABEL[update.health] || 'On track')}</span><time dateTime={update.createdAt}>{formatWhen(update.createdAt, locale)}</time></header><p>{update.text}</p></div>
            {editable && <button type="button" className="apps-icon-btn" onClick={() => removeUpdate(update.id)} aria-label={t('Delete update')}><Trash2 size={14} aria-hidden="true" /></button>}
          </li>)}</ul>}
        </section>
        <div className="projects-grid">
          <section className="apps-card projects-section">
            <div className="projects-section-head"><h2>{t('Milestones')}</h2>
              <div className="projects-view-toggle" role="group" aria-label={t('Milestone view')}>
                <button type="button" aria-pressed={milestoneView === 'list'} onClick={() => setMilestoneView('list')}><List size={14} aria-hidden="true" />{t('List')}</button>
                <button type="button" aria-pressed={milestoneView === 'roadmap'} onClick={() => setMilestoneView('roadmap')}><MapIcon size={14} aria-hidden="true" />{t('Roadmap')}</button>
              </div>
            </div>
            {progress.total === 0 && <p className="apps-muted">{t('Break the project into a few clear milestones.')}</p>}
            {milestoneView === 'list' ? <ul className="project-milestones">{content.milestones.map(row => <li key={row.id} data-done={row.done || undefined}>
              <button type="button" className="tasks-check" disabled={!editable} onClick={() => toggleMilestone(row.id)} aria-label={t(row.done ? 'Mark milestone incomplete' : 'Mark milestone complete')}>{row.done ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}</button>
              <input value={row.title} disabled={!editable} aria-label={t('Milestone')} onChange={event => update({ milestones: content.milestones.map(item => item.id === row.id ? { ...item, title: event.target.value } : item) })} />
              <input type="date" className="v-field" value={row.due || ''} disabled={!editable} aria-label={t('Due date')} onChange={event => update({ milestones: content.milestones.map(item => item.id === row.id ? { ...item, due: event.target.value } : item) })} />
              {editable && <button type="button" className="apps-icon-btn" onClick={() => update({ milestones: content.milestones.filter(item => item.id !== row.id) })} aria-label={t('Remove milestone')}><Trash2 size={15} aria-hidden="true" /></button>}
            </li>)}</ul> : <ol className="project-roadmap">{roadmap.map(row => {
              const timing = milestoneTiming(row, todayKey);
              return <li key={row.id} data-state={timing}>
                <button type="button" className="tasks-check" disabled={!editable} onClick={() => toggleMilestone(row.id)} aria-label={t(row.done ? 'Mark milestone incomplete' : 'Mark milestone complete')}>{row.done ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}</button>
                <div><strong>{row.title || t('Untitled milestone')}</strong><span>{row.due ? `${row.due} · ` : ''}{t(TIMING_LABEL[timing])}</span></div>
              </li>;
            })}</ol>}
            {editable && <form className="project-inline-form" onSubmit={addMilestone}>
              <input className="v-field" value={milestoneTitle} onChange={event => setMilestoneTitle(event.target.value)} placeholder={t('Add a milestone')} aria-label={t('New milestone')} maxLength={200} />
              <input type="date" className="v-field" value={milestoneDue} onChange={event => setMilestoneDue(event.target.value)} aria-label={t('Milestone due date')} />
              <ProductAction variant="secondary" type="submit" disabled={!milestoneTitle.trim()}><Plus size={15} aria-hidden="true" />{t('Add')}</ProductAction>
            </form>}
          </section>
          <section className="apps-card projects-section">
            <h2>{t('Artifacts')}</h2>
            {(content.artifacts || []).length === 0 && <p className="apps-muted">{t('Attach documents, sheets, slides, boards or files from this workspace.')}</p>}
            <ul className="project-artifacts">{content.artifacts.map(artifact => <li key={artifact.id}>
              <button type="button" onClick={() => openArtifact(artifact)}><strong>{artifact.name}</strong><span>{t(artifact.kind === 'file' ? 'File' : 'Workspace item')}</span></button>
              {editable && <button type="button" className="apps-icon-btn" onClick={() => update({ artifacts: content.artifacts.filter(row => row.id !== artifact.id) })} aria-label={t('Remove artifact')}><X size={15} aria-hidden="true" /></button>}
            </li>)}</ul>
            {editable && <ProductAction variant="secondary" onClick={() => setPickerOpen(true)}><Plus size={15} aria-hidden="true" />{t('Attach from Files')}</ProductAction>}
          </section>
          <section className="apps-card projects-section">
            <h2>{t('Links')}</h2>
            {(content.links || []).length === 0 && <p className="apps-muted">{t('Keep source links and references beside the project.')}</p>}
            <ul className="project-links">{content.links.map(link => <li key={link.id}><a href={link.url} target="_blank" rel="noopener noreferrer"><LinkIcon size={14} aria-hidden="true" />{link.label}</a>{editable && <button type="button" className="apps-icon-btn" onClick={() => update({ links: content.links.filter(row => row.id !== link.id) })} aria-label={t('Remove link')}><Trash2 size={14} aria-hidden="true" /></button>}</li>)}</ul>
            {editable && <form className="project-inline-form project-link-form" onSubmit={addLink}>
              <input className="v-field" value={linkLabel} onChange={event => setLinkLabel(event.target.value)} placeholder={t('Label')} aria-label={t('Link label')} maxLength={120} />
              <input className="v-field" type="url" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://" aria-label={t('Link URL')} />
              <ProductAction variant="secondary" type="submit" disabled={!linkLabel.trim() || !linkUrl.trim()}><Plus size={15} aria-hidden="true" />{t('Add')}</ProductAction>
            </form>}
          </section>
          <section className="apps-card projects-section projects-notes">
            <h2>{t('Working notes')}</h2>
            <textarea className="v-field" rows={8} maxLength={12000} value={content.notes || ''} disabled={!editable} placeholder={t('Plan next steps, decisions and review notes…')} aria-label={t('Working notes')} onChange={event => update({ notes: event.target.value })} />
          </section>
        </div>
      </div>
      {panel === 'comments' && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id} onClose={() => setPanel(null)} />}
      {panel === 'history' && <VersionHistoryPanel itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={addArtifact} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Attach from Files')}
      kinds={['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']} />
  </div>;
}
