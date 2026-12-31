import { TeacherPlanLibrary, usePersonalTeacher } from './TeacherStudio';
import { useTeacherHistory } from '@/hooks/useTeacherHistory';
import { planDraft, teacherText } from '@/lib/teacherTools';
import { SearchField, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useCallback, useContext, useRef, useState } from 'react';
import { createLessonDraft, lessonTopic } from '@/services/lessonFromTopic';
import ExampleLibrary, { InstructionExample } from './ExampleLibrary';
import { useWorkspace } from '@/hooks/useWorkspace';
import { rememberExample } from '@/lib/lessonVisits';
import { exampleContent, teachingModel } from '@/lib/chapterExamples';
import { studyArt } from '@/lib/studyArt';
import LessonDraftList from './LessonDraftList';
import { lessonDraftsOnPage } from '@/lib/homeAgenda';
import CourseArtwork from '@/components/ui/CourseArtwork';
import { ChevronLeft, Eye, LibraryBig, LockKeyhole, Plus, X } from 'lucide-react';
import ProductPanel from '@/components/ui/ProductPanel';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { classroomEditorPosition, classroomId, classroomLink, preparationKey, preparationLink,
  preparationListKey, preparationSelection } from '@/services/classroomClient';
import { curriculumReference, sameCurriculum } from '@/services/classroomCurriculum';
import { validWrittenQuestions, writtenQuestionValues } from '@/services/classroomWrittenQuestions';
import ProductAction from '@/components/ui/ProductAction';
import { AssignedCurriculum, CurriculumPicker } from './ClassroomCurriculumLibrary';
import ClassroomDraftStatus from './ClassroomDraftStatus';
import ClassroomDraftTextarea from './ClassroomDraftTextarea';
import LessonChecksEditor from './LessonChecksEditor';
import TeachingPresentation from './TeachingPresentation';
import { LessonPages } from './AssignmentInstructions';

const unconfirmed = () => new Error('The saved lesson draft could not be confirmed.');
const denied = error => [400, 401, 403, 404, 409, 410].includes(error?.status) || error?.code === 'workspace_unavailable';
const validTitle = title => title.trim().length > 0 && title.length <= 180 && !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(title);
const validInstructions = text => new TextEncoder().encode(text).length <= 12000 &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(text);
const valid = value => validTitle(value.title) && validInstructions(value.instructions) && validWrittenQuestions(value.checks, true);
const normalize = value => ({ title: value.title.trim(), instructions: value.instructions, curriculum: value.curriculum,
  editorPosition: classroomEditorPosition(value.editorPosition), checks: writtenQuestionValues(value.checks) });

function ReadNotice({ query, noun, t, item }) {
  if (query.isPaused || query.isError) return <ReadRecovery error={query.error} item={item} offline={query.isPaused}
    title={t(item && denied(query.error) ? 'This lesson draft is unavailable.' : 'Lesson drafts could not be loaded.')}
    busy={query.isFetching} onRetry={() => query.refetch()} retryLabel={t('Retry')} />;
  return <WorkspaceSkeleton label={t(noun)} rows={2} />;
}

