import { useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { feedbackStudy } from '@/services/classroomAssessment';
import { ReleasedFeedback, SubmittedWork } from './ClassroomWorkPanels';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomEditorPosition, classroomLink } from '@/services/classroomClient';
import ClassroomDraftStatus from './ClassroomDraftStatus';
import { useLearnerTextRecovery } from './classroomUpdates';
import ClassroomDraftTextarea from './ClassroomDraftTextarea';
import { AssignedCurriculum } from './ClassroomCurriculumLibrary';

const values = draft => ({ question: draft.question, mode: draft.mode, position: draft.position, choice: draft.choice,
  editorPosition: classroomEditorPosition(draft.editorPosition) });
const askLink = ({ id, archived }) => '/dashboard/ask?' + new URLSearchParams({ conversation: id, ...(archived && { archived: '1' }) });

export default function ClassroomStudyPanel({ student, study, submission, client, t }) {
  const [checked, setChecked] = useState(null);
  const current = checked && checked.draft.revision > study.draft.revision ? checked : study;
  const path = { assignment: current.assignmentId, submission: current.submissionId };
  const requested = useLocation().state?.practiceFeedback === true;
  const feedback = student && feedbackStudy(submission, current);
  const compare = Boolean(feedback && !feedback.rehearsal);
  // Feedback may arrive during an edit. Keep the editor and its autosave
  // mounted, and choose the initial disclosure state only on entry.
  const [questionOpen] = useState(() => !compare || Boolean(current.draft.question || current.guideConversation));
  const editor = <StudyEditor key={checked?.draft.revision ?? 0} study={current} client={client} t={t}
    onCommit={setChecked} startPractice={requested && feedback?.rehearsal} />;
  return <section className="v-classroom-card" aria-label={t('Private study')}>
    {!student && <div className="v-classroom-actions">
      <ProductAction to={classroomLink(current.classId, { ...path, step: submission.draft?.step })}>{t('Back to classwork')}</ProductAction>
    </div>}
    <header className={student ? 'v-class-brief' : 'v-card v-classroom-card'}>
      <h2>{t('Private study')}</h2>
      <p className={student ? 'v-muted' : undefined}>{student ? t('Only you') : current.title} · {t('Published version {number}', { number: current.assignmentVersion })}</p>
      {current.savedVersions.length > 1 && <nav className="v-classroom-actions" aria-label={t('Saved study versions')}>
        {current.savedVersions.map(version => <Link key={version}
          to={classroomLink(current.classId, { ...path, step: 'study', ...(version !== current.activeVersion && { studyVersion: version }) })}
          aria-current={current.assignmentVersion === version ? 'page' : undefined} className="v-action-link">
          {t('Version {number}', { number: version })}
        </Link>)}
      </nav>}
      <details className="v-details">
        <summary>{t('Instructions')}</summary>
        <p className="v-details-body v-classroom-prose">{current.instructions}</p>
      </details>
      <AssignedCurriculum curriculum={current.curriculum} t={t} />
      {feedback && <>
        <ReleasedFeedback review={feedback.review} current t={t} />
        <details className="v-details" open={compare}>
          <summary>{t('Compare with my submission')}</summary>
          <div className="v-details-body">
            <SubmittedWork item={submission.history[0]} assignment={submission.assignment} showReview={false} t={t} />
          </div>
        </details>
      </>}
    </header>
    {current.historic ? <section className="v-card v-classroom-card">
      <h3>{t('Study from an earlier version')}</h3>
      {current.draft.question && <p className="v-classroom-prose">{current.draft.question}</p>}
      {current.guideConversation && <div className="v-classroom-actions">
        <ProductAction to={askLink(current.guideConversation)}>{t('Open Ask conversation')}</ProductAction>
      </div>}
      <PracticeAttempts study={current} t={t} />
    </section> : !current.questions.length
      ? <details className="v-details" open={questionOpen}>
        <summary>{t(current.draft.question || questionOpen ? 'Your private question' : 'Add a private question')}</summary>
        <div className="v-details-body">{editor}</div>
      </details>
      : editor}
    {feedback && <div className="v-classroom-actions">
      <ProductAction to={classroomLink(current.classId, { ...path, step: submission.draft?.step })}>{t('Back to classwork')}</ProductAction>
    </div>}
  </section>;
}

function PracticeAttempts({ study, t }) {
  return study.attempts.length > 0 && <details className="v-details">
    <summary>{t('Recent rehearsal attempts')}</summary>
    <ol className="v-details-body v-classroom-list">
      {study.attempts.map(attempt => <li key={attempt.round}>
        <p>{study.questions[attempt.position].prompt}</p>
        <p className="v-muted">{study.questions[attempt.position].options[attempt.choice]} · {t(attempt.correct ? 'Correct' : 'Try another answer')}</p>
      </li>)}
    </ol>
  </details>;
}

