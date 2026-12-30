import WorkRing from '@/components/ui/WorkRing';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import ProductAction from '@/components/ui/ProductAction';
import { AvatarFace } from '@/components/ProfileAvatar';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { WorkspaceWriteContext, workspaceWriteAllowed } from '@/lib/workspaceWrites';
import ClassroomDraftStatus from './ClassroomDraftStatus';
import { useLearnerTextRecovery } from './classroomUpdates';
import TeacherCommentBank from './TeacherCommentBank';
import { AudiencePicker, DeliveryControls, audienceLabel, releaseLabel } from './AssignmentPlan';
import { deliveryIssue, planValues, publicationTime, scheduledRelease, validPlan } from '@/services/assignmentPlan';
import AssignmentMaterials, { MaterialList } from './AssignmentMaterials';
import AssignmentFileAccess from './AssignmentFileAccess';
import { materialValues, validMaterials } from '@/services/assignmentMaterials';
import { liveDocumentReference } from '@/services/classroomLiveDocument';
import { documentCopyText } from '@/lib/classroomDocumentCopyText';
import InstructionEditor, { Instructions } from './AssignmentInstructions';
import ClassroomDraftTextarea from './ClassroomDraftTextarea';
import ClassroomDocumentImport from './ClassroomDocumentImport';
import { useWorkspace } from '@/hooks/useWorkspace';
import ClassroomPracticeEditor, { completePractice, normalizePractice } from './ClassroomPracticeEditor';
import LessonChecksEditor from './LessonChecksEditor';
import { AssignedCurriculum, CurriculumPicker } from './ClassroomCurriculumLibrary';
import { AssignmentDueDate, RubricEditor, RubricScoring, ScoringRubric } from './ClassroomAssessment';
import { classroomCode, classroomEditorPosition, classroomLink, confirmedSubmissionChange } from '@/services/classroomClient';
import { curriculumReference, sameCurriculum } from '@/services/classroomCurriculum';
import { calendarDueDate, completeRubric, confirmedRubric, confirmedRubricScores, currentSubmissionReview, normalizeRubric, normalizeScores } from '@/services/classroomAssessment';
import { validWrittenQuestions, validWrittenResponses, writtenQuestionValues, writtenResponseValues } from '@/services/classroomWrittenQuestions';

const assignmentValues = row => ({ title: row.title, instructions: row.instructions, maxPoints: row.maxPoints,
  practice: normalizePractice(row.practice), curriculum: curriculumReference(row.curriculum?.reference),
  ...(row.plan && { plan: planValues(row.plan) }),
  ...(Array.isArray(row.materials) && { materials: materialValues(row.materials) }),
  dueDate: row.dueDate, rubric: normalizeRubric(row.rubric), checks: writtenQuestionValues(row.checks) });
const answerValues = row => ({ answer: row.answer, step: row.step,
  editorPosition: row.responsePosition ? { questionId: row.responsePosition.questionId, ...classroomEditorPosition(row.responsePosition) }
    : classroomEditorPosition(row.editorPosition),
  responses: writtenResponseValues(row.responses) });
const reviewValues = row => ({ feedback: row.feedback, points: row.points, rubricScores: normalizeScores(row.rubricScores),
  editorPosition: classroomEditorPosition(row.editorPosition) });
const draftState = (row, pick) => {
  if (!row) throw Error('The server draft is unavailable.');
  return { revision: row.revision, value: pick(row) };
};
const eligiblePoints = points => Number.isSafeInteger(points) && points >= 1 && points <= 10000;
const normalizeAssignment = value => ({ ...value, ...(value.plan && { plan: planValues(value.plan) }), title: value.title.trim(), practice: normalizePractice(value.practice),
  rubric: normalizeRubric(value.rubric) });
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
export const classroomStateName = {
  draft: 'Draft', submitted: 'Submitted', returned: 'Returned for revision', graded: 'Graded',
};
export const learnerClassworkStateName = { ...classroomStateName, draft: 'Draft saved', graded: 'Reviewed' };
const stepName = { understand: 'Understand', respond: 'Respond', review: 'Review', revise: 'Revise' };

const responseActions = {
  open: ['close', 'archive'],
  closed: ['reopen', 'archive'],
  archived: ['restore'],
};
const responseChanges = {
  close: { state: 'closed', label: 'Close assignment', question: 'Close this assignment?',
    detail: 'Students cannot submit new answers or revisions until you reopen. You can still review submitted work.' },
  archive: { state: 'archived', label: 'Archive assignment', question: 'Archive this assignment?',
    detail: 'Submissions stop. Only students who submitted work can still see it and their released feedback.' },
  restore: { state: 'closed', label: 'Restore as closed', question: 'Restore this assignment as closed?',
    detail: 'Students can see the assignment again. They cannot submit until you reopen it.' },
  reopen: { state: 'open', label: 'Reopen assignment', question: 'Reopen this assignment?',
    detail: 'Students can submit answers and requested revisions again. Previous submissions and feedback stay saved.' },
};
const responsesPaused = lifecycle => lifecycle != null && (lifecycle.state !== 'open' || !lifecycle.released);

function ResponseNotice({ lifecycle, t }) {
  return <p role="status" className="v-notice">{t(lifecycle.state === 'archived'
    ? 'This assignment is archived. You cannot change or submit answers.'
    : 'Submissions are closed. You cannot change or submit answers until your teacher reopens the assignment.')}</p>;
}

function ResultNotice({ action, t }) {
  return action.notice && <p role="alert" className="v-notice">{t(action.notice)}</p>;
}

// Only move focus for a command from this editor, after the refreshed page
// agrees with its receipt. Background refreshes must not interrupt typing.
function useConfirmedStatus(value, reload) {
  const status = useRef(null);
  const expected = useRef(null);
  useEffect(() => {
    if (expected.current == null || expected.current !== value || !status.current) return;
    expected.current = null;
    status.current.focus({ preventScroll: true });
    status.current.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [value]);
  function refresh(confirmed) {
    expected.current = confirmed;
    reload();
  }
  return [status, refresh];
}

function ConfirmClassroomAction({ label, confirmation, confirmLabel, detail, review = undefined, disabled, busy, onConfirm, variant = 'primary', t }) {
  const prompt = useRef(null);
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const descriptionId = useId();
  return <>
    <ProductAction variant={variant} disabled={disabled} busy={busy} onClick={() => {
      setOpen(true);
      prompt.current?.showModal();
    }}>
      {label}
    </ProductAction>
    <dialog ref={prompt} className="v-card v-classroom-dialog" aria-labelledby={headingId} aria-describedby={descriptionId}
      onClose={() => setOpen(false)}>
      <h2 id={headingId}>{confirmation}</h2>
      <p id={descriptionId}>{detail}</p>
      {open && review}
      <div className="v-classroom-actions">
        <ProductAction autoFocus onClick={() => prompt.current?.close()}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" disabled={disabled || busy} onClick={() => {
          prompt.current?.close();
          void onConfirm();
        }}>{confirmLabel ?? t('Confirm')}</ProductAction>
      </div>
    </dialog>
  </>;
}

