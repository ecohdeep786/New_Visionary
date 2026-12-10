import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import ClassroomDraftStatus from './ClassroomDraftStatus';
import ClassroomDraftTextarea from './ClassroomDraftTextarea';
import ClassroomPracticeEditor, { completePractice, normalizePractice } from './ClassroomPracticeEditor';
import LessonChecksEditor from './LessonChecksEditor';
import { AssignedCurriculum, CurriculumPicker } from './ClassroomCurriculumLibrary';
import { AssignmentDueDate, RubricEditor, RubricScoring, ScoringRubric } from './ClassroomAssessment';
import { classroomEditorPosition, classroomLink } from '@/services/classroomClient';
import { curriculumReference, sameCurriculum } from '@/services/classroomCurriculum';
import { calendarDueDate, completeRubric, confirmedRubric, confirmedRubricScores, normalizeRubric, normalizeScores } from '@/services/classroomAssessment';
import { validWrittenQuestions, validWrittenResponses, writtenQuestionValues, writtenResponseValues } from '@/services/classroomWrittenQuestions';

const assignmentValues = row => ({ title: row.title, instructions: row.instructions, maxPoints: row.maxPoints,
  practice: normalizePractice(row.practice), curriculum: curriculumReference(row.curriculum?.reference),
  dueDate: row.dueDate, rubric: normalizeRubric(row.rubric), checks: writtenQuestionValues(row.checks) });
const answerValues = row => ({ answer: row.answer, step: row.step, editorPosition: classroomEditorPosition(row.editorPosition),
  responses: writtenResponseValues(row.responses) });
const reviewValues = row => ({ feedback: row.feedback, points: row.points, rubricScores: normalizeScores(row.rubricScores),
  editorPosition: classroomEditorPosition(row.editorPosition) });
const draftState = (row, pick) => {
  if (!row) throw Error('The server draft is unavailable.');
  return { revision: row.revision, value: pick(row) };
};
const eligiblePoints = points => Number.isSafeInteger(points) && points >= 1 && points <= 10000;
const normalizeAssignment = value => ({ ...value, title: value.title.trim(), practice: normalizePractice(value.practice),
  rubric: normalizeRubric(value.rubric) });
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
export const classroomStateName = {
  draft: 'Draft', submitted: 'Submitted', returned: 'Returned for revision', graded: 'Graded',
};
export const learnerClassworkStateName = { ...classroomStateName, draft: 'Draft saved', graded: 'Reviewed' };
const stepName = { understand: 'Understand', respond: 'Respond', review: 'Review', revise: 'Revise' };

function ResultNotice({ action, t }) {
  return action.notice && <p role="alert" className="v-notice">{t(action.notice)}</p>;
}

function ConfirmClassroomAction({ label, confirmation, detail, disabled, busy, onConfirm, t }) {
  const prompt = useRef(null);
  const headingId = useId();
  const descriptionId = useId();
  return <>
    <ProductAction variant="primary" disabled={disabled} busy={busy} onClick={() => prompt.current?.showModal()}>
      {label}
    </ProductAction>
    <dialog ref={prompt} className="v-card v-classroom-dialog" aria-labelledby={headingId} aria-describedby={descriptionId}>
      <h2 id={headingId}>{confirmation}</h2>
      <p id={descriptionId}>{detail}</p>
      <div className="v-classroom-actions">
        <ProductAction autoFocus onClick={() => prompt.current?.close()}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" disabled={disabled || busy} onClick={() => {
          prompt.current?.close();
          void onConfirm();
        }}>{t('Confirm')}</ProductAction>
      </div>
    </dialog>
  </>;
}

