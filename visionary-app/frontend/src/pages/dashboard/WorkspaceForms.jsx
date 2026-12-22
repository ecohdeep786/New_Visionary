import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2, ChevronDown, ChevronUp, ClipboardList, Copy, Download, Image as ImageIcon, Plus, Send, Trash2, Upload, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  downloadBlob, EditorHeader, FilesPickerDialog, NativeAppLibrary, ResourceShareDialog, formatWhen, useNativeItem,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  FORM_ACCENTS, FORM_TYPES, RATING_SCALES, confirmationContent, createBlankForm, createFormQuestion, ensureOptionImages,
  normalizeFormTheme, ratingScaleFor, ratingScaleKey, ratingValues, summaryCountRows, welcomeContent, withOptionImage,
} from '@/lib/formFormat';
import '@/styles/workspace-apps.css';

const TYPE_LABELS = {
  short_text: 'Short answer', long_text: 'Paragraph', multiple_choice: 'Multiple choice', checkboxes: 'Checkboxes',
  dropdown: 'Dropdown', date: 'Date', number: 'Number', rating: 'Rating scale', picture_choice: 'Picture choice',
};
const ACCENT_NAMES = { '#0071e3': 'Blue', '#34c759': 'Green', '#ff9500': 'Orange', '#af52de': 'Purple', '#ff2d55': 'Pink', '#1d1d1f': 'Graphite' };
function typeLabel(type, t) { return t(TYPE_LABELS[type] || type); }
function blankForm(name) { return createBlankForm(name); }
function quizTemplate(name) {
  return { ...blankForm(name), description: 'Answer each question and submit.', questions: [
    { id: crypto.randomUUID(), type: 'multiple_choice', title: 'Which particle carries a negative charge?', description: '', required: true, options: ['Proton', 'Neutron', 'Electron'], correct: 'Electron', points: 1, branchTo: '', branchWhen: '' },
    { id: crypto.randomUUID(), type: 'number', title: 'What is 6 × 7?', description: '', required: true, correct: 42, points: 1 },
    { id: crypto.randomUUID(), type: 'long_text', title: 'Explain one idea from today’s lesson.', description: '', required: false },
  ] };
}
function surveyTemplate(name) {
  return { ...blankForm(name), description: 'Share your feedback.', collectEmail: false, questions: [
    { id: crypto.randomUUID(), type: 'short_text', title: 'What went well?', description: '', required: false },
    { id: crypto.randomUUID(), type: 'multiple_choice', title: 'How helpful was the session?', description: '', required: true, options: ['Very helpful', 'Helpful', 'Needs improvement'], correct: '', points: 1, branchTo: '', branchWhen: '' },
    { id: crypto.randomUUID(), type: 'long_text', title: 'What could improve?', description: '', required: false },
  ] };
}
function evaluationTemplate(name) {
  return { ...blankForm(name), description: 'Help improve the course.', collectEmail: false,
    theme: { accent: '#af52de', style: 'card' },
    welcomeTitle: 'Course check-in', welcomeDescription: 'Three quick questions about this week.', buttonLabel: 'Start',
    confirmationTitle: 'Thank you', confirmationMessage: 'Your feedback helps shape the next lesson.',
    questions: [
      { id: crypto.randomUUID(), type: 'rating', title: 'How clear was this week’s lesson?', description: '', required: true, scaleMin: 1, scaleMax: 5, lowLabel: 'Unclear', highLabel: 'Very clear' },
      { id: crypto.randomUUID(), type: 'picture_choice', title: 'Which activity helped most?', description: '', required: false, options: ['Lab demo', 'Group task'], optionImages: [null, null] },
      { id: crypto.randomUUID(), type: 'long_text', title: 'What should we revisit?', description: '', required: false },
    ] };
}
function convertQuestion(question, type) {
  const base = { ...question, type };
  if (['multiple_choice', 'checkboxes', 'dropdown', 'picture_choice'].includes(type)) {
    base.options = Array.isArray(question.options) && question.options.length ? question.options : ['Option 1', 'Option 2'];
    if (type === 'picture_choice') base.optionImages = ensureOptionImages({ ...question, options: base.options });
    else delete base.optionImages;
    delete base.scaleMin; delete base.scaleMax; delete base.lowLabel; delete base.highLabel;
    if (type === 'multiple_choice' || type === 'dropdown') {
      base.correct = typeof question.correct === 'string' ? question.correct : '';
      base.points = question.points ?? 1;
    } else {
      delete base.correct; delete base.points; delete base.branchTo; delete base.branchWhen;
    }
    return base;
  }
  delete base.options; delete base.optionImages; delete base.branchTo; delete base.branchWhen;
  if (type === 'rating') {
    delete base.correct; delete base.points;
    base.scaleMin = question.scaleMin ?? 1; base.scaleMax = question.scaleMax ?? 5;
    base.lowLabel = question.lowLabel || ''; base.highLabel = question.highLabel || '';
    return base;
  }
  delete base.scaleMin; delete base.scaleMax; delete base.lowLabel; delete base.highLabel;
  if (type === 'short_text' || type === 'number') {
    base.correct = type === 'number' ? (typeof question.correct === 'number' ? question.correct : null) : (typeof question.correct === 'string' ? question.correct : '');
    base.points = question.points ?? 1;
  } else { delete base.correct; delete base.points; }
  return base;
}
function FormFileImage({ itemId, filesClient, alt, t }) {
  const [url, setUrl] = useState(''); const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true; let objectUrl = '';
    setUrl(''); setFailed(false);
    if (!itemId) return undefined;
    filesClient.content(itemId).then(({ blob }) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [itemId, filesClient]);
  if (failed) return <span className="forms-picture-empty"><ImageIcon size={22} aria-hidden="true" /><span>{t('Image unavailable')}</span></span>;
  if (!url) return <span className="forms-picture-empty"><span>{t('Loading…')}</span></span>;
  return <img src={url} alt={alt || ''} />;
}