export default function TeacherPreparation({ scope, classes, client, t, locale }) {
  const privateTools = usePersonalTeacher();
  const { personId, workspaceId } = scope;
  const { active } = useWorkspace();
  const [params] = useSearchParams();
  const status = useContext(WorkspaceWriteContext);
  const { lesson, after } = preparationSelection(params);
  const navigate = useNavigate();
  const privateTeacher = scope.role === 'teacher' && active?.isPersonal && active.role === 'OWNER' && active.id === workspaceId;
  function privateAsk(model, setting) {
    if (!privateTeacher) return;
    // Only remember the authored example in this tab. Never attach class
    // records, draft text, answers or a microphone to a private question.
    const visitKey = rememberExample(personId, workspaceId, scope.role, null,
      { kind: 'rehearsal', model, goal: 'explain' },
      { frame: String(setting + 1), setting: String(setting), teach: locale });
    if (visitKey) navigate('/dashboard/ask?history=1&rehearsal=1', { state: { visitKey } });
  }
  const cache = useQueryClient();
  const create = useClassroomCommand();
  const {state:historyState}=useTeacherHistory();
  const topic = lessonTopic(params);
  const importing=privateTools && !lesson && !topic && params.has('planDraft');
  const plan=importing ? planDraft({accountId:personId,workspaceId},params) : null;
  const instructions=plan?.instructions ?? '';
  const source = useQuery({
    queryKey: ['account', personId, 'lesson-topic', workspaceId, topic?.releaseId, topic?.topicId],
    queryFn: ({ signal }) => client.curriculumCatalog(topic, signal),
    enabled: Boolean(topic && !topic.invalid),
    retry: false, staleTime: 0, gcTime: 0,
  });
  const material = topic && !topic.invalid && source.isSuccess && source.fetchStatus === 'idle'
    ? source.data.material : null;
  const previewModel = material && teachingModel(material.topic.title,studyArt({subject:material.topic.subject}));
  const titleKey = importing ? params.toString() : JSON.stringify([personId, workspaceId, topic?.releaseId, topic?.topicId]);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const titleField = useRef(null);
  const createTrigger = useRef(null);
  const [entry, setEntry] = useState(null);
  const title = entry?.key === titleKey ? entry.title : plan?.title ?? (material && validTitle(material.topic.title) ? material.topic.title : '');
  const ready = importing ? Boolean(plan && validInstructions(instructions)) : Boolean(!topic || material);

  const list = useQuery({ queryKey: preparationListKey(personId, workspaceId, after), retry: false, retryOnMount: false, enabled: !lesson,
    queryFn: ({ signal }) => client.preparations(after, signal) });
  const document = useQuery({ queryKey: preparationKey(personId, workspaceId, lesson), retry: false, retryOnMount: false, enabled: classroomId(lesson),
    queryFn: ({ signal }) => client.preparation(lesson, signal) });
  const refreshList = () => cache.invalidateQueries({ queryKey: preparationListKey(personId, workspaceId).slice(0, -1) });

  function start(event) {
    event.preventDefault();
    if (!ready || !validTitle(title) || create.busy || create.readOnly) return;
    create.run(JSON.stringify([title.trim(), material?.reference, importing ? titleKey : null]), async commandId => {
      const saved = await createLessonDraft(client, title.trim(), material, commandId, instructions);
      cache.setQueryData(preparationKey(personId, workspaceId, saved.id), saved);
      void refreshList();
      setEntry(null);
      setCreating(false);
      setSearch('');
      navigate(preparationLink(saved.id),{replace:importing});
    });
  }

  const selected = Boolean(lesson);
  const heading = <h1 className="v-title" id="preparation-title">{t('Prepare a lesson')}</h1>;
  const notice = (query, noun) => <ReadNotice query={query} noun={noun} t={t} item={selected} />;
  const visible = query => query.data && !denied(query.error);

  if (selected) return <div className="v-preparation-detail">
    <Link className="v-action-link v-preparation-back" to={preparationLink(null, after)}>
      <ChevronLeft size={18} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {t('Back to lesson drafts')}
    </Link>
    {!classroomId(lesson) ? <>{heading}<ReadRecovery blocked item title={t('This lesson draft is unavailable.')} /></>
      : visible(document) ? <WorkspaceWriteContext.Provider value={document.isError || document.isPaused ? 'retry' : status}>
        {(document.isError || document.isPaused) && notice(document, 'Opening lesson draft…')}
        <PreparationEditor key={lesson} record={document.data} client={client} classes={classes} t={t} locale={locale}
          onRead={saved => { cache.setQueryData(preparationKey(personId, workspaceId, lesson), saved); void refreshList(); }} />
      </WorkspaceWriteContext.Provider> : <>{heading}{notice(document, 'Opening lesson draft…')}</>}
  </div>;

  const drafts = visible(list) ? lessonDraftsOnPage(list.data.items) : [];
  const canCollapse = !topic && !importing && drafts.length > 0;
  const firstDraft = list.isSuccess && !drafts.length && !after && !list.data.nextAfter;
  const privacy = <p className="drafts-privacy v-muted"><LockKeyhole size={15} aria-hidden="true" />{t('Only you can see these drafts.')}</p>;
  const canSearch = drafts.length > 4 && !after && !list.data.nextAfter;
  const matching = !canSearch ? drafts : drafts.filter(row =>
    row.title.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)));

  return <div className="v-preparation-list">
    <header className="v-preparation-heading">
      {heading}
      <div className="lesson-preview-actions">
        {privateTools && <Link className="v-action-link" to="/dashboard/ask?plan=1">
          {teacherText(locale,'Plan with Live','Live के साथ योजना बनाएँ','Live দিয়ে পরিকল্পনা করুন')}
        </Link>}
        <Link className="v-action-link lesson-library-link" to="/dashboard/library">
          <LibraryBig size={18} aria-hidden="true" />{t('Curriculum library')}
        </Link>
        {canCollapse && !creating && <ProductAction ref={createTrigger} variant="primary" disabled={create.readOnly}
          onClick={() => { setCreating(true); requestAnimationFrame(() => titleField.current?.focus()); }}>
          <Plus size={18} aria-hidden="true"/>{t('New lesson')}
        </ProductAction>}
      </div>
    </header>
    {importing && <section className="ts-import">
      {plan && <details open>
        <summary>{t('Lesson instructions')}</summary>
        <p className="v-lesson-prose" dir="auto">{instructions}</p>
      </details>}
      {!ready && <p role="status">{plan ? t('Shorten the instructions or remove unsupported characters.') :
        historyState==='loading' ? t('Opening lesson draft…') : t('This lesson draft is unavailable.')}</p>}
      {privacy}
      <Link className="v-action-link" to={preparationLink()}>{t('Cancel')}</Link>
    </section>}
    {privateTools && !topic && !importing && <details className="ts-plan-history">
      <summary>{teacherText(locale,'Lesson plan history','पाठ योजना का इतिहास','পাঠ পরিকল্পনার ইতিহাস')}</summary>
      <TeacherPlanLibrary locale={locale}/>
    </details>}
    {topic && <section className="lesson-picked" aria-label={t('Curriculum source')}>
      {material ? <>
        <CourseArtwork subject={material.topic.subject} />
        <div><h2>{material.topic.title}</h2>
          <p className="v-muted">{[material.topic.subject, material.topic.chapter]
            .filter((part, i, list) => part && part !== material.topic.title && list.indexOf(part) === i).join(' · ')}</p>
        </div>
      </> : <div>
        {topic.invalid || source.isError || source.isPaused
          ? <p role="alert">{t('This curriculum selection is unavailable.')}</p>
          : <WorkspaceSkeleton label={t('Opening curriculum…')} rows={2} />}
        {!topic.invalid && source.isError && !denied(source.error) && !source.isPaused &&
          <RetryRead error={source.error} locale={locale} busy={source.isFetching} onRetry={() => source.refetch()} label={t('Retry')} />}
      </div>}
      <ProductAction variant="quiet" disabled={create.busy} onClick={() => {
        setCreating(true);
        setEntry({ key: JSON.stringify([personId, workspaceId, null, null]), title });
        requestAnimationFrame(() => titleField.current?.focus());
        navigate(preparationLink(), { replace: true });
      }}>{t('Remove topic')}</ProductAction>
    </section>}
    {previewModel && <ExampleLibrary compact previewOnly initial={previewModel} teacher={t}
      disabled={create.busy} locale={locale}/>}
    {(!canCollapse || creating) && <form className="v-lesson-create" onSubmit={start}>
      <label className="v-lesson-field">{t('New lesson title')}
        <textarea ref={titleField} className="v-field" rows={title.length > 32 ? 2 : 1} required maxLength={180}
          value={title} disabled={!ready || create.busy || create.readOnly}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (validTitle(title)) event.currentTarget.form?.requestSubmit();
            }
          }}
          onChange={event => setEntry({key: titleKey, title: event.target.value.replace(/[\r\n]+/g, ' ')})} />
      </label>
      {canCollapse && <ProductAction variant="quiet" disabled={create.busy} onClick={() => {
        setCreating(false);
        requestAnimationFrame(() => createTrigger.current?.focus());
      }}>{t('Cancel')}</ProductAction>}
      <ProductAction variant="primary" type="submit" busy={create.busy} disabled={!ready || create.readOnly || !validTitle(title)}>
        {t('Create draft')}
      </ProductAction>
      {firstDraft && !importing && privacy}
    </form>}
    {create.notice && <p role="alert" className="v-notice">{t(create.notice)}</p>}
    {!firstDraft && !importing && <section aria-labelledby="preparation-list-title">
      <header className="drafts-heading">
        <h2 id="preparation-list-title">{t('Lesson drafts')}</h2>
        {privacy}
      </header>
      {(list.isError || !list.data) && notice(list, 'Opening lesson drafts…')}
      {visible(list) && <>
        {canSearch && <SearchField label={t('Find a lesson draft')} value={search}
          clearLabel={t('Clear search')} onValueChange={setSearch} />}
        {matching.length ? <LessonDraftList drafts={matching} after={after} locale={locale} t={t}
          labelledBy="preparation-list-title" /> : list.isSuccess && <p className="v-muted" role="status">{t(drafts.length ? 'No drafts match this search.' : 'No lesson drafts yet.')}</p>}
        {(after || list.data.nextAfter) && <nav className="v-classroom-actions" aria-label={t('Lesson draft pages')}>
          {after && <ProductAction to={preparationLink(lesson)}>{t('First page')}</ProductAction>}
          {list.data.nextAfter && <ProductAction to={preparationLink(lesson, list.data.nextAfter)}>{t('More lesson drafts')}</ProductAction>}
        </nav>}
      </>}
    </section>}
    {!topic && !after && !creating && !importing && visible(list) && <ExampleLibrary locale={locale} teacher={t}
      onPrivateAsk={privateTeacher && !create.busy && !title.trim() ? privateAsk : undefined}
      disabled={create.readOnly || create.busy || Boolean(title.trim())} onPick={key => {
        setEntry({ key: titleKey, title: exampleContent(key, locale).name });
        setCreating(true);
        requestAnimationFrame(() => titleField.current?.focus());
      }}/>}
  </div>;
}

