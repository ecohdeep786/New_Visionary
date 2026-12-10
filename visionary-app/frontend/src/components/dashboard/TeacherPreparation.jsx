import { useCallback, useState } from 'react';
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

const unconfirmed = () => new Error('The saved lesson draft could not be confirmed.');
const denied = error => [400, 401, 403, 404].includes(error?.status);
const validTitle = title => title.trim().length > 0 && title.length <= 180 && !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(title);
const valid = value => validTitle(value.title) && new TextEncoder().encode(value.instructions).length <= 12000 &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(value.instructions) && validWrittenQuestions(value.checks, true);
const normalize = value => ({ title: value.title.trim(), instructions: value.instructions, curriculum: value.curriculum,
  editorPosition: classroomEditorPosition(value.editorPosition), checks: writtenQuestionValues(value.checks) });

function ReadNotice({ query, noun, t }) {
  if (query.isError) return <>
    <p className="v-muted" role="alert">{t(denied(query.error) ? 'This lesson draft is unavailable.' : 'Lesson drafts could not be loaded.')}</p>
    {!denied(query.error) && <ProductAction busy={query.isFetching} onClick={() => query.refetch()}>{t('Retry')}</ProductAction>}
  </>;
  return <p className="v-muted" role="status">{t(noun)}</p>;
}

export default function TeacherPreparation({ scope, classes, client, t, locale }) {
  const { personId, workspaceId } = scope;
  const [params] = useSearchParams();
  const { lesson, after } = preparationSelection(params);
  const navigate = useNavigate();
  const cache = useQueryClient();
  const create = useClassroomCommand();
  const [title, setTitle] = useState('');
  const list = useQuery({ queryKey: preparationListKey(personId, workspaceId, after), retry: false,
    queryFn: ({ signal }) => client.preparations(after, signal) });
  const document = useQuery({ queryKey: preparationKey(personId, workspaceId, lesson), retry: false, enabled: classroomId(lesson),
    queryFn: ({ signal }) => client.preparation(lesson, signal) });
  const refreshList = () => cache.invalidateQueries({ queryKey: preparationListKey(personId, workspaceId).slice(0, -1) });

  function start(event) {
    event.preventDefault();
    if (!validTitle(title)) return;
    create.run(title.trim(), async commandId => {
      const receipt = await client.createPreparation({ title: title.trim(), instructions: '', curriculum: null, editorPosition: null, commandId });
      const saved = await client.preparation(receipt.id);
      if (saved.draft.revision !== receipt.revision || saved.draft.value.title !== title.trim()) throw unconfirmed();
      cache.setQueryData(preparationKey(personId, workspaceId, receipt.id), saved);
      void refreshList();
      setTitle('');
      navigate(preparationLink(receipt.id));
    });
  }

  return <>
    <section className="v-card v-classroom-card" aria-labelledby="preparation-list-title">
      <h2 id="preparation-list-title">{t('Private lesson drafts')}</h2>
      <form className="v-classroom-fields" onSubmit={start}>
        <label>{t('New lesson title')}<input className="v-field" required maxLength={180}
          value={title} disabled={create.busy} onChange={event => setTitle(event.target.value)} /></label>
        <ProductAction variant="primary" type="submit" busy={create.busy} disabled={!validTitle(title)}>{t('Create lesson draft')}</ProductAction>
      </form>
      {create.notice && <p role="alert" className="v-notice">{t(create.notice)}</p>}
      {list.data && !list.isError ? <>
        {list.data.items.length ? <ul aria-label={t('Private lesson drafts')} className="v-classroom-list">
          {list.data.items.map(row => <li key={row.id}>
            <Link className="v-action-link" aria-current={lesson === row.id ? 'page' : undefined}
              to={preparationLink(row.id, after)}>{row.title}</Link>
            <time dateTime={row.updatedAt} className="v-muted">
              {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(row.updatedAt))}
            </time>
          </li>)}
        </ul> : <p className="v-muted">{t('No lesson drafts yet.')}</p>}
        {(after || list.data.nextAfter) && <nav className="v-classroom-actions" aria-label={t('Lesson draft pages')}>
          {after && <ProductAction to={preparationLink(lesson)}>{t('First page')}</ProductAction>}
          {list.data.nextAfter && <ProductAction to={preparationLink(lesson, list.data.nextAfter)}>{t('More lesson drafts')}</ProductAction>}
        </nav>}
      </> : <ReadNotice query={list} noun="Opening lesson drafts…" t={t} />}
    </section>
    {lesson && (document.data && !document.isError
      ? <PreparationEditor key={lesson} record={document.data} client={client} classes={classes} t={t} locale={locale}
          onRead={saved => { cache.setQueryData(preparationKey(personId, workspaceId, lesson), saved); void refreshList(); }} />
      : <section className="v-card v-classroom-card">
          {!classroomId(lesson) ? <p role="alert">{t('This lesson draft is unavailable.')}</p>
            : <ReadNotice query={document} noun="Opening lesson draft…" t={t} />}
        </section>)}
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
    if (!canCopy) return;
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

  return <section className="v-card v-classroom-card" aria-labelledby="lesson-draft-title">
    <h2 id="lesson-draft-title">{t('Lesson draft')}</h2>
    <label>{t('Lesson title')}<input className="v-field" maxLength={180} value={draft.value.title}
      disabled={action.busy} onChange={event => draft.setValue({ ...draft.value, title: event.target.value })} /></label>
    <label htmlFor="preparation-instructions">{t('Lesson instructions')}</label>
    <ClassroomDraftTextarea editor={draft} name="instructions" id="preparation-instructions" maxLength={12000} disabled={action.busy} />
    {!valid(draft.value) && <p role="status">{t('Check the lesson title and length of the instructions.')}</p>}
    <div className="v-classroom-card">
      <h3>{t('Curriculum attachment')}</h3>
      <AssignedCurriculum curriculum={material} t={t} />
      <div className="v-classroom-actions">
        <CurriculumPicker client={client} onAttach={attach} disabled={action.busy} t={t} />
        {draft.value.curriculum && <ProductAction disabled={action.busy} onClick={() => attach(null)}>{t('Remove curriculum topic')}</ProductAction>}
      </div>
    </div>
    <LessonChecksEditor checks={draft.value.checks} disabled={restoring || action.busy || draft.readOnly} locale={locale}
      onChange={checks => draft.setValue(value => ({ ...value, checks }))} />
    <ClassroomDraftStatus draft={draft} copy={t} disabled={action.busy} />
    <form className="v-classroom-fields" onSubmit={openClassDraft}>
      {options.length > 0 ? <label>{t('Choose a class')}<select className="v-field" value={classId} disabled={action.busy}
        onChange={event => setClassId(event.target.value)}>
        <option value="">{t('Choose a class')}</option>
        {options.map(row => <option key={row.classId} value={row.classId}>{row.name}</option>)}
      </select></label> : <p className="v-muted">{t('Create a class when you are ready to assign this lesson.')}</p>}
      {nextClasses && <ProductAction busy={pages.busy} onClick={loadClasses}>{t('Load more classes')}</ProductAction>}
      {options.length > 0 && <ProductAction type="submit" variant="primary" disabled={!canCopy} busy={action.busy}>
        {t('Create class assignment draft')}
      </ProductAction>}
    </form>
    {(action.notice || pages.notice) && <p className="v-notice" role="alert">{t(action.notice || pages.notice)}</p>}
  </section>;
}