export default function WorkspaceForms() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <NativeAppLibrary app="forms" title={t('Forms')} Icon={ClipboardList} t={t} client={client} queryRoot={queryRoot} locale={locale}
    description={t('Surveys, questionnaires and quizzes with scored responses.')}
    templates={[
      { id: 'quiz', label: t('Quiz'), description: t('Multiple choice, number and paragraph with answer key'), content: quizTemplate },
      { id: 'survey', label: t('Survey'), description: t('General feedback form'), content: surveyTemplate },
      { id: 'evaluation', label: t('Course evaluation'), description: t('Welcome and completion screens with a rating scale'), content: evaluationTemplate },
    ]} />;
  return <FormEditor key={itemId} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

function FormEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const [, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const [content, setContent] = useState(null); const contentRef = useRef(null);
  const [, setRevision] = useState(1); const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved'); const [message, setMessage] = useState('');
  const [tab, setTab] = useState('build'); const [shareOpen, setShareOpen] = useState(false); const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState({}); const [fillError, setFillError] = useState(''); const [submitResult, setSubmitResult] = useState(null);
  const [started, setStarted] = useState(false);
  const [picturePicker, setPicturePicker] = useState(null); const [pictureUploadTarget, setPictureUploadTarget] = useState(null); const pictureInput = useRef(null);
  const loaded = useRef(false); const saving = useRef(false);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const canManage = query.data?.capabilities?.manage === true;
  const editable = query.data?.capabilities?.edit === true;
  const myResponseQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'forms', 'mine', itemId, account?.id],
    enabled: Boolean(query.data && tab === 'fill' && account?.id && !canManage), retry: false,
    queryFn: ({ signal }) => client.myFormResponse(itemId, signal),
  });
  const responsesQuery = useQuery({
    queryKey: [...queryRoot, 'apps', 'forms', 'responses', itemId],
    enabled: Boolean(query.data && canManage && tab === 'responses'), retry: false,
    queryFn: ({ signal }) => client.formResponses(itemId, signal),
  });
  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true; const next = { ...blankForm(query.data.item.name), ...query.data.content };
    contentRef.current = next; setContent(next); revisionRef.current = query.data.revision; setRevision(query.data.revision);
    setLastSaved(JSON.stringify(next)); setSaveState('saved'); setTab(query.data.capabilities?.manage ? 'build' : 'fill');
  }, [query.data]);
  useEffect(() => {
    if (!loaded.current || !content || !canManage || !editable) return undefined;
    if (JSON.stringify(content) === lastSaved) return undefined;
    setSaveState('saving'); const timer = setTimeout(() => { void saveNow(content); }, 850); return () => clearTimeout(timer);
  }, [content, lastSaved, canManage, editable]);
  useEffect(() => {
    if (myResponseQuery.data?.submitted) setSubmitResult({ submitted: true, ...myResponseQuery.data.response, feedbackReleased: myResponseQuery.data.response?.feedbackReleased ?? myResponseQuery.data.feedbackReleased });
  }, [myResponseQuery.data]);
  async function saveNow(explicit = null) {
    const next = explicit || contentRef.current; if (!next || saving.current || !editable) return null;
    if (JSON.stringify(next) === lastSaved) return null;
    saving.current = true; setSaveState('saving');
    try {
      const result = await client.save(itemId, next, revisionRef.current);
      revisionRef.current = result.revision; setRevision(result.revision); setLastSaved(JSON.stringify(result.content)); setSaveState('saved');
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result); return result;
    } catch (cause) {
      setSaveState('error'); setMessage(cause?.code === 'revision_conflict' ? t('This form changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.')); return null;
    } finally { saving.current = false; }
  }
  function update(patch) { const next = { ...contentRef.current, ...patch }; contentRef.current = next; setContent(next); if (JSON.stringify(next) !== lastSaved) setSaveState('saving'); }
  function updateQuestion(id, patch) { update({ questions: contentRef.current.questions.map(q => q.id === id ? { ...q, ...patch } : q) }); }
  function addQuestion(type) { update({ questions: [...contentRef.current.questions, createFormQuestion(type)] }); }
  function duplicateQuestion(id) {
    const list = [...contentRef.current.questions]; const index = list.findIndex(q => q.id === id); if (index < 0) return;
    const source = list[index];
    const copy = { ...source, id: crypto.randomUUID(), branchTo: '' };
    if (Array.isArray(source.options)) copy.options = [...source.options];
    if (source.type === 'picture_choice') copy.optionImages = [...ensureOptionImages(source)];
    list.splice(index + 1, 0, copy); update({ questions: list });
  }
  function removeQuestion(id) { update({ questions: contentRef.current.questions.filter(q => q.id !== id).map(q => q.branchTo === id ? { ...q, branchTo: '' } : q) }); }
  function moveQuestion(id, direction) { const list = [...contentRef.current.questions], index = list.findIndex(q => q.id === id), target = index + direction; if (target < 0 || target >= list.length) return; [list[index], list[target]] = [list[target], list[index]]; update({ questions: list }); }
  function setOption(q, index, value) { const options = q.options.map((option, i) => i === index ? value : option); const patch = { options }; if (q.correct === q.options[index]) patch.correct = value; if (q.branchWhen === q.options[index]) patch.branchWhen = value; updateQuestion(q.id, patch); }
  function addOption(q) { const options = [...q.options, `Option ${q.options.length + 1}`]; const patch = { options }; if (q.type === 'picture_choice') patch.optionImages = [...ensureOptionImages(q), null]; updateQuestion(q.id, patch); }
  function removeOption(q, index) {
    const removed = q.options[index]; const options = q.options.filter((_, i) => i !== index); const patch = { options };
    if (q.type === 'picture_choice') patch.optionImages = ensureOptionImages(q).filter((_, i) => i !== index);
    if (q.correct === removed) patch.correct = ''; if (q.branchWhen === removed) patch.branchWhen = '';
    updateQuestion(q.id, patch);
  }
  function setQuestionOptionImage(questionId, index, itemIdValue) {
    update({ questions: contentRef.current.questions.map(q => q.id === questionId ? { ...q, optionImages: withOptionImage(q, index, itemIdValue) } : q) });
  }
  function choosePictureUpload(target) { setPictureUploadTarget(target); pictureInput.current?.click(); }
  async function onPictureFile(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    const target = pictureUploadTarget; setPictureUploadTarget(null);
    if (!file || !target) return;
    if (!String(file.type || '').startsWith('image/')) { setMessage(t('Choose an image file.')); return; }
    setMessage(t('Uploading image…'));
    try {
      const result = await filesClient.upload(file, { parentId: null });
      setQuestionOptionImage(target.questionId, target.index, result.item.id);
      setMessage(t('Image uploaded'));
    } catch { setMessage(t('Image could not be uploaded.')); }
  }
  function updateTheme(patch) { update({ theme: { ...normalizeFormTheme(contentRef.current.theme), ...patch } }); }
  function openFillTab() { setStarted(false); setFillError(''); setTab('fill'); }
  async function togglePublished() {
    if (!contentRef.current || busy) return;
    setBusy(true); setMessage('');
    try {
      if (editable) { const saved = await saveNow(contentRef.current); if (!saved && JSON.stringify(contentRef.current) !== lastSaved) return; }
      const result = await client.publishForm(itemId, !content.published);
      const next = { ...blankForm(query.data.item.name), ...result.content };
      contentRef.current = next; setContent(next); revisionRef.current = result.revision; setRevision(result.revision); setLastSaved(JSON.stringify(next));
      queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result); setMessage(result.content.published ? t('Form published. Shared viewers can respond.') : t('Form closed. Responses are no longer accepted.'));
    } catch (cause) { setMessage(cause?.message || t('Form could not be published.')); } finally { setBusy(false); }
  }
  const visibleQuestions = useMemo(() => {
    if (!content) return [];
    const questions = content.questions || []; const out = []; const seen = new Set(); let index = 0;
    while (index >= 0 && index < questions.length && out.length < 120) {
      const q = questions[index]; if (!q || seen.has(q.id)) break; seen.add(q.id); out.push(q);
      const jump = q.branchTo && String(answers[q.id] ?? '') === String(q.branchWhen ?? '') ? questions.findIndex(row => row.id === q.branchTo) : -1;
      index = jump >= 0 ? jump : index + 1;
    }
    return out;
  }, [content, answers]);
  async function submitForm(event) {
    event.preventDefault(); if (busy || !content) return;
    setBusy(true); setFillError('');
    try {
      const payload = {}; for (const q of visibleQuestions) { const value = answers[q.id]; if (value !== undefined && value !== '') payload[q.id] = value; }
      const result = await client.submitForm(itemId, payload);
      setSubmitResult(result); await myResponseQuery.refetch();
    } catch (cause) { setFillError(cause?.message || t('Response could not be submitted.')); } finally { setBusy(false); }
  }
  async function exportCsv() {
    try { const { blob } = await client.formCsv(itemId); downloadBlob(blob, `${query.data?.item?.name || 'form'}.csv`); }
    catch (cause) { setMessage(cause?.message || t('Responses could not be exported.')); }
  }
  function setAnswer(id, value) { setAnswers(prev => ({ ...prev, [id]: value })); }
  function toggleCheckbox(id, option) { const current = Array.isArray(answers[id]) ? answers[id] : []; setAnswer(id, current.includes(option) ? current.filter(row => row !== option) : [...current, option]); }

  if (query.isPending) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="status">{t('Loading…')}</div>;
  if (query.isError || !content) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert"><h1>{t('Form unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  const theme = normalizeFormTheme(content.theme); const welcome = welcomeContent(content); const confirmation = confirmationContent(content);
  const thanksResult = submitResult?.submitted ? submitResult : myResponseQuery.data?.response;
  const thanksReleased = submitResult?.feedbackReleased ?? myResponseQuery.data?.feedbackReleased;
  const showThanks = Boolean(submitResult?.submitted || (myResponseQuery.data?.submitted && !content.allowMultiple));
  return <div className="v-page v-apps-page v-apps-editor-page v-forms-page" lang={locale} data-form-style={theme.style} style={{ '--forms-accent': theme.accent }}>
    <EditorHeader item={{ ...query.data.item, name: content.title || query.data.item.name }} t={t} onBack={() => { void saveNow(); setParams({}); }}
      onShare={() => setShareOpen(true)} saveState={saveState}>
      {canManage && <ProductAction variant={content.published ? 'secondary' : 'primary'} busy={busy} onClick={togglePublished}>{content.published ? t('Close form') : t('Publish form')}</ProductAction>}
    </EditorHeader>
    {message && <div className="apps-notice" role="status"><span>{message}</span><button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="forms-tabs" role="tablist" aria-label={t('Form sections')}>
      {canManage && <button type="button" role="tab" aria-selected={tab === 'build'} data-active={tab === 'build' || undefined} onClick={() => setTab('build')}>{t('Build')}</button>}
      <button type="button" role="tab" aria-selected={tab === 'fill'} data-active={tab === 'fill' || undefined} onClick={openFillTab}>{canManage ? t('Preview') : t('Fill out')}</button>
      {canManage && <button type="button" role="tab" aria-selected={tab === 'responses'} data-active={tab === 'responses' || undefined} onClick={() => setTab('responses')}>{t('Responses')}</button>}
      <span className="forms-status" data-published={content.published || undefined}>{content.published ? t('Published') : t('Draft')}</span>
    </div>
    {tab === 'build' && canManage && <div className="forms-build">
      <div className="forms-build-main">
        <section className="forms-card forms-intro">
          <input className="forms-title-input" value={content.title || ''} disabled={!editable} aria-label={t('Form title')} maxLength={180} onChange={event => update({ title: event.target.value })} />
          <textarea className="v-field" rows={2} value={content.description || ''} disabled={!editable} aria-label={t('Form description')} placeholder={t('Add a short description')} maxLength={2000} onChange={event => update({ description: event.target.value })} />
        </section>
        {(content.questions || []).map((q, index) => <section key={q.id} className="forms-card forms-question" aria-label={t('Question {number}', { number: index + 1 })}>
          <div className="forms-question-head"><span>{t('Question {number}', { number: index + 1 })}</span>
            <div><button type="button" className="apps-icon-btn" disabled={!editable} onClick={() => duplicateQuestion(q.id)} aria-label={t('Duplicate question')}><Copy size={15} aria-hidden="true" /></button>
              <button type="button" className="apps-icon-btn" disabled={!editable || index === 0} onClick={() => moveQuestion(q.id, -1)} aria-label={t('Move question up')}><ChevronUp size={17} aria-hidden="true" /></button>
              <button type="button" className="apps-icon-btn" disabled={!editable || index === content.questions.length - 1} onClick={() => moveQuestion(q.id, 1)} aria-label={t('Move question down')}><ChevronDown size={17} aria-hidden="true" /></button>
              <button type="button" className="apps-icon-btn" disabled={!editable} onClick={() => removeQuestion(q.id)} aria-label={t('Delete question')}><Trash2 size={16} aria-hidden="true" /></button></div></div>
          <input className="v-field forms-question-title" value={q.title || ''} disabled={!editable} placeholder={t('Question')} aria-label={t('Question title')} maxLength={300} onChange={event => updateQuestion(q.id, { title: event.target.value })} />
          <input className="v-field forms-question-description" value={q.description || ''} disabled={!editable} placeholder={t('Add a description (optional)')} aria-label={t('Question description')} maxLength={1000} onChange={event => updateQuestion(q.id, { description: event.target.value })} />
          <div className="forms-question-row">
            <label className="apps-field">{t('Type')}<select className="v-field" value={q.type} disabled={!editable} onChange={event => updateQuestion(q.id, convertQuestion(q, event.target.value))}>{FORM_TYPES.map(type => <option key={type} value={type}>{typeLabel(type, t)}</option>)}</select></label>
            <label className="cal-check"><input type="checkbox" checked={Boolean(q.required)} disabled={!editable} onChange={event => updateQuestion(q.id, { required: event.target.checked })} />{t('Required')}</label>
          </div>
          {['multiple_choice', 'checkboxes', 'dropdown'].includes(q.type) && <div className="forms-options">
            {(q.options || []).map((option, oi) => <div key={oi} className="forms-option-row">
              <input className="v-field" value={option} disabled={!editable} aria-label={t('Option {number}', { number: oi + 1 })} maxLength={200} onChange={event => setOption(q, oi, event.target.value)} />
              {editable && (q.options.length > 1) && <button type="button" className="apps-icon-btn" onClick={() => removeOption(q, oi)} aria-label={t('Remove option')}><X size={15} aria-hidden="true" /></button>}
            </div>)}
            {editable && <button type="button" className="apps-link-btn" onClick={() => addOption(q)}><Plus size={14} aria-hidden="true" />{t('Add option')}</button>}
          </div>}
          {q.type === 'picture_choice' && <div className="forms-options forms-picture-options">
            {(q.options || []).map((option, oi) => {
              const imageId = ensureOptionImages(q)[oi];
              return <div key={oi} className="forms-picture-option">
                <div className="forms-picture-thumb">{imageId ? <FormFileImage itemId={imageId} filesClient={filesClient} alt={option} t={t} /> : <ImageIcon size={20} aria-hidden="true" />}</div>
                <div className="forms-picture-fields">
                  <input className="v-field" value={option} disabled={!editable} aria-label={t('Option {number}', { number: oi + 1 })} maxLength={200} onChange={event => setOption(q, oi, event.target.value)} />
                  <div className="forms-picture-actions">
                    <button type="button" className="apps-link-btn" disabled={!editable} onClick={() => setPicturePicker({ questionId: q.id, index: oi })}><ImageIcon size={14} aria-hidden="true" />{t(imageId ? 'Change picture' : 'Choose picture')}</button>
                    {editable && <button type="button" className="apps-link-btn" onClick={() => choosePictureUpload({ questionId: q.id, index: oi })}><Upload size={14} aria-hidden="true" />{t('Upload picture')}</button>}
                    {editable && imageId && <button type="button" className="apps-link-btn" onClick={() => setQuestionOptionImage(q.id, oi, null)}><X size={14} aria-hidden="true" />{t('Remove picture')}</button>}
                  </div>
                </div>
                {editable && (q.options.length > 1) && <button type="button" className="apps-icon-btn" onClick={() => removeOption(q, oi)} aria-label={t('Remove option')}><X size={15} aria-hidden="true" /></button>}
              </div>;
            })}
            {editable && <button type="button" className="apps-link-btn" onClick={() => addOption(q)}><Plus size={14} aria-hidden="true" />{t('Add option')}</button>}
          </div>}
          {q.type === 'rating' && <div className="forms-question-row">
            <label className="apps-field">{t('Scale')}<select className="v-field" value={ratingScaleKey(q)} disabled={!editable} onChange={event => updateQuestion(q.id, ratingScaleFor(event.target.value))}>
              {!RATING_SCALES.some(scale => scale.key === ratingScaleKey(q)) && <option value={ratingScaleKey(q)}>{ratingScaleKey(q).replace('-', '–')}</option>}
              {RATING_SCALES.map(scale => <option key={scale.key} value={scale.key}>{scale.min}–{scale.max}</option>)}
            </select></label>
            <label className="apps-field">{t('Low label')}<input className="v-field" maxLength={60} value={q.lowLabel || ''} disabled={!editable} placeholder={t('Unclear')} onChange={event => updateQuestion(q.id, { lowLabel: event.target.value })} /></label>
            <label className="apps-field">{t('High label')}<input className="v-field" maxLength={60} value={q.highLabel || ''} disabled={!editable} placeholder={t('Very clear')} onChange={event => updateQuestion(q.id, { highLabel: event.target.value })} /></label>
          </div>}
          {['multiple_choice', 'dropdown', 'short_text', 'number'].includes(q.type) && <div className="forms-question-row">
            <label className="apps-field">{t('Correct answer')}{q.type === 'multiple_choice' || q.type === 'dropdown'
              ? <select className="v-field" value={q.correct || ''} disabled={!editable} onChange={event => updateQuestion(q.id, { correct: event.target.value })}><option value="">{t('Not graded')}</option>{(q.options || []).map((option, oi) => <option key={oi} value={option}>{option}</option>)}</select>
              : <input className="v-field" type={q.type === 'number' ? 'number' : 'text'} value={q.correct ?? ''} disabled={!editable} onChange={event => updateQuestion(q.id, { correct: q.type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value })} placeholder={t('Not graded')} />}</label>
            <label className="apps-field">{t('Points')}<input type="number" min="0" max="100" className="v-field" value={q.points ?? 1} disabled={!editable} onChange={event => updateQuestion(q.id, { points: Math.max(0, Number(event.target.value) || 0) })} /></label>
          </div>}
          {['multiple_choice', 'dropdown'].includes(q.type) && <div className="forms-question-row">
            <label className="apps-field">{t('If answer is')}<select className="v-field" value={q.branchWhen || ''} disabled={!editable} onChange={event => updateQuestion(q.id, { branchWhen: event.target.value })}><option value="">{t('No branching')}</option>{(q.options || []).map((option, oi) => <option key={oi} value={option}>{option}</option>)}</select></label>
            <label className="apps-field">{t('Go to')}<select className="v-field" value={q.branchTo || ''} disabled={!editable || !q.branchWhen} onChange={event => updateQuestion(q.id, { branchTo: event.target.value })}><option value="">{t('Next question')}</option>{content.questions.filter(other => other.id !== q.id).map(other => <option key={other.id} value={other.id}>{other.title || t('Question {number}', { number: content.questions.indexOf(other) + 1 })}</option>)}</select></label>
          </div>}
        </section>)}
        {editable && <section className="forms-card forms-add-question"><h2><Plus size={17} aria-hidden="true" />{t('Add question')}</h2><div>{FORM_TYPES.map(type => <ProductAction key={type} variant="secondary" onClick={() => addQuestion(type)}>{typeLabel(type, t)}</ProductAction>)}</div></section>}
      </div>
      <aside className="apps-side-panel forms-settings" aria-label={t('Form settings')}>
        <header><h2>{t('Form settings')}</h2></header>
        <div className="apps-side-scroll">
          <section className="forms-settings-section">
            <h3>{t('Theme')}</h3>
            <span className="apps-muted">{t('Accent color')}</span>
            <div className="forms-swatches" role="group" aria-label={t('Accent color')}>
              {FORM_ACCENTS.map(color => <button key={color} type="button" className="forms-swatch" style={{ background: color }} aria-label={t(ACCENT_NAMES[color])} aria-pressed={theme.accent === color} disabled={!editable} onClick={() => updateTheme({ accent: color })} />)}
            </div>
            <div className="forms-style-toggle" role="group" aria-label={t('Form style')}>
              {[['card', 'Cards'], ['plain', 'Plain']].map(([key, label]) => <button key={key} type="button" aria-pressed={theme.style === key} disabled={!editable} onClick={() => updateTheme({ style: key })}>{t(label)}</button>)}
            </div>
          </section>
          <section className="forms-settings-section">
            <h3>{t('Welcome screen')}</h3>
            <label className="apps-field">{t('Welcome title')}<input className="v-field" maxLength={180} value={content.welcomeTitle || ''} disabled={!editable} placeholder={content.title || ''} onChange={event => update({ welcomeTitle: event.target.value })} /></label>
            <label className="apps-field">{t('Welcome description')}<textarea className="v-field" rows={2} maxLength={2000} value={content.welcomeDescription || ''} disabled={!editable} onChange={event => update({ welcomeDescription: event.target.value })} /></label>
            <label className="apps-field">{t('Start button label')}<input className="v-field" maxLength={40} value={content.buttonLabel || ''} disabled={!editable} placeholder={t('Start')} onChange={event => update({ buttonLabel: event.target.value })} /></label>
          </section>
          <section className="forms-settings-section">
            <h3>{t('Confirmation screen')}</h3>
            <label className="apps-field">{t('Confirmation title')}<input className="v-field" maxLength={180} value={content.confirmationTitle || ''} disabled={!editable} placeholder={t('Response submitted')} onChange={event => update({ confirmationTitle: event.target.value })} /></label>
            <label className="apps-field">{t('Confirmation message')}<textarea className="v-field" rows={2} maxLength={2000} value={content.confirmationMessage || ''} disabled={!editable} onChange={event => update({ confirmationMessage: event.target.value })} /></label>
          </section>
          <section className="forms-settings-section">
            <h3>{t('Responses')}</h3>
            <label className="cal-check"><input type="checkbox" checked={Boolean(content.collectEmail)} disabled={!editable} onChange={event => update({ collectEmail: event.target.checked })} />{t('Collect respondent email')}</label>
            <label className="cal-check"><input type="checkbox" checked={Boolean(content.allowMultiple)} disabled={!editable} onChange={event => update({ allowMultiple: event.target.checked })} />{t('Allow multiple submissions')}</label>
            <label className="cal-check"><input type="checkbox" checked={Boolean(content.releaseFeedback)} disabled={!editable} onChange={event => update({ releaseFeedback: event.target.checked })} />{t('Show score after submission')}</label>
          </section>
          <p className="apps-muted">{t('Existing responses keep the question snapshot they were submitted with.')}</p>
          <p className="apps-muted">{t('Answer keys are never sent to viewers or respondents.')}</p>
        </div>
      </aside>
    </div>}
    {tab === 'fill' && <div className="forms-fill-wrap" data-theme-style={theme.style}>
      {!content.published && <div className="apps-notice"><span>{canManage ? t('This form is a draft. Publish it before sharing for responses.') : t('This form is not accepting responses.')}</span></div>}
      {showThanks ? <section className="forms-card forms-thanks">
        <CheckCircle2 size={34} aria-hidden="true" /><h2>{confirmation.title || t('Response submitted')}</h2>
        {confirmation.message && <p>{confirmation.message}</p>}
        {thanksReleased && thanksResult?.score !== null && thanksResult?.score !== undefined
          ? <p>{t('Score: {score}', { score: thanksResult.score })}{submitResult?.maxScore !== null && submitResult?.maxScore !== undefined ? ` / ${submitResult.maxScore}` : ''}</p>
          : <p>{t('Feedback will appear here when it is released.')}</p>}
        {content.allowMultiple && <ProductAction variant="secondary" onClick={() => { setSubmitResult(null); setAnswers({}); setStarted(false); }}>{t('Submit another response')}</ProductAction>}
      </section> : welcome.enabled && !started ? <section className="forms-card forms-welcome">
        <h2>{welcome.title || content.title}</h2>
        {welcome.description && <p>{welcome.description}</p>}
        <div className="forms-fill-actions"><ProductAction variant="primary" onClick={() => setStarted(true)}>{t(welcome.buttonLabel)}</ProductAction></div>
      </section> : <form className="forms-fill" onSubmit={submitForm}>
        <section className="forms-card forms-intro"><h2>{content.title}</h2>{content.description && <p>{content.description}</p>}</section>
        {visibleQuestions.map((q, index) => {
          const grouped = ['multiple_choice', 'checkboxes', 'picture_choice', 'rating'].includes(q.type);
          const labelText = <>{q.title || t('Question {number}', { number: index + 1 })}{q.required && <span aria-hidden="true"> *</span>}</>;
          return <section key={q.id} className="forms-card forms-fill-question" data-type={q.type}>
          {grouped ? <div className="forms-fill-label" id={`fill-${q.id}`}>{labelText}</div> : <label className="forms-fill-label" htmlFor={`fill-${q.id}`}>{labelText}</label>}
          {q.description && <p className="forms-fill-desc">{q.description}</p>}
          {q.type === 'short_text' && <input id={`fill-${q.id}`} className="v-field" required={q.required} maxLength={500} value={answers[q.id] || ''} disabled={!content.published} onChange={event => setAnswer(q.id, event.target.value)} />}
          {q.type === 'long_text' && <textarea id={`fill-${q.id}`} className="v-field" rows={4} required={q.required} maxLength={8000} value={answers[q.id] || ''} disabled={!content.published} onChange={event => setAnswer(q.id, event.target.value)} />}
          {q.type === 'number' && <input id={`fill-${q.id}`} type="number" className="v-field" required={q.required} value={answers[q.id] ?? ''} disabled={!content.published} onChange={event => setAnswer(q.id, event.target.value === '' ? '' : Number(event.target.value))} />}
          {q.type === 'date' && <input id={`fill-${q.id}`} type="date" className="v-field" required={q.required} value={answers[q.id] || ''} disabled={!content.published} onChange={event => setAnswer(q.id, event.target.value)} />}
          {(q.type === 'multiple_choice' || q.type === 'dropdown') && (q.type === 'dropdown'
            ? <select id={`fill-${q.id}`} className="v-field" required={q.required} value={answers[q.id] || ''} disabled={!content.published} onChange={event => setAnswer(q.id, event.target.value)}><option value="">{t('Choose an option')}</option>{(q.options || []).map((option, oi) => <option key={oi} value={option}>{option}</option>)}</select>
            : <div className="forms-fill-options" role="radiogroup" aria-labelledby={`fill-${q.id}`}>{(q.options || []).map((option, oi) => <label key={oi}><input type="radio" name={q.id} value={option} required={q.required} checked={answers[q.id] === option} disabled={!content.published} onChange={() => setAnswer(q.id, option)} />{option}</label>)}</div>)}
          {q.type === 'checkboxes' && <div className="forms-fill-options">{(q.options || []).map((option, oi) => <label key={oi}><input type="checkbox" checked={(answers[q.id] || []).includes(option)} disabled={!content.published} onChange={() => toggleCheckbox(q.id, option)} />{option}</label>)}</div>}
          {q.type === 'rating' && <div className="forms-rating" role="radiogroup" aria-labelledby={`fill-${q.id}`}>
            {ratingValues(q).map(value => <label key={value} className="forms-rating-choice" data-selected={answers[q.id] === value || undefined}>
              <input type="radio" name={q.id} value={value} required={q.required} checked={answers[q.id] === value} disabled={!content.published} onChange={() => setAnswer(q.id, value)} />
              <span>{value}</span>
            </label>)}
            {(q.lowLabel || q.highLabel) && <div className="forms-rating-labels"><span>{q.lowLabel}</span><span>{q.highLabel}</span></div>}
          </div>}
          {q.type === 'picture_choice' && <div className="forms-fill-options forms-picture-choice" role="radiogroup" aria-labelledby={`fill-${q.id}`}>
            {(q.options || []).map((option, oi) => {
              const imageId = ensureOptionImages(q)[oi];
              return <label key={oi} className="forms-picture-card" data-selected={answers[q.id] === option || undefined}>
                <input type="radio" name={q.id} value={option} required={q.required} checked={answers[q.id] === option} disabled={!content.published} onChange={() => setAnswer(q.id, option)} />
                <span className="forms-picture-card-media">{imageId ? <FormFileImage itemId={imageId} filesClient={filesClient} alt={option} t={t} /> : <ImageIcon size={26} aria-hidden="true" />}</span>
                <span className="forms-picture-card-label">{option}</span>
              </label>;
            })}
          </div>}
        </section>;
        })}
        {fillError && <p className="files-dialog-error" role="alert">{fillError}</p>}
        <div className="forms-fill-actions"><ProductAction variant="primary" type="submit" busy={busy} disabled={!content.published || !visibleQuestions.length}><Send size={16} aria-hidden="true" />{t('Submit response')}</ProductAction></div>
      </form>}
    </div>}
    {tab === 'responses' && canManage && <div className="forms-responses">
      <div className="forms-responses-head"><div><h2>{t('Responses')}</h2><p className="apps-muted">{t('{count} responses', { count: responsesQuery.data?.responses?.length || 0 })}</p></div>
        <div><ProductAction variant="secondary" busy={responsesQuery.isFetching} onClick={() => responsesQuery.refetch()}>{t('Refresh')}</ProductAction><ProductAction variant="primary" onClick={exportCsv}><Download size={16} aria-hidden="true" />{t('Export CSV')}</ProductAction></div></div>
      {responsesQuery.isPending && <div className="apps-library-state" role="status">{t('Loading…')}</div>}
      {responsesQuery.isError && <div className="apps-library-state" role="alert"><p>{responsesQuery.error?.message || t('Responses could not be loaded.')}</p></div>}
      {responsesQuery.data && <>
        <div className="forms-summary-grid">{(responsesQuery.data.summary || []).map(item => {
          const bars = summaryCountRows(item);
          return <article key={item.id} className="forms-card forms-summary-card" data-type={item.type}><strong>{item.title}</strong><span>{t('{count} answered', { count: item.answered })}</span>
            {item.average !== null && item.average !== undefined && <em>{t('Average')}: {Number(item.average).toFixed(1)}</em>}
            {bars.rows.length > 0 && <ul className="forms-summary-bars">{bars.rows.map(row => <li key={row.label}>
              <div className="forms-bar-head"><span>{row.label}</span><strong>{row.count}</strong></div>
              <div className="forms-bar-track" aria-hidden="true"><span style={{ width: `${row.width}%` }} /></div>
            </li>)}</ul>}
          </article>;
        })}</div>
        {responsesQuery.data.responses?.length ? <div className="forms-response-table-wrap"><table className="forms-response-table"><thead><tr><th>{t('Respondent')}</th><th>{t('Submitted')}</th><th>{t('Score')}</th><th>{t('Answers')}</th></tr></thead><tbody>
          {responsesQuery.data.responses.map(row => <tr key={row.id}><td>{row.respondentEmail || t('Anonymous')}</td><td>{formatWhen(row.submittedAt, locale)}</td><td>{row.score ?? '—'}</td><td><details><summary>{t('View answers')}</summary><dl>{Object.entries(row.answers || {}).map(([qid, value]) => { const q = (content.questions || []).find(item => item.id === qid); return <div key={qid}><dt>{q?.title || qid}</dt><dd>{Array.isArray(value) ? value.join(', ') : String(value)}</dd></div>; })}</dl></details></td></tr>)}
        </tbody></table></div> : <div className="apps-library-empty compact"><h2>{t('No responses yet')}</h2><p>{t('Publish and share this form to start collecting responses.')}</p></div>}
      </>}
    </div>}
    <input ref={pictureInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={onPictureFile} aria-hidden="true" tabIndex={-1} />
    <FilesPickerDialog open={Boolean(picturePicker)} onOpenChange={open => { if (!open) setPicturePicker(null); }} onPick={file => { if (picturePicker) setQuestionOptionImage(picturePicker.questionId, picturePicker.index, file.id); }} t={t}
      workspaceId={ctx?.workspaceId} accountId={account?.id} filter={file => String(file.mimeType || '').startsWith('image/')} title={t('Choose a picture from Files')} />
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
  </div>;
}