function LessonPreview({ draft, material, t }) {
  const dialog = useRef(null);
  const { title, instructions, checks } = draft.value;
  return <>
    <ProductAction aria-label={t('Preview lesson')} aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>
      <Eye className="shrink-0" size={18} strokeWidth={1.75} aria-hidden="true" />{t('Preview')}
    </ProductAction>
    <dialog ref={dialog} className="v-card v-classroom-dialog v-lesson-preview" aria-labelledby="lesson-preview-title">
      <div className="v-preparation-heading">
        <h2 id="lesson-preview-title">{t('Lesson preview')}</h2>
        <ProductAction autoFocus variant="quiet" aria-label={t('Close preview')} onClick={() => dialog.current.close()}>
          <X className="shrink-0" size={20} strokeWidth={1.75} aria-hidden="true" />
        </ProductAction>
      </div>
      <LessonPages title={title.trim() || t('Add a lesson title.')}
        detail={<p className="v-muted">{t('Private preview. Nothing has been shared.')}</p>}>
        {draft.unsettled && <p role="status">{t('This preview includes unsaved changes.')}</p>}
        <h3>{t('Lesson instructions')}</h3>
        <p className="v-lesson-prose">{instructions.trim() ? instructions : t('Add lesson instructions before creating a class assignment.')}</p>
        {checks.length > 0 && <>
          <h3>{t('Questions')}</h3>
          <ol>{checks.map(check => <li key={check.id}>{check.prompt.trim() || t('Write a question or remove it.')}</li>)}</ol>
        </>}
        <AssignedCurriculum curriculum={material} t={t} />
      </LessonPages>
    </dialog>
  </>;
}