export function AssignmentDraftPanel({ scope, assignment, client, locale, t, reload }) {
  const restoring = useIsRestoring();
  const id = assignment.assignmentId;
  const [publicationStatus, refresh] = useConfirmedStatus(assignment.published?.version, reload);
  const [verified, setVerified] = useState(null);
  const [changingResponses, setChangingResponses] = useState(false);
  const instructionsId = useId();
  const [releaseEdit, setReleaseEdit] = useState(null);
  const [storedCurriculum, setStoredCurriculum] = useState(assignment.draft.curriculum ?? null);
  const [pickedCurriculum, setPickedCurriculum] = useState(null);
  const initial = draftState(assignment.draft, assignmentValues);
  const editor = useClassroomDraft(initial, {
    normalize: normalizeAssignment,
    validate: value => Boolean(value.title.trim() && eligiblePoints(value.maxPoints) &&
      (!value.plan || validPlan(value.plan, value.dueDate)) && validMaterials(value.materials ?? []) && calendarDueDate(value.dueDate) && confirmedRubric(normalizeRubric(value.rubric), value.maxPoints, true) &&
      validWrittenQuestions(value.checks, true) && new TextEncoder().encode(JSON.stringify(normalizePractice(value.practice))).length <= 12000),
    write: (value, commandId, expectedRevision) => client.saveAssignment(id, { ...value, commandId, expectedRevision }),
    read: async () => {
      const { draft } = await client.assignment(id);
      setStoredCurriculum(draft.curriculum ?? null);
      return draftState(draft, assignmentValues);
    },
  });
  const action = useClassroomCommand();
  const valid = editor.value.title.trim() && eligiblePoints(editor.value.maxPoints);
  const readyToPublish = completePractice(editor.value.practice);
  const rubricReady = completeRubric(editor.value.rubric, editor.value.maxPoints);
  const questionsReady = validWrittenQuestions(editor.value.checks);
  const material = [storedCurriculum, pickedCurriculum].find(item => sameCurriculum(item?.reference ?? null, editor.value.curriculum));
  const sourceAvailable = !editor.value.curriculum || material?.status === 'ready';
  function attach(next) {
    setPickedCurriculum(next);
    editor.setValue({ ...editor.value, curriculum: next?.reference ?? null });
  }
  async function publish() {
    if (publicationBlocked || schedule || deliveryWarning || editor.unsettled) return;
    setChangingResponses(false);
    const expectedRevision = editor.saved.revision;
    await action.run('publish:' + expectedRevision, async commandId => {
      const receipt = await client.publish(id, { commandId, expectedRevision });
      const stored = await client.assignment(id);
      if (stored.published?.version !== receipt.assignmentVersion || stored.published.draftRevision !== expectedRevision ||
          stored.published.title !== editor.saved.value.title || stored.published.instructions !== editor.saved.value.instructions ||
          stored.published.maxPoints !== editor.saved.value.maxPoints ||
          stored.published.dueDate !== editor.saved.value.dueDate ||
          (editor.saved.value.plan && (stored.published.topic !== editor.saved.value.plan.topic ||
            stored.published.dueTime !== editor.saved.value.plan.dueTime || !same(planValues(stored.draft.plan), editor.saved.value.plan))) ||
          !same(materialValues(stored.published.materials), editor.saved.value.materials ?? []) ||
          !same(normalizeRubric(stored.published.rubric), editor.saved.value.rubric) ||
          !same(writtenQuestionValues(stored.published.checks), editor.saved.value.checks) ||
          !sameCurriculum(stored.published.curriculum?.reference ?? null, editor.saved.value.curriculum)) throw Error();
      refresh(receipt.assignmentVersion);
    });
  }
  const published = assignment.published;
  // Keep the confirmed readback visible while the enclosing class refreshes.
  const lifecycle = verified?.version === published?.version && verified?.revision > assignment.lifecycle?.revision
    ? verified : assignment.lifecycle;
  const [responseStatus, refreshResponses] = useConfirmedStatus(lifecycle?.revision, reload);
  const choices = assignment.role === 'teacher' && published && lifecycle?.released && !assignment.classroom.archived
    ? responseActions[lifecycle.state] : null;
  const publicationBlocked = lifecycle?.state === 'closed' || lifecycle?.state === 'archived';
  const changesBlocked = action.busy || action.readOnly || editor.unsettled || editor.phase === 'conflict' || editor.phase === 'rejected';
  async function changeResponses(change) {
    if (changesBlocked || !choices?.includes(change)) return;
    const expectedVersion = published.version;
    const expectedRevision = lifecycle.revision;
    const confirmed = value => value?.released === true && value.state === responseChanges[change].state &&
      value.revision === expectedRevision + 1;
    setChangingResponses(true);
    await action.run([id, change, expectedVersion, expectedRevision].join(':'), async commandId => {
      const receipt = await client.changeAssignmentLifecycle(id, { commandId, action: change, expectedRevision, expectedVersion });
      if (receipt.assignmentId !== id || receipt.commandId !== commandId || !confirmed(receipt.lifecycle)) throw Error();
      const stored = await client.assignment(id);
      if (stored.role !== 'teacher' || stored.classroom.classId !== assignment.classroom.classId || stored.assignmentId !== id ||
          stored.published?.version !== expectedVersion || !confirmed(stored.lifecycle)) throw Error();
      setVerified({ ...stored.lifecycle, version: expectedVersion });
      refreshResponses(stored.lifecycle.revision);
    });
  }
  const currentVersion = published && !editor.unsettled && published.draftRevision === editor.saved.revision;
  const heading = currentVersion ? t('Edit assignment') : t('Assignment draft');
  const plan = editor.value.plan;
  const updatePlan = patch => editor.setValue(current => ({ ...current, plan: { ...current.plan, ...patch } }));
  // Incomplete local dates are not edits to the saved draft. Discard them
  // when a conflict is resolved by loading the other editor's version.
  const schedule = !published && releaseEdit?.restoration === editor.restoration ? releaseEdit : null;
  const setSchedule = edit => setReleaseEdit(edit && { ...edit, restoration: editor.restoration });
  const deliveryWarning = schedule ? schedule.issue : deliveryIssue(plan, editor.value.dueDate, published);
  const scheduled = scheduledRelease(editor.saved.value.plan, published);
  const originals = editor.saved.value.materials?.filter(item => item.kind === 'file') ?? [];
  const otherMaterials = editor.saved.value.materials?.filter(item => item.kind !== 'file') ?? [];
  const dateChange = dueDate => editor.setValue(current => ({ ...current, dueDate,
    ...(!dueDate && current.plan && { plan: { ...current.plan, dueTime: null } }) }));
  return <section className="v-classroom-card v-class-author" aria-label={heading}>
    <header className="v-classroom-actions v-classroom-between">
      <h2>{heading}</h2>
      {!published && <p className="v-muted">{t('This draft is private until you publish it.')}</p>}
      {published && <div className="v-classroom-actions">
        <p ref={publicationStatus} tabIndex={-1} role="status" className="v-muted">
          {scheduled ? t('Scheduled') + ' · ' + releaseLabel(scheduled, locale) : t('Published version {number}', { number: published.version })}
          {!currentVersion && <> · {t('Unpublished changes')}</>}
        </p>
        <ProductAction to={classroomLink(assignment.classroom.classId, { tab: 'review', filterAssignment: id })}>
          {t('Review submissions')}
        </ProductAction>
      </div>}
    </header>
    {choices && <div className="v-classroom-card">
      <div className="v-classroom-actions">
        <p role="status" ref={responseStatus} tabIndex={-1} className="v-muted">
          {t(lifecycle.state === 'open' ? 'Open for submissions' : lifecycle.state === 'archived' ? 'Archived' : 'Closed')}
        </p>
        {choices.map(change => {
          const { label, question, detail } = responseChanges[change];
          return <ConfirmClassroomAction key={[published.version, lifecycle.revision, change].join(':')}
            label={t(label)} confirmation={t(question)} confirmLabel={t(label)} variant="secondary"
            detail={<><strong className="v-submit-title"><bdi>{published.title}</bdi></strong>
              <span className="v-submit-note">{t(detail)}</span></>}
            disabled={changesBlocked} busy={action.busy} onConfirm={() => changeResponses(change)} t={t} />;
        })}
      </div>
      {publicationBlocked && <p className="v-muted">{t('You can edit the draft. Reopen the assignment before publishing a new version.')}</p>}
      {changingResponses && action.notice && <div className="v-classroom-actions">
        <ResultNotice action={action} t={t} />
        <ProductAction onClick={reload} disabled={action.busy}>{t('Refresh classroom')}</ProductAction>
      </div>}
    </div>}
    <div className="v-assignment-plan">
      <div className="v-assignment-writing">
        <label>{t('Assignment title')}<input className="v-field" maxLength={180} value={editor.value.title} disabled={action.busy} readOnly={editor.readOnly}
          onChange={event => editor.setValue({ ...editor.value, title: event.target.value })} /></label>
        <InstructionEditor locale={locale} id={instructionsId} editor={editor} disabled={action.busy} t={t} />
        {editor.value.materials && <AssignmentMaterials scope={scope} assignmentId={id} editor={editor} disabled={action.busy}
          client={client} classId={assignment.classroom.classId} t={t} />}
        <div className="v-classroom-card">
          <h3>{t('Curriculum attachment')}</h3>
          <AssignedCurriculum compact curriculum={material} t={t} />
          <div className="v-classroom-actions">
            <CurriculumPicker client={client} disabled={action.busy || editor.readOnly} onAttach={attach} t={t} />
            {editor.value.curriculum && <ConfirmClassroomAction variant="secondary" label={t('Remove curriculum topic')}
              confirmation={t('Remove this topic?')} t={t} busy={action.busy} disabled={editor.readOnly}
              detail={<><strong dir="auto">{material?.topic?.title}</strong><span className="v-submit-note">
                {t('This removes the topic from the draft. Published versions keep their material.')}
              </span></>} onConfirm={() => attach(null)} />}
          </div>
        </div>
        <LessonChecksEditor multiline heading="h3" checks={editor.value.checks} disabled={restoring || action.busy || editor.readOnly} locale={locale}
          onChange={checks => editor.setValue(value => ({ ...value, checks }))} />
      </div>
      <section className="v-assignment-criteria" aria-label={t('Assignment settings')}>
        <h3>{t('Assignment settings')}</h3>
        <div className="teaching-review-heading">
          <strong dir="auto">{assignment.classroom.name}</strong>
          {plan ? <AudiencePicker scope={scope} client={client} classroom={assignment.classroom} plan={plan} locked={!!published}
            disabled={action.busy || editor.readOnly} change={updatePlan} t={t} /> :
            <p className="v-muted">{t('All students in this class')}</p>}
        </div>
        <div className="v-classroom-fields">
          <label>{t('Maximum points')}<input className="v-field v-classroom-points" type="number" min={1} max={10000}
            value={editor.value.maxPoints} disabled={action.busy} readOnly={editor.readOnly}
            onChange={event => editor.setValue({ ...editor.value, maxPoints: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
          <label>{t('Due date (optional)')}<input className="v-field" type="date" min="0001-01-01" max="9999-12-31"
            value={editor.value.dueDate ?? ''} disabled={action.busy} readOnly={editor.readOnly}
            onChange={event => dateChange(event.target.value || null)} /></label>
          {editor.value.dueDate && <div className="teaching-section-heading">
            <AssignmentDueDate dueDate={editor.value.dueDate} locale={locale} t={t} />
            <ProductAction variant="quiet" disabled={action.busy || editor.readOnly}
              onClick={() => dateChange(null)}>{t('Clear date')}</ProductAction>
          </div>}
        </div>
        {plan && <DeliveryControls plan={plan} dueDate={editor.value.dueDate} published={published} disabled={action.busy || editor.readOnly}
          schedule={schedule} setSchedule={setSchedule} change={updatePlan} locale={locale} issue={deliveryWarning} t={t} />}
        {!valid && <p role="status">{t('Enter a title and a point total between 1 and 10,000.')}</p>}
        <RubricEditor rubric={editor.value.rubric} maxPoints={editor.value.maxPoints} disabled={action.busy || editor.readOnly} t={t}
          onChange={rubric => editor.setValue({ ...editor.value, rubric })} />
        <ClassroomPracticeEditor questions={editor.value.practice} disabled={action.busy || editor.readOnly} t={t}
          onChange={practice => editor.setValue({ ...editor.value, practice })} />
      </section>
    </div>
    {!editor.canSave && valid && <p role="status">{t('Check the deadline, criterion points and draft text before saving.')}</p>}
    {!readyToPublish && <p className="v-muted">{t('Complete each rehearsal question before publishing.')}</p>}
    {!rubricReady && <p className="v-muted">{t('Name each criterion and match the rubric points to the assignment total.')}</p>}
    {!questionsReady && <p className="v-muted">{t('Finish each written question before publishing.')}</p>}
    {!editor.value.instructions.trim() && <p className="v-muted">{t('Add instructions before publishing.')}</p>}
    <ClassroomDraftStatus draft={editor} copy={t} />
    <ConfirmClassroomAction label={scheduled ? t('Schedule assignment') : t('Publish version')}
      confirmation={scheduled ? t('Schedule assignment?') : t('Publish assignment version?')}
      confirmLabel={scheduled ? t('Schedule') : t('Publish')}
      detail={<>
        <strong className="v-submit-title" dir="auto">{editor.saved.value.title}</strong>
        <bdi>{assignment.classroom.name}</bdi>
        <span className="v-submit-note">{t('{total} points', { total: editor.saved.value.maxPoints })}
          {editor.saved.value.dueDate && <> · <AssignmentDueDate dueTime={editor.saved.value.plan?.dueTime} dueDate={editor.saved.value.dueDate} locale={locale} t={t} /></>}
        </span>
        {otherMaterials.length > 0 && <span className="v-submit-note">
          {t('Attachments')} · {otherMaterials.map(item => item.title).join(', ')}
        </span>}
        {otherMaterials.some(liveDocumentReference) && <span className="v-submit-note">
          {documentCopyText(locale, t)('Assigned adult students using Apps on this computer can read future edits to live attachments.')}
        </span>}
        {originals.length > 0 && <span className="v-submit-note">
          {t('Publishing does not grant access to the original files.')}
        </span>}
        <span className="v-submit-note">{audienceLabel(editor.saved.value.plan, t)}</span>
        <span className="v-submit-note">{scheduled
          ? <>{t('Release date and time')} · <time dateTime={scheduled}>{publicationTime(scheduled, locale)}</time></>
          : t('Release immediately')}</span>
        {plan && !published ? <span className="v-submit-note">{t('The audience and release time will be fixed when you confirm.')}</span> :
          !plan && <span className="v-submit-note">{t('Students in this class will be able to open this version.')}</span>}
      </>}
      review={originals.map(item => <section className="v-confirm-original" key={item.content}>
        <strong dir="auto">{item.title}</strong>
        <AssignmentFileAccess client={client} classId={assignment.classroom.classId} scope={scope}
          recipients={editor.saved.value.plan?.recipients} fileId={item.content} t={t} />
      </section>)}
      busy={action.busy} t={t}
      disabled={publicationBlocked || editor.readOnly || !!deliveryWarning || !!schedule ||
        !valid || !readyToPublish || !rubricReady || !questionsReady || !sourceAvailable || editor.unsettled || editor.phase === 'conflict' ||
        !editor.saved.value.instructions.trim() || published?.draftRevision === editor.saved.revision} onConfirm={publish} />
    {!changingResponses && <ResultNotice action={action} t={t} />}
  </section>;
}

function WorkMark({ mark, t }) {
  if (mark !== 'missing' && mark !== 'excused') return null;
  return <p className="v-work-mark" data-mark={mark}>
    {t(mark === 'excused' ? 'Excused. You do not need to submit this assignment.' :
      'Marked as missing. You can still submit your work.')}
  </p>;
}

export function PublishedClasswork({ student, assignment, client, locale, t, onOpen }) {
  const action = useClassroomCommand();
  const version = assignment.published;
  const paused = responsesPaused(assignment.lifecycle);
  async function begin() {
    if (paused) return;
    await action.run('start', async commandId => {
      const receipt = await client.start(assignment.assignmentId, { commandId });
      const stored = await client.submission(receipt.id);
      if (stored.assignment.assignmentId !== assignment.assignmentId) throw Error();
      onOpen(stored);
    });
  }
  return <section className={student ? 'v-class-brief v-class-handout' : 'v-card v-classroom-card v-classroom-work'}>
    <div className="v-assignment-instructions">
    {!student && <h2>{version.title}</h2>}
    <div className={student ? 'v-class-attributes' : 'v-classroom-meta'}>
      <span className={student ? undefined : 'v-classroom-chip'}>{t('Published version {number}', { number: version.version })}</span>
      <span className={student ? undefined : 'v-classroom-chip'}>{t('{total} points', { total: version.maxPoints })}</span>
      {version.topic && <span dir="auto">{version.topic}</span>}
      <AssignmentDueDate dueTime={version.dueTime} dueDate={version.dueDate} locale={locale} t={t} />
    </div>
    {!paused && <WorkMark mark={assignment.workMark} t={t} />}
    <Instructions text={version.instructions} />
    <MaterialList items={version.materials} assignmentId={assignment.assignmentId} t={t} />
    {version.checks?.length > 0 && <ol>{version.checks.map(check => <li key={check.id} className="break-words">{check.prompt}</li>)}</ol>}
    <ScoringRubric rubric={version.rubric} t={t} />
    <AssignedCurriculum compact={student} curriculum={version.curriculum} t={t} />
    </div>
    <div className="v-assignment-start">
      {student && <h2>{t('Your work')}</h2>}
      {paused ? <ResponseNotice lifecycle={assignment.lifecycle} t={t} /> :
        <ProductAction variant="primary" disabled={action.readOnly} busy={action.busy} onClick={begin}>{t('Open classwork')}</ProductAction>}
      <ResultNotice action={action} t={t} />
    </div>
  </section>;
}

function WrittenAnswers({ checks, responses }) {
  const answers = new Map(responses?.map(row => [row.questionId, row.text]));
  return <dl>{checks.filter(check => answers.has(check.id)).map(check => <div key={check.id} className="v-classroom-field">
    <dt className="break-words">{check.prompt}</dt>
    <dd className="v-classroom-prose">{answers.get(check.id)}</dd>
  </div>)}</dl>;
}

function EarlierWrittenDraft({ first, client, submissionId, t }) {
  const [selected, setSelected] = useState(null);
  const action = useClassroomCommand();
  const draft = selected ?? first;
  function readEarlier() {
    action.run('before:' + draft.assignmentVersion, async () => {
      const { earlierResponseDraft } = await client.submission(submissionId, undefined, draft.assignmentVersion);
      if (!earlierResponseDraft) throw Error('The earlier draft could not be opened.');
      setSelected(earlierResponseDraft);
    });
  }
  return <details className="v-card v-classroom-card">
    <summary>{t('Earlier saved responses')}</summary>
    <p>{t('Published version {number}', { number: draft.assignmentVersion })}</p>
    <WrittenAnswers checks={draft.checks} responses={draft.responses} />
    <div className="v-classroom-actions">
      {draft.hasEarlier && <ProductAction busy={action.busy} disabled={action.readOnly} onClick={readEarlier}>{t('Older saved responses')}</ProductAction>}
      {selected && <ProductAction disabled={action.busy} onClick={() => setSelected(null)}>{t('Most recent earlier responses')}</ProductAction>}
    </div>
    <ResultNotice action={action} t={t} />
  </details>;
}

function LearnerDraft({ student, view, client, t, reload, onStep, onPending, reviseTab, paused }) {
  const restoring = useIsRestoring();
  const { submission, assignment, currentAssignmentVersion } = view;
  const id = submission.submissionId;
  const answerId = useId();
  const { ctx } = useWorkspace();
  const checks = assignment.checks ?? [];
  const editor = useClassroomDraft(draftState(view.draft, answerValues), {
    followSaved: true,
    validate: value => validWrittenResponses(value.responses, checks),
    write: ({ responses, editorPosition, ...value }, commandId, expectedRevision) =>
      client.saveWork(id, { ...value, commandId, expectedRevision, ...(checks.length > 0 && { responses }),
        ...(editorPosition?.questionId ? { responsePosition: editorPosition } : { editorPosition }) }),
    read: async () => draftState((await client.submission(id)).draft, answerValues),
  });
  useLearnerTextRecovery(editor);
  const action = useClassroomCommand();
  const savedStep = editor.saved.value.step;
  useEffect(() => onPending(editor.unsettled), [onPending, editor.unsettled]);
  useEffect(() => {
    if (!editor.unsettled && !editor.readOnly) onStep(savedStep);
  }, [editor.readOnly, editor.unsettled, onStep, savedStep]);
  const versionChanged = submission.state === 'draft' && currentAssignmentVersion !== assignment.version;
  const tabs = submission.state === 'returned' ? ['revise', 'review'] : ['understand', 'respond', 'review'];
  const editable = editor.value.step === 'respond' || editor.value.step === 'revise';
  function insertReviewedAnswer(next, previous) {
    if (editor.readOnly || action.busy || restoring || !editable || checks.length ||
      previous !== editor.value.answer || next.length > 3000 || !next.startsWith(previous)) return false;
    editor.setValue(current => current.answer !== previous ? current : { ...current, answer: next, editorPosition: null });
    requestAnimationFrame(() => {
      const field = document.getElementById(answerId);
      if (field?.value === next) {
        field.focus();
        field.setSelectionRange(next.length, next.length);
      }
    });
    return true;
  }
  const responded = checks.length ? validWrittenResponses(editor.saved.value.responses, checks, true) : Boolean(editor.saved.value.answer.trim());
  async function submit() {
    const expectedRevision = editor.saved.revision;
    await action.run('submit:' + expectedRevision, async commandId => {
      const receipt = await client.submit(id, { commandId, expectedRevision });
      const { item, state } = await confirmedSubmissionChange(client, view, receipt, 'submitted');
      if (item.answer !== (checks.length ? '' : editor.saved.value.answer) ||
          !same(writtenResponseValues(item.responses), editor.saved.value.responses)) throw Error();
      reload(state);
    });
  }
  async function adopt() {
    const expectedRevision = editor.saved.revision;
    await action.run('adopt:' + expectedRevision, async commandId => {
      const receipt = await client.adopt(id, { commandId, expectedRevision });
      const current = await client.submission(id);
      if (current.assignment.version !== receipt.assignmentVersion || current.draft?.answer !== editor.saved.value.answer) throw Error();
      reload();
    });
  }
  function nextStep(event, step) {
    const panel = event.currentTarget.closest('section');
    editor.setValue(current => ({ ...current, step }));
    requestAnimationFrame(() => {
      const field = step !== 'review' && panel?.querySelector('textarea:enabled');
      (field || panel?.querySelector('[aria-pressed="true"]'))?.focus();
    });
  }
  // Keep this editor mounted so an in-progress answer survives a teacher closing the assignment.
  if (paused) return <section className="v-card v-classroom-card" aria-label={t('Your classwork draft')}>
    <h3>{t('Your classwork draft')}</h3>
    {editor.unsettled && <p role="alert">{t('Your changes are unsaved. Copy your answer before leaving.')}</p>}
    {editor.value.answer && <p className="v-classroom-prose" dir="auto">{editor.value.answer}</p>}
    {checks.length > 0 && <WrittenAnswers checks={checks} responses={editor.value.responses} />}
    <ClassroomDraftStatus draft={editor} copy={t} autoSaveOnly />
  </section>;
  return <section className="v-card v-classroom-card v-response-editor" aria-label={t('Your classwork draft')}>
    <h3>{t('Your classwork draft')}</h3>
    {versionChanged && <div className="v-notice">
      <p>{t(checks.length ? 'A newer assignment version is available. Answers to unchanged questions carry forward.' :
        'A newer assignment version is available. Your saved response will carry forward.')}</p>
      <ProductAction busy={action.busy} disabled={editor.readOnly || editor.unsettled || editor.phase === 'conflict'} onClick={adopt}>
        {t('Use latest assignment version')}
      </ProductAction>
    </div>}
    <div className={student ? 'v-class-stages' : 'v-classroom-steps'} role="group" aria-label={t('Classwork step')}>
      {tabs.map(step => <ProductAction key={step} ref={step === 'revise' ? reviseTab : undefined} aria-pressed={editor.value.step === step}
        variant={student ? 'quiet' : undefined} className={student ? undefined : 'v-classroom-step' + (editor.value.step === step ? ' is-active' : '')}
        disabled={action.busy || editor.readOnly}
        onClick={event => step === 'revise' ? nextStep(event, step) : editor.setValue(current => ({ ...current, step }))}>{t(stepName[step])}</ProductAction>)}
    </div>
    {editor.value.step === 'understand' && <>
      {checks.length ? <ol className="v-written-prompts">{checks.map(check =>
        <li key={check.id}>{check.prompt}</li>)}</ol> : <p className="v-muted">{t('Write a response and review it before you submit.')}</p>}
      <ProductAction variant="primary" disabled={action.busy || editor.readOnly}
        onClick={event => nextStep(event, 'respond')}>{t('Write a response')}</ProductAction>
    </>}
    {checks.length > 0 && editor.value.answer && <details className="v-classroom-field">
      <summary>{t('Earlier saved response')}</summary><p className="v-classroom-prose">{editor.value.answer}</p>
    </details>}
    {editable && checks.length > 0 && <fieldset disabled={restoring || action.busy} className="v-classroom-fields">
      <legend>{t('Written responses')}</legend>
      {checks.map(check => <label className="v-classroom-field break-words" key={check.id}>{check.prompt}
        <ClassroomDraftTextarea id={answerId + '-' + check.id} editor={editor} questionId={check.id}
          questions={checks} rows={3} maxLength={5000} />
      </label>)}
    </fieldset>}
    {editable && !checks.length && <div className="v-classroom-field">
      <label htmlFor={answerId}>{t('Your response')}</label>
      <ClassroomDraftTextarea id={answerId} rows={student ? 6 : undefined} editor={editor} name="answer" maxLength={3000} disabled={action.busy} />
      {student && ctx?.role === 'student' && <ClassroomDocumentImport scope={ctx} t={t}
        disabled={restoring || action.busy || editor.readOnly} answer={editor.value.answer} onInsert={insertReviewedAnswer} />}
    </div>}
    {editor.value.step === 'review' && (checks.length ? <WrittenAnswers checks={checks} responses={editor.value.responses} />
      : <p className="v-classroom-prose">{editor.value.answer}</p>)}
    {!editor.canSave && <p role="status">{t('Shorten your written responses to save them together.')}</p>}
    <ClassroomDraftStatus draft={editor} copy={t} />
    {editable && <ProductAction variant="primary" disabled={action.busy || editor.readOnly}
      onClick={event => nextStep(event, 'review')}>{t('Review response')}</ProductAction>}
    {editor.value.step === 'review' && !responded && !editor.unsettled &&
      <p role="status" className="v-muted">{t(checks.length ? 'Write and save a response to each written question.' : 'Write a response before you submit.')}</p>}
    {editor.value.step === 'review' && <ConfirmClassroomAction
      label={t(submission.state === 'returned' ? 'Submit revision' : 'Submit response')}
      confirmation={t('Submit this response?')} detail={<>
        <strong className="v-submit-title"><bdi>{assignment.title}</bdi></strong>
        <bdi>{view.classroom.name}</bdi>
        <span className="v-submit-note">{t('Your teacher will see the saved response as a new submission.')}</span>
      </>}
      busy={action.busy} t={t}
      disabled={editor.readOnly || editor.unsettled || editor.phase === 'conflict' || versionChanged || !responded}
      onConfirm={submit} />}
    <ResultNotice action={action} t={t} />
  </section>;
}

function TeacherDraft({ view, client, t, reload, onPending, onAccessDenied }) {
  const { submission, assignment, reviewDraft } = view;
  const id = submission.submissionId;
  const feedbackId = useId();
  const submissionRevision = submission.revision;
  const rubric = assignment.rubric;
  // A review command can detect removal before the next access check.
  // Leave revision conflicts and temporary failures to the editor.
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  function reviewFailed(error) {
    if (active.current && [401, 403, 404, 410].includes(error?.status)) onAccessDenied?.(error);
    throw error;
  }
  const editor = useClassroomDraft(draftState(reviewDraft, reviewValues), {
    followSaved: true,
    validate: value => confirmedRubricScores(value.rubricScores, rubric) &&
      (value.points === null || Number.isSafeInteger(value.points) && value.points >= 0 && value.points <= assignment.maxPoints),
    write: (value, commandId, expectedRevision) => client.saveReview(id, { ...value, commandId, expectedRevision, submissionRevision }).catch(reviewFailed),
    read: async () => draftState((await client.submission(id).catch(reviewFailed)).reviewDraft, reviewValues),
  });
  useEffect(() => onPending(editor.unsettled), [onPending, editor.unsettled]);
  const action = useClassroomCommand();
  const savedScores = editor.saved.value.rubricScores;
  const gradePoints = rubric.length ? savedScores.length === rubric.length
    ? savedScores.reduce((total, score) => total + score.points, 0) : null
    : editor.saved.value.points;
  async function release(decision) {
    const expectedRevision = editor.saved.revision;
    await action.run(decision + ':' + expectedRevision, async commandId => {
      const command = { commandId, expectedRevision, submissionRevision };
      const receipt = await (decision === 'returned' ? client.returnWork(id, command) : client.finalize(id, command)).catch(reviewFailed);
      const { item, state } = await confirmedSubmissionChange(client, view, receipt, decision).catch(reviewFailed);
      const check = item.review;
      if (check?.feedback !== editor.saved.value.feedback ||
          check.points !== (decision === 'graded' ? gradePoints : null) ||
          !same(normalizeScores(check.rubricScores), decision === 'graded' ? savedScores : [])) throw Error();
      reload(state);
    });
  }
  const blocked = editor.readOnly || editor.unsettled || editor.phase === 'conflict' || !editor.saved.revision;
  const preview = editor.saved.value.feedback.trim() && <span className="teaching-feedback-preview" dir="auto">
    {editor.saved.value.feedback}
  </span>;
  return <section className="v-classroom-card v-review-writing" aria-label={t('Teacher review draft')}>
    <div className="teaching-review-heading">
      <h3>{t('Teacher review draft')}</h3>
      <p className="v-muted" id={feedbackId + '-privacy'}>{t('Only you can see this draft. Returning work shares feedback without a grade.')}</p>
    </div>
    {rubric.length > 0 && <RubricScoring rubric={rubric} scores={editor.value.rubricScores} disabled={action.busy || editor.readOnly} t={t}
      onChange={rubricScores => editor.setValue({ ...editor.value, rubricScores })} />}
    <div className="v-classroom-field">
      <div className="teaching-section-heading">
        <label htmlFor={feedbackId}>{t('Feedback')}</label>
        {view.commentBankAvailable && <TeacherCommentBank editor={editor} feedbackId={feedbackId}
          client={client} t={t} disabled={action.busy} />}
      </div>
      <ClassroomDraftTextarea id={feedbackId} editor={editor} name="feedback" maxLength={1500}
        describedBy={feedbackId + '-privacy'} disabled={action.busy} />
    </div>
    {!rubric.length && <div className="v-classroom-field">
      <label htmlFor={feedbackId + '-points'}>{t('Points')}</label>
      <div className="v-classroom-actions">
        <input id={feedbackId + '-points'} aria-describedby={feedbackId + '-limit'} className="v-field v-classroom-points" type="number" min={0} max={assignment.maxPoints} step={1}
        value={editor.value.points ?? ''} disabled={action.busy} readOnly={editor.readOnly}
        onChange={event => editor.setValue({ ...editor.value, points: event.target.value === '' ? null : Number(event.target.value) })} />
        <span id={feedbackId + '-limit'} className="v-muted">{t('Out of {total}', { total: assignment.maxPoints })}</span>
      </div>
    </div>}
    {!editor.canSave && <p role="status">{t('Enter whole scores within each point limit.')}</p>}
    <ClassroomDraftStatus draft={editor} copy={t} />
    <div className="v-classroom-actions">
      <ConfirmClassroomAction variant="secondary" label={t('Return for revision')} confirmation={t('Return for revision?')}
        detail={<>
          <strong className="v-submit-title"><bdi>{assignment.title}</bdi></strong>
          <span className="v-submit-note">{t(responsesPaused(view.lifecycle)
            ? '{name} will see your feedback. They cannot submit a revision until you reopen the assignment.'
            : '{name} will see your feedback and can submit a revision.', { name: view.learnerName })}</span>
          {preview}
        </>}
        disabled={blocked || !editor.saved.value.feedback.trim()} busy={action.busy} onConfirm={() => release('returned')} t={t} />
      <ConfirmClassroomAction label={t('Release grade')} confirmation={t('Release this grade?')}
        detail={<>
          <strong className="v-submit-title"><bdi>{assignment.title}</bdi></strong>
          <span className="v-submit-note">{t('{name} will see your feedback and {points} of {total} points.', {
            name: view.learnerName, points: gradePoints, total: assignment.maxPoints,
          })}</span>
          {preview}
        </>}
        disabled={blocked || gradePoints === null} busy={action.busy} onConfirm={() => release('graded')} t={t} />
    </div>
    <ResultNotice action={action} t={t} />
  </section>;
}

export function ReleasedFeedback({ review, current = false, t }) {
  const Heading = current ? 'h2' : 'h5';
  return <div className="v-classroom-feedback">
    <Heading>{t('Teacher feedback')}</Heading>
    {review.feedback && <p className="v-classroom-prose" dir="auto">{review.feedback}</p>}
    {review.points !== null && <p className="v-classroom-feedback-score">
      <WorkRing value={review.points} total={review.maxPoints} />
      {t('{points} of {total} points', { points: review.points, total: review.maxPoints })}
    </p>}
    {review.rubricScores.length > 0 && <dl className="v-classroom-score-results">
      {review.rubricScores.map(score => <div key={score.criterionId}>
        <dt>{score.label}</dt><dd>{t('{points} of {total} points', { points: score.points, total: score.maxPoints })}</dd>
      </div>)}
    </dl>}
  </div>;
}

export function SubmittedWork({ item, assignment, t, showReview = true }) {
  return <>
    {item.responses ? <WrittenAnswers checks={assignment.checks} responses={item.responses} /> : <p className="v-classroom-prose">{item.answer}</p>}
    {showReview && item.review && <ReleasedFeedback review={item.review} t={t} />}
  </>;
}

function submissionDraftKey(view) {
  const { role, submission, assignment } = view;
  const draft = role === 'learner' ? view.draft : view.reviewDraft;
  return draft ? JSON.stringify([submission.state, submission.revision, assignment.version]) : null;
}

function useEarlierSubmissions(view, client, reload, onAccessDenied) {
  const { uid, workspaceId, role, classroom, assignment, submission, history, historyBeforeRevision } = view;
  const scope = JSON.stringify([uid, workspaceId, role, classroom.classId, assignment.assignmentId, assignment.version,
    view.currentAssignmentVersion, view.lifecycle?.revision, submission.submissionId, submission.state, submission.revision, historyBeforeRevision]);
  const [saved, setSaved] = useState(null);
  const [blocked, setBlocked] = useState(null);
  const pending = useRef(null);
  const heading = useRef(null);
  const action = useRef(null);
  if (saved && saved.scope !== scope) setSaved(null);
  const page = saved?.scope === scope ? saved : { scope, rows: [], before: historyBeforeRevision };

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [scope]);
  // A class status update can copy the view without rechecking the submission.
  // Only a fresh history read can restore rows hidden after a denial.
  useEffect(() => { setBlocked(null); }, [history]);
  useEffect(() => {
    if (!page.first && !page.failed) return;
    const node = page.failed ? action.current : heading.current;
    if (!node?.closest('details')?.open) return;
    const doc = node.ownerDocument;
    if (doc.activeElement === doc.body || doc.activeElement === action.current) node.focus();
  }, [page.first, page.failed]);

  async function load() {
    if (pending.current || !page.before || blocked) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaved({ scope, rows: page.rows, before: page.before, busy: true });
    try {
      const result = await client.submissionHistory(view, page.before, controller.signal);
      if (controller.signal.aborted) return;
      setSaved({ scope, rows: [...page.rows, ...result.history], before: result.historyBeforeRevision,
        first: result.history[0].revision });
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([401, 403, 404, 409, 410].includes(error?.status)) {
        if (error.status !== 409 && onAccessDenied) onAccessDenied(error);
        else reload();
        setSaved(null);
        setBlocked(error.status);
      } else {
        setSaved({ scope, rows: page.rows, before: page.before, failed: true });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }
  return { ...page, blocked, heading, action, load };
}

export function ClassroomSubmissionPanel({ student, view, client, locale, t, reload, onStep, onAccessDenied }) {
  const { submission, assignment, history, role } = view;
  const earlier = useEarlierSubmissions(view, client, reload, onAccessDenied);
  const paused = role === 'learner' && responsesPaused(view.lifecycle);
  const [submissionStatus, refresh] = useConfirmedStatus(submission.state, reload);
  const latestReview = !earlier.blocked && student && currentSubmissionReview(submission, history);
  const reviseTab = useRef(null);
  const studyLink = role === 'learner' && classroomLink(view.classroom.classId, {
    assignment: assignment.assignmentId, submission: submission.submissionId, step: 'study',
  });
  const sharedBrief = student || role === 'teacher';
  const writeStatus = useContext(WorkspaceWriteContext);
  const [draftView, setDraftView] = useState(view);
  const [draftPending, setDraftPending] = useState(false);
  const originalKey = submissionDraftKey(draftView);
  const currentKey = submissionDraftKey(view);
  const replaced = draftPending && originalKey !== null && originalKey !== currentKey;
  if (!replaced && draftView !== view) setDraftView(view);
  const editing = replaced ? draftView : view;
  const editorKey = replaced ? originalKey : currentKey;
  const historyNotice = earlier.blocked && <div className="v-notice v-classroom-card">
    <p role="alert">{t(earlier.blocked === 409 ? 'The classroom record changed. Refresh and try again.' : 'This assignment is unavailable.')}</p>
    <ProductAction variant="quiet" onClick={reload}>{t('Refresh classroom')}</ProductAction>
  </div>;
  if (historyNotice && (earlier.blocked !== 409 || !draftPending)) return historyNotice;
  // The original Classroom contract required an active join code and had no archive flag.
  const activeClass = view.classroom.archived === false ||
    (view.classroom.archived === undefined && view.classroom.codeRevision === undefined && classroomCode(view.classroom.joinCode));
  const followUp = role === 'teacher' && !student && activeClass &&
    !view.reviewDraft && !replaced && workspaceWriteAllowed(writeStatus) &&
    view.currentAssignmentVersion === assignment.version && history[0]?.assignmentVersion === assignment.version &&
    currentSubmissionReview(submission, history)?.decision === 'graded';
  return <section className={student ? 'v-classroom-card v-learner-work' : 'v-classroom-card'} aria-label={t('Classwork')}>
    <header className={sharedBrief ? 'v-class-brief' : 'v-card v-classroom-card v-classroom-work'}>
      {role === 'teacher' ? <h2 className="sr-only">{t('Classwork')}</h2> : !student && <h2>{assignment.title}</h2>}
      <div className={sharedBrief ? 'v-class-attributes' : 'v-classroom-meta'}>
        <span ref={submissionStatus} tabIndex={-1} role="status" className={`v-classroom-state is-${submission.state}`}>
          {t((role === 'learner' ? learnerClassworkStateName : classroomStateName)[submission.state])}
        </span>
        <span className={sharedBrief ? undefined : 'v-classroom-chip'}>{t('Published version {number}', { number: assignment.version })}</span>
        {student && latestReview?.points == null && assignment.maxPoints != null && <span>{t('{total} points', { total: assignment.maxPoints })}</span>}
        {assignment.topic && <span dir="auto">{assignment.topic}</span>}
        <AssignmentDueDate dueTime={assignment.dueTime} dueDate={assignment.dueDate} locale={locale} t={t} />
        {!student && view.learnerName && <span className={sharedBrief ? 'v-class-person' : 'v-classroom-chip v-classroom-chip-person'}>
          <span className="v-classroom-avatar v-classroom-avatar-xs" aria-hidden="true">
            <AvatarFace name={view.learnerName} photo={view.learnerPhoto} />
          </span>
          {view.learnerName}
        </span>}
      </div>
      {paused && <ResponseNotice lifecycle={view.lifecycle} t={t} />}
      {latestReview && <ReleasedFeedback review={latestReview} current t={t} />}
      {role === 'learner' && latestReview && <div className="v-classroom-actions">
        {latestReview.decision === 'returned' ? <>
          {!paused && view.draft && !replaced && <ProductAction variant="primary" disabled={!workspaceWriteAllowed(writeStatus)}
            onClick={() => reviseTab.current?.click()}>{t('Revise answer')}</ProductAction>}
          <ProductAction variant="quiet" to={studyLink}>{t('Private study')}</ProductAction>
        </> : <ProductAction variant="primary" to={studyLink} state={{ practiceFeedback: true }}>
          {t('Review my work')}
        </ProductAction>}
      </div>}
      {!paused && <WorkMark mark={view.workMark} t={t} />}
      <Instructions text={assignment.instructions} />
      <MaterialList items={assignment.materials} assignmentId={assignment.assignmentId} t={t} />
      <AssignedCurriculum compact={sharedBrief} curriculum={assignment.curriculum} t={t} />
      {role === 'learner' && <ScoringRubric rubric={assignment.rubric} t={t} />}
      {role === 'learner' && !latestReview && <ProductAction variant="quiet" to={studyLink}>{t('Private study')}</ProductAction>}
    </header>
    <div className="v-classroom-submission-layout">
      {historyNotice || (history.length > 0 && <section className={role === 'teacher' ? 'v-classroom-card v-review-response' : 'v-card v-classroom-card'} aria-label={t('Submission history')}>
        <h3 className={role === 'teacher' && history.length === 1 ? 'sr-only' : undefined}>{t('Submission history')}</h3>
        <h4>{t('Submission {number}', { number: history[0].revision })}</h4>
        <SubmittedWork item={history[0]} assignment={assignment} showReview={!latestReview} t={t} />
        {followUp && <div className="v-classroom-actions">
          <ProductAction variant="quiet" to={classroomLink(view.classroom.classId, { tab: 'overview' }) + '#new-assignment'}
            state={{ followUp: true }}>{t('Create follow-up')}</ProductAction>
        </div>}
        {history.length > 1 && <details key={earlier.scope} className="v-details">
          <summary>{view.historyBeforeRevision || history.length === submission.revision
            ? t('Earlier submissions ({count})', { count: submission.revision - 1 }) : t('Earlier submissions')}</summary>
          {[...history.slice(1), ...earlier.rows].map(item => <article className="v-classroom-history" key={item.revision}>
            <h4 ref={item.revision === earlier.first ? earlier.heading : undefined} tabIndex={-1}>{t('Submission {number}', { number: item.revision })}</h4>
            <SubmittedWork item={item} assignment={assignment} t={t} />
          </article>)}
          {earlier.failed && <p role="alert" className="v-notice">{t('Could not load older submissions. Try again.')}</p>}
          {earlier.before && <ProductAction ref={earlier.action} variant="quiet" busy={earlier.busy} onClick={earlier.load}>
            {t(earlier.busy ? 'Loading older submissions…' : 'Show older submissions')}
          </ProductAction>}
        </details>}
      </section>)}
      {!historyNotice && view.earlierResponseDraft && <EarlierWrittenDraft key={`${submission.submissionId}:${assignment.version}`} first={view.earlierResponseDraft}
        client={client} submissionId={submission.submissionId} t={t} />}
      {replaced && <div className="v-notice v-classroom-card">
        <p role="alert">{t('This classwork changed. You can copy your draft before opening the current work.')}</p>
        <ProductAction onClick={() => setDraftPending(false)}>{t('Open current work')}</ProductAction>
      </div>}
      <WorkspaceWriteContext.Provider value={replaced || paused ? 'replaced' : writeStatus}>
        {role === 'learner' && editing.draft && <LearnerDraft student={student} key={editorKey} view={editing} client={client} t={t} reviseTab={reviseTab}
          reload={refresh} onStep={onStep} onPending={setDraftPending} paused={paused} />}
        {role === 'teacher' && editing.reviewDraft && <TeacherDraft key={editorKey} view={editing} client={client} t={t}
          reload={refresh} onPending={setDraftPending} onAccessDenied={onAccessDenied} />}
      </WorkspaceWriteContext.Provider>
    </div>
  </section>;
}