export function AssignmentDraftPanel({ assignment, client, locale, t, reload }) {
  const restoring = useIsRestoring();
  const id = assignment.assignmentId;
  const instructionsId = useId();
  const [storedCurriculum, setStoredCurriculum] = useState(assignment.draft.curriculum ?? null);
  const [pickedCurriculum, setPickedCurriculum] = useState(null);
  const initial = draftState(assignment.draft, assignmentValues);
  const editor = useClassroomDraft(initial, {
    normalize: normalizeAssignment,
    validate: value => Boolean(value.title.trim() && eligiblePoints(value.maxPoints) &&
      calendarDueDate(value.dueDate) && confirmedRubric(normalizeRubric(value.rubric), value.maxPoints, true) &&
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
    const expectedRevision = editor.saved.revision;
    await action.run('publish:' + expectedRevision, async commandId => {
      const receipt = await client.publish(id, { commandId, expectedRevision });
      const stored = await client.assignment(id);
      if (stored.published?.version !== receipt.assignmentVersion || stored.published.draftRevision !== expectedRevision ||
          stored.published.dueDate !== editor.saved.value.dueDate ||
          !same(normalizeRubric(stored.published.rubric), editor.saved.value.rubric) ||
          !same(writtenQuestionValues(stored.published.checks), editor.saved.value.checks) ||
          !sameCurriculum(stored.published.curriculum?.reference ?? null, editor.saved.value.curriculum)) throw Error();
      reload();
    });
  }
  const published = assignment.published;
  return <section className="v-card v-classroom-card" aria-label={t('Assignment draft')}>
    <header className="v-classroom-actions v-classroom-between">
      <h2>{t('Assignment draft')}</h2>
      {published && <div className="v-classroom-actions">
        <p role="status">{t('Published version {number}', { number: published.version })}</p>
        <ProductAction to={classroomLink(assignment.classroom.classId, { tab: 'review', filterAssignment: id })}>
          {t('Review submissions')}
        </ProductAction>
      </div>}
    </header>
    <label>{t('Assignment title')}<input className="v-field" maxLength={180} value={editor.value.title} disabled={action.busy} readOnly={editor.readOnly}
      onChange={event => editor.setValue({ ...editor.value, title: event.target.value })} /></label>
    <div className="v-classroom-field">
      <label htmlFor={instructionsId}>{t('Instructions')}</label>
      <textarea id={instructionsId} className="v-field v-classroom-text" maxLength={3000} value={editor.value.instructions}
        disabled={action.busy} readOnly={editor.readOnly} onChange={event => editor.setValue({ ...editor.value, instructions: event.target.value })} />
    </div>
    <div className="v-classroom-fields">
      <label>{t('Maximum points')}<input className="v-field v-classroom-points" type="number" min={1} max={10000}
        value={editor.value.maxPoints} disabled={action.busy} readOnly={editor.readOnly}
        onChange={event => editor.setValue({ ...editor.value, maxPoints: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
      <label>{t('Due date (optional)')}<input className="v-field" type="date" min="0001-01-01" max="9999-12-31"
        value={editor.value.dueDate ?? ''} disabled={action.busy} readOnly={editor.readOnly}
        onChange={event => editor.setValue({ ...editor.value, dueDate: event.target.value || null })} /></label>
    </div>
    {!valid && <p role="status">{t('Enter a title and a point total between 1 and 10,000.')}</p>}
    <div className="v-classroom-card">
      <h3>{t('Curriculum attachment')}</h3>
      <AssignedCurriculum curriculum={material} t={t} />
      <div className="v-classroom-actions">
        <CurriculumPicker client={client} disabled={action.busy || editor.readOnly} onAttach={attach} t={t} />
        {editor.value.curriculum && <ProductAction disabled={action.busy || editor.readOnly} onClick={() => attach(null)}>
          {t('Remove curriculum topic')}
        </ProductAction>}
      </div>
    </div>
    <RubricEditor rubric={editor.value.rubric} maxPoints={editor.value.maxPoints} disabled={action.busy || editor.readOnly} t={t}
      onChange={rubric => editor.setValue({ ...editor.value, rubric })} />
    <LessonChecksEditor checks={editor.value.checks} disabled={restoring || action.busy || editor.readOnly} locale={locale}
      onChange={checks => editor.setValue(value => ({ ...value, checks }))} />
    <ClassroomPracticeEditor questions={editor.value.practice} disabled={action.busy || editor.readOnly} t={t}
      onChange={practice => editor.setValue({ ...editor.value, practice })} />
    {!editor.canSave && valid && <p role="status">{t('Check the deadline, criterion points and draft text before saving.')}</p>}
    {!readyToPublish && <p className="v-muted">{t('Complete each rehearsal question before publishing.')}</p>}
    {!rubricReady && <p className="v-muted">{t('Name each criterion and match the rubric points to the assignment total.')}</p>}
    {!questionsReady && <p className="v-muted">{t('Finish each written question before publishing.')}</p>}
    <ClassroomDraftStatus draft={editor} copy={t} />
    <ConfirmClassroomAction label={t('Publish version')} confirmation={t('Publish assignment version?')}
      detail={t('Learners in this class will be able to open this version.')}
      busy={action.busy} t={t}
      disabled={editor.readOnly || !valid || !readyToPublish || !rubricReady || !questionsReady || !sourceAvailable || editor.unsettled || editor.phase === 'conflict' ||
        !editor.saved.value.instructions.trim() || published?.draftRevision === editor.saved.revision} onConfirm={publish} />
    <ResultNotice action={action} t={t} />
  </section>;
}

export function PublishedClasswork({ assignment, client, locale, t, onOpen }) {
  const action = useClassroomCommand();
  const version = assignment.published;
  async function begin() {
    await action.run('start', async commandId => {
      const receipt = await client.start(assignment.assignmentId, { commandId });
      const stored = await client.submission(receipt.id);
      if (stored.assignment.assignmentId !== assignment.assignmentId) throw Error();
      onOpen(stored);
    });
  }
  return <section className="v-card v-classroom-card">
    <h2>{version.title}</h2>
    <p className="v-muted">{t('Published version {number}', { number: version.version })} ·{' '}
      {t('{total} points', { total: version.maxPoints })}</p>
    <AssignmentDueDate dueDate={version.dueDate} locale={locale} t={t} />
    <p className="v-classroom-prose">{version.instructions}</p>
    {version.checks?.length > 0 && <ol>{version.checks.map(check => <li key={check.id} className="break-words">{check.prompt}</li>)}</ol>}
    <ScoringRubric rubric={version.rubric} t={t} />
    <AssignedCurriculum curriculum={version.curriculum} t={t} />
    <ProductAction variant="primary" disabled={action.readOnly} busy={action.busy} onClick={begin}>{t('Open classwork')}</ProductAction>
    <ResultNotice action={action} t={t} />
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

function LearnerDraft({ view, client, t, reload, onStep, onPending }) {
  const restoring = useIsRestoring();
  const { submission, assignment, currentAssignmentVersion } = view;
  const id = submission.submissionId;
  const answerId = useId();
  const checks = assignment.checks ?? [];
  const editor = useClassroomDraft(draftState(view.draft, answerValues), {
    followSaved: true,
    validate: value => validWrittenResponses(value.responses, checks),
    write: ({ responses, ...value }, commandId, expectedRevision) =>
      client.saveWork(id, { ...value, commandId, expectedRevision, ...(checks.length > 0 && { responses }) }),
    read: async () => draftState((await client.submission(id)).draft, answerValues),
  });
  const action = useClassroomCommand();
  const savedStep = editor.saved.value.step;
  useEffect(() => onPending(editor.unsettled), [onPending, editor.unsettled]);
  useEffect(() => {
    if (!editor.unsettled && !editor.readOnly) onStep(savedStep);
  }, [editor.readOnly, editor.unsettled, onStep, savedStep]);
  const versionChanged = submission.state === 'draft' && currentAssignmentVersion !== assignment.version;
  const tabs = submission.state === 'returned' ? ['revise', 'review'] : ['understand', 'respond', 'review'];
  const editable = editor.value.step === 'respond' || editor.value.step === 'revise';
  const responded = checks.length ? validWrittenResponses(editor.saved.value.responses, checks, true) : Boolean(editor.saved.value.answer.trim());
  const answers = new Map(editor.value.responses.map(row => [row.questionId, row.text]));
  function changeResponse(questionId, text) {
    editor.setValue(value => {
      const updated = new Map(value.responses.map(row => [row.questionId, row.text]));
      if (text) updated.set(questionId, text);
      else updated.delete(questionId);
      const responses = checks.filter(check => updated.has(check.id)).map(check => ({ questionId: check.id, text: updated.get(check.id) }));
      return { ...value, responses };
    });
  }
  async function submit() {
    const expectedRevision = editor.saved.revision;
    await action.run('submit:' + expectedRevision, async commandId => {
      const receipt = await client.submit(id, { commandId, expectedRevision });
      const current = await client.submission(id);
      if (current.submission.state !== 'submitted' || current.submission.revision !== receipt.revision ||
          current.history[0]?.answer !== (checks.length ? '' : editor.saved.value.answer) ||
          !same(writtenResponseValues(current.history[0]?.responses), editor.saved.value.responses) ||
          current.history[0]?.assignmentVersion !== assignment.version) throw Error();
      reload();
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
  return <section className="v-card v-classroom-card" aria-label={t('Your classwork draft')}>
    <h3>{t('Your classwork draft')}</h3>
    {versionChanged && <div className="v-notice">
      <p>{t(checks.length ? 'A newer assignment version is available. Answers to unchanged questions carry forward.' :
        'A newer assignment version is available. Your saved response will carry forward.')}</p>
      <ProductAction busy={action.busy} disabled={editor.readOnly || editor.unsettled || editor.phase === 'conflict'} onClick={adopt}>
        {t('Use latest assignment version')}
      </ProductAction>
    </div>}
    <div className="v-classroom-actions" aria-label={t('Classwork step')}>
      {tabs.map(step => <ProductAction key={step} aria-pressed={editor.value.step === step}
        variant={editor.value.step === step ? 'primary' : 'secondary'} disabled={action.busy || editor.readOnly}
        onClick={() => editor.setValue({ ...editor.value, step })}>{t(stepName[step])}</ProductAction>)}
    </div>
    {checks.length > 0 && editor.value.answer && <details className="v-classroom-field">
      <summary>{t('Earlier saved response')}</summary><p className="v-classroom-prose">{editor.value.answer}</p>
    </details>}
    {editable && checks.length > 0 && <fieldset disabled={restoring || action.busy || editor.readOnly} className="v-classroom-fields">
      <legend>{t('Written responses')}</legend>
      {checks.map(check => <label className="v-classroom-field break-words" key={check.id}>{check.prompt}
        <textarea className="v-field v-classroom-text" rows={3} maxLength={5000} value={answers.get(check.id) ?? ''}
          onChange={event => changeResponse(check.id, event.target.value)} />
      </label>)}
    </fieldset>}
    {editable && !checks.length && <div className="v-classroom-field">
      <label htmlFor={answerId}>{t('Your response')}</label>
      <ClassroomDraftTextarea id={answerId} editor={editor} name="answer" maxLength={3000} disabled={action.busy} />
    </div>}
    {editor.value.step === 'review' && (checks.length ? <WrittenAnswers checks={checks} responses={editor.value.responses} />
      : <p className="v-classroom-prose">{editor.value.answer}</p>)}
    {!editor.canSave && <p role="status">{t('Shorten your written responses to save them together.')}</p>}
    <ClassroomDraftStatus draft={editor} copy={t} />
    {editor.value.step === 'review' && <ConfirmClassroomAction
      label={t(submission.state === 'returned' ? 'Submit revision' : 'Submit response')}
      confirmation={t('Submit this response?')} detail={t('Your teacher will see the saved response as a new submission.')}
      busy={action.busy} t={t}
      disabled={editor.readOnly || editor.unsettled || editor.phase === 'conflict' || versionChanged || !responded}
      onConfirm={submit} />}
    <ResultNotice action={action} t={t} />
  </section>;
}

function TeacherDraft({ view, client, t, reload, onPending }) {
  const { submission, assignment, reviewDraft } = view;
  const id = submission.submissionId;
  const feedbackId = useId();
  const submissionRevision = submission.revision;
  const rubric = assignment.rubric;
  const editor = useClassroomDraft(draftState(reviewDraft, reviewValues), {
    followSaved: true,
    validate: value => confirmedRubricScores(value.rubricScores, rubric) &&
      (value.points === null || Number.isSafeInteger(value.points) && value.points >= 0 && value.points <= assignment.maxPoints),
    write: (value, commandId, expectedRevision) => client.saveReview(id, { ...value, commandId, expectedRevision, submissionRevision }),
    read: async () => draftState((await client.submission(id)).reviewDraft, reviewValues),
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
      const receipt = await (decision === 'returned' ? client.returnWork(id, command) : client.finalize(id, command));
      const current = await client.submission(id);
      const check = current.history[0]?.review;
      if (receipt.state !== decision || current.submission.state !== decision || current.submission.revision !== submissionRevision ||
          check?.feedback !== editor.saved.value.feedback ||
          check.points !== (decision === 'graded' ? gradePoints : null) ||
          !same(normalizeScores(check.rubricScores), decision === 'graded' ? savedScores : [])) throw Error();
      reload();
    });
  }
  const blocked = editor.readOnly || editor.unsettled || editor.phase === 'conflict' || !editor.saved.revision;
  return <section className="v-card v-classroom-card" aria-label={t('Teacher review draft')}>
    <h3>{t('Teacher review draft')}</h3>
    {rubric.length > 0 && <RubricScoring rubric={rubric} scores={editor.value.rubricScores} disabled={action.busy || editor.readOnly} t={t}
      onChange={rubricScores => editor.setValue({ ...editor.value, rubricScores })} />}
    <div className="v-classroom-field">
      <label htmlFor={feedbackId}>{t('Feedback')}</label>
      <ClassroomDraftTextarea id={feedbackId} editor={editor} name="feedback" maxLength={1500} disabled={action.busy} />
    </div>
    {!rubric.length && <label>{t('Points')}<input className="v-field v-classroom-points" type="number" min={0} max={assignment.maxPoints} step={1}
      value={editor.value.points ?? ''} disabled={action.busy} readOnly={editor.readOnly}
      onChange={event => editor.setValue({ ...editor.value, points: event.target.value === '' ? null : Number(event.target.value) })} /></label>}
    {!editor.canSave && <p role="status">{t('Enter whole scores within each point limit.')}</p>}
    <ClassroomDraftStatus draft={editor} copy={t} />
    <div className="v-classroom-actions">
      <ProductAction disabled={blocked || !editor.saved.value.feedback.trim()} busy={action.busy}
        onClick={() => release('returned')}>{t('Return for revision')}</ProductAction>
      <ProductAction variant="primary" disabled={blocked || gradePoints === null} busy={action.busy}
        onClick={() => release('graded')}>{t('Release grade')}</ProductAction>
    </div>
    <ResultNotice action={action} t={t} />
  </section>;
}

function submissionDraftKey(view) {
  const { role, submission, assignment } = view;
  const draft = role === 'learner' ? view.draft : view.reviewDraft;
  return draft ? JSON.stringify([submission.state, submission.revision, assignment.version]) : null;
}

export function ClassroomSubmissionPanel({ view, client, locale, t, reload, onStep }) {
  const { submission, assignment, history, role } = view;
  const writeStatus = useContext(WorkspaceWriteContext);
  const [draftView, setDraftView] = useState(view);
  const [draftPending, setDraftPending] = useState(false);
  const originalKey = submissionDraftKey(draftView);
  const currentKey = submissionDraftKey(view);
  const replaced = draftPending && originalKey !== null && originalKey !== currentKey;
  if (!replaced && draftView !== view) setDraftView(view);
  const editing = replaced ? draftView : view;
  const editorKey = replaced ? originalKey : currentKey;
  return <section className="v-classroom-card" aria-label={t('Classwork')}>
    <header className="v-card v-classroom-card">
      <h2>{assignment.title}</h2>
      <p role="status">{t((role === 'learner' ? learnerClassworkStateName : classroomStateName)[submission.state])}
        {' · '}{t('Published version {number}', { number: assignment.version })}</p>
      <AssignmentDueDate dueDate={assignment.dueDate} locale={locale} t={t} />
      {view.learnerName && <p>{view.learnerName}</p>}
      <p className="v-classroom-prose">{assignment.instructions}</p>
      <AssignedCurriculum curriculum={assignment.curriculum} t={t} />
      {role === 'learner' && <ScoringRubric rubric={assignment.rubric} t={t} />}
      {role === 'learner' && <ProductAction to={classroomLink(view.classroom.classId, { assignment: assignment.assignmentId,
        submission: submission.submissionId, step: 'study' })}>{t('Private study')}</ProductAction>}
    </header>
    <div className="v-classroom-submission-layout">
      {history.length > 0 && <section className="v-card v-classroom-card" aria-label={t('Submission history')}>
        <h3>{t('Submission history')}</h3>
        {history.map(item => <article className="v-classroom-history" key={item.revision}>
          <h4>{t('Submission {number}', { number: item.revision })}</h4>
          {item.responses ? <WrittenAnswers checks={assignment.checks} responses={item.responses} /> : <p className="v-classroom-prose">{item.answer}</p>}
          {item.review && <div className="v-classroom-feedback">
            <h5>{t('Teacher feedback')}</h5>
            <p className="v-classroom-prose">{item.review.feedback}</p>
            {item.review.points !== null && <p>{t('{points} of {total} points', { points: item.review.points, total: item.review.maxPoints })}</p>}
            {item.review.rubricScores.length > 0 && <dl className="v-classroom-score-results">
              {item.review.rubricScores.map(score => <div key={score.criterionId}>
                <dt>{score.label}</dt><dd>{t('{points} of {total} points', { points: score.points, total: score.maxPoints })}</dd>
              </div>)}
            </dl>}
          </div>}
        </article>)}
      </section>}
      {view.earlierResponseDraft && <EarlierWrittenDraft key={`${submission.submissionId}:${assignment.version}`} first={view.earlierResponseDraft}
        client={client} submissionId={submission.submissionId} t={t} />}
      {replaced && <div className="v-notice v-classroom-card">
        <p role="alert">{t('This classwork changed. You can copy your draft before opening the current work.')}</p>
        <ProductAction onClick={() => setDraftPending(false)}>{t('Open current work')}</ProductAction>
      </div>}
      <WorkspaceWriteContext.Provider value={replaced ? 'replaced' : writeStatus}>
        {role === 'learner' && editing.draft && <LearnerDraft key={editorKey} view={editing} client={client} t={t}
          reload={reload} onStep={onStep} onPending={setDraftPending} />}
        {role === 'teacher' && editing.reviewDraft && <TeacherDraft key={editorKey} view={editing} client={client} t={t}
          reload={reload} onPending={setDraftPending} />}
      </WorkspaceWriteContext.Provider>
    </div>
  </section>;
}