function PreparationEditor({ record, classes, client, t, locale, onRead }) {
  const restoring = useIsRestoring();
  const navigate = useNavigate();
  const action = useClassroomCommand();
  const pages = useClassroomCommand();
  const [picked, setPicked] = useState(null);
  const [classId, setClassId] = useState('');
  const [more, setMore] = useState(null);
  const { id } = record;
  const write = useCallback((value, commandId, expectedRevision) =>
    client.savePreparation(id, { ...value, commandId, expectedRevision }), [client, id]);
  const read = useCallback(async () => {
    const saved = await client.preparation(id);
    onRead(saved);
    return { ...saved.draft, value: normalize(saved.draft.value) };
  }, [client, id, onRead]);
  const draft = useClassroomDraft({ ...record.draft, value: normalize(record.draft.value) }, { write, read, validate: valid, normalize, followSaved: true });
  const material = [record.curriculum, picked].find(item => sameCurriculum(item?.reference ?? null, draft.value.curriculum));
  const nextClasses = more ? more.nextAfter : classes.nextAfter;
  const options = [...classes.items, ...(more?.items ?? [])];
  const canCopy = Boolean(classId && !draft.unsettled && draft.phase !== 'conflict' && draft.saved.value.instructions.trim());

  function attach(next) {
    setPicked(next);
    draft.setValue(value => ({ ...value, curriculum: curriculumReference(next?.reference) }));
  }

  function openClassDraft(event) {
    event.preventDefault();
    if (!canCopy || draft.readOnly || action.busy) return;
    const { revision, value } = draft.saved;
    action.run(JSON.stringify([id, revision, classId]), async commandId => {
      const receipt = await client.assignPreparation(id, { classId, expectedRevision: revision, commandId });
      const saved = await client.assignment(receipt.id);
      if (saved.classroom.classId !== classId || saved.draft?.revision !== receipt.revision ||
          saved.draft.title !== value.title || saved.draft.instructions !== value.instructions ||
          JSON.stringify(writtenQuestionValues(saved.draft.checks)) !== JSON.stringify(value.checks) ||
          !sameCurriculum(saved.draft.curriculum?.reference ?? null, value.curriculum)) throw unconfirmed();
      navigate(classroomLink(classId, { assignment: receipt.id, step: 'prepare' }));
    });
  }

  function loadClasses() {
    pages.run('classes:' + nextClasses, async () => {
      const page = await client.list(nextClasses);
      setMore({ ...page, items: [...(more?.items ?? []), ...page.items] });
    });
  }

  const preview = <LessonPreview draft={draft} material={material} t={t} />;
  const titleError = !validTitle(draft.value.title);
  const instructionError = !validInstructions(draft.value.instructions);
  return <section className="v-lesson-editor" aria-labelledby="lesson-draft-title">
    <header className="v-preparation-heading">
      <h1 className="v-title" id="lesson-draft-title">{t('Lesson draft')}</h1>
      <div className="lesson-preview-actions">
        {preview}
        <TeachingPresentation value={draft.value} locale={locale} t={t}/>
      </div>
    </header>
    <div className="v-lesson-content">
      <label className="v-lesson-field">{t('Lesson title')}
        <input className="v-field" required maxLength={180} value={draft.value.title} aria-invalid={titleError}
          aria-describedby={titleError ? 'lesson-title-error' : undefined}
          readOnly={draft.readOnly} disabled={action.busy} onChange={event => draft.setValue({ ...draft.value, title: event.target.value })} />
      </label>
      {titleError && <p id="lesson-title-error" role="status">{t('Add a lesson title.')}</p>}
      <div className="v-lesson-field">
        <label htmlFor="preparation-instructions">{t('Lesson instructions')}</label>
        <p className="v-muted" id="lesson-purpose">{t('Start with the goal, then explain what students should do.')}</p>
        <ClassroomDraftTextarea editor={draft} name="instructions" id="preparation-instructions" invalid={instructionError}
          describedBy={instructionError ? 'lesson-instructions-error' : 'lesson-purpose'}
          maxLength={12000} rows={5} disabled={action.busy} />
        <InstructionExample editor={draft} disabled={action.busy} locale={locale} t={t}/>
      </div>
      {instructionError && <p role="status" id="lesson-instructions-error">{t('Shorten the instructions or remove unsupported characters.')}</p>}
    </div>
    <LessonChecksEditor multiline checks={draft.value.checks} disabled={restoring || action.busy || draft.readOnly} locale={locale}
      onChange={checks => draft.setValue(value => ({ ...value, checks }))} />
    {!validWrittenQuestions(draft.value.checks, true) && <p role="status">{t('Remove unsupported characters from the questions.')}</p>}
    <section className="v-lesson-source" aria-labelledby="preparation-source">
      <div className="v-preparation-heading">
        <h2 id="preparation-source">{t('Curriculum source')}</h2>
        <CurriculumPicker client={client} onAttach={attach} disabled={draft.readOnly || action.busy} t={t} />
      </div>
      {draft.value.curriculum && <>
        <details key={draft.value.curriculum.topicId} className="v-lesson-source-details">
          <summary>{material?.topic?.title || t('Assigned curriculum')}</summary>
          {material ? <AssignedCurriculum curriculum={material} t={t} /> : <p role="status">{t('The assigned curriculum source is unavailable.')}</p>}
        </details>
        <ProductAction disabled={draft.readOnly || action.busy} onClick={() => attach(null)}>{t('Remove curriculum topic')}</ProductAction>
      </>}
    </section>
    <div className="v-lesson-save">
      <ClassroomDraftStatus draft={draft} copy={t} disabled={action.busy} />
    </div>
    <ProductPanel variant="soft" className="v-lesson-handoff" aria-labelledby="prepare-for-class">
      <h2 id="prepare-for-class">{t('Class assignment')}</h2>
      {options.length > 0 ? <>
        <p className="v-muted">{t('This creates a draft. Students see it when you publish.')}</p>
        <form className="v-lesson-create" onSubmit={openClassDraft}>
          <label className="v-lesson-field">{t('Choose a class')}
            <select className="v-field" value={classId} disabled={action.busy || draft.readOnly} onChange={event => setClassId(event.target.value)}>
              <option value="">{t('Choose a class')}</option>
              {options.map(row => <option key={row.classId} value={row.classId}>{row.name}</option>)}
            </select>
          </label>
          <ProductAction type="submit" variant="primary" disabled={!canCopy || draft.readOnly} busy={action.busy}>
            {t('Create class assignment draft')}
          </ProductAction>
        </form>
        {nextClasses && <ProductAction busy={pages.busy} disabled={action.busy || draft.readOnly} onClick={loadClasses}>{t('Load more classes')}</ProductAction>}
        {!draft.value.instructions.trim() && <p className="v-muted">{t('Add lesson instructions before creating a class assignment.')}</p>}
      </> : <>
        <p className="v-muted">{t('Create a class when you are ready to assign this lesson.')}</p>
        <Link className="v-action-link" to="/dashboard/classes">{t('Create a class')}</Link>
      </>}
      {(action.notice || pages.notice) && <p className="v-notice" role="alert">{t(action.notice || pages.notice)}</p>}
    </ProductPanel>
  </section>;
}