function StudyEditor({ study, client, t, onCommit, startPractice }) {
  const { assignmentVersion, submissionId } = study;
  const fieldId = useId();
  const choicesId = useId();
  const [readback, setReadback] = useState(study);
  const action = useClassroomCommand();
  const navigate = useNavigate();
  const read = async () => {
    const snapshot = await client.study(submissionId, assignmentVersion);
    if (snapshot.historic) throw Object.assign(Error(), { status: 409 });
    return snapshot;
  };
  const editor = useClassroomDraft({ revision: study.draft.revision, value: values(study.draft) }, {
    followSaved: true,
    write: (value, commandId, expectedRevision) => client.saveStudy(submissionId, { ...value, assignmentVersion, expectedRevision, commandId }),
    read: async () => {
      const snapshot = await read();
      setReadback(snapshot);
      return { revision: snapshot.draft.revision, value: values(snapshot.draft) };
    },
  });
  useLearnerTextRecovery(editor);
  const confirmed = study.draft.revision === editor.saved.revision ? study : readback;
  // Opening feedback is read-only. Save a mode switch only on an explicit edit.
  const [preview, setPreview] = useState(startPractice);
  const { question, position, choice } = editor.value;
  const mode = preview ? 'practice' : editor.value.mode;
  function change(values) {
    setPreview(false);
    editor.setValue({ ...editor.value, mode, ...values });
  }
  const practice = study.questions[position];
  const result = confirmed.result?.position === position && confirmed.result.choice === choice ? confirmed.result : null;
  const ready = !editor.readOnly && !editor.unsettled && editor.phase !== 'conflict' && editor.saved.revision === confirmed.draft.revision;
  const resume = preview && choice !== null && editor.value.mode !== 'practice';
  const canCheck = ready && choice !== null && mode === 'practice' && confirmed.draft.mode === 'practice';

  async function commit(retry) {
    const expectedRevision = editor.saved.revision;
    const round = confirmed.draft.round;
    await action.run((retry ? 'retry-study:' : 'answer-study:') + expectedRevision, async commandId => {
      const command = { assignmentVersion, expectedRevision, commandId, position, round };
      const receipt = await (retry ? client.retryStudy(submissionId, command) : client.answerStudy(submissionId, command));
      const stored = await read();
      if (stored.draft.revision !== receipt.revision || stored.draft.position !== position ||
          (retry ? stored.draft.round !== round + 1 || stored.draft.choice !== null || stored.result !== null
            : stored.result?.choice !== choice || stored.result.round !== round)) throw Error();
      onCommit(stored);
    });
  }
  function move(next) {
    change({ position: next, choice: null });
  }
  function openGuide() {
    const expectedRevision = editor.saved.revision;
    void action.run('open-study-guide:' + expectedRevision, async commandId => {
      const { id } = await client.openStudyGuide(submissionId, { assignmentVersion, expectedRevision, commandId });
      navigate(askLink({ id }));
    });
  }
  const hasConversation = confirmed.guideConversation && !confirmed.guideConversation.archived;
  return <section className="v-card v-classroom-card" aria-label={t('Study workspace')}>
    {(study.questions.length > 0 || study.askAvailable) && <div className="v-classroom-actions" aria-label={t('Study section')}>
      {study.questions.length > 0 && <>
        <ProductAction aria-pressed={mode === 'question'} disabled={action.busy || editor.readOnly}
          onClick={() => change({ mode: 'question' })}>{t('Question')}</ProductAction>
        <ProductAction aria-pressed={mode === 'practice'} disabled={action.busy || editor.readOnly}
          onClick={() => change({ mode: 'practice' })}>{t('Rehearsal')}</ProductAction>
      </>}
      {study.askAvailable && <ProductAction onClick={openGuide} disabled={!ready || action.busy}>
        {t(hasConversation ? 'Open Ask conversation' : 'Ask about this assignment')}
      </ProductAction>}
    </div>}
    {mode === 'question' ? <>
      <div className="v-classroom-field">
        <label htmlFor={fieldId}>{t('Your private question')}</label>
        <ClassroomDraftTextarea id={fieldId} editor={editor} name="question" maxLength={2000} disabled={action.busy} />
      </div>
      <p className="v-muted">{t('Save a question to return to later. Your teacher can only see work you submit.')}</p>
      {study.askAvailable && !hasConversation && question.length > 4000 &&
        <p className="v-muted">{t('This question is saved in study. Ask drafts can hold up to 4,000 characters.')}</p>}
    </> : <>
      <p className="v-muted">{t('Question {number} of {total}', { number: position + 1, total: study.questions.length })}</p>
      <fieldset className="v-classroom-card" disabled={action.busy || editor.readOnly || Boolean(result)}>
        <legend className="font-semibold">{practice.prompt}</legend>
        {practice.options.map((option, index) => <label className="v-classroom-choice" key={index}>
          <input type="radio" name={choicesId} checked={choice === index}
            onChange={() => change({ choice: index })} />{option}
        </label>)}
      </fieldset>
      {result && <div className="v-notice" role="status">
        <p>{t(result.correct ? 'Correct' : 'Try another answer')}</p>
        {result.explanation && <p className="v-classroom-prose">{result.explanation}</p>}
      </div>}
      <div className="v-classroom-actions">
        {study.questions.length > 1 && <ProductAction disabled={!ready || action.busy || position === 0}
          onClick={() => move(position - 1)}>{t('Previous question')}</ProductAction>}
        {resume ? <ProductAction variant="primary" disabled={!ready || action.busy}
          onClick={() => change({ mode: 'practice' })}>{t('Resume rehearsal')}</ProductAction>
          : <ProductAction variant="primary" disabled={!canCheck} busy={action.busy}
            onClick={() => commit(Boolean(result))}>{t(result ? 'Try again' : 'Check answer')}</ProductAction>}
        {study.questions.length > 1 && <ProductAction disabled={!ready || action.busy || position >= study.questions.length - 1}
          onClick={() => move(position + 1)}>{t('Next question')}</ProductAction>}
      </div>
    </>}
    {(editor.saved.revision > 0 || editor.unsettled) && <ClassroomDraftStatus draft={editor} copy={t} />}
    {action.notice && <p className="v-notice" role="alert">{t(action.notice)}</p>}
    <PracticeAttempts study={confirmed} t={t} />
  </section>;
}
