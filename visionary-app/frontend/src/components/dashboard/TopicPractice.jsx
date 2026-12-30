import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, CircleCheck, Lightbulb, RotateCcw } from 'lucide-react';
import { useHydrated } from '@/hooks/useHydrated';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import { useStudentLive } from '@/components/student/StudentLive';
import { exampleFor, exampleContent, subjectExample } from '@/lib/chapterExamples';
import { examplePath } from '@/lib/curriculumLinks';
import { lessonCopy } from '@/lib/visualLesson';
import { readLessonEvidence } from '@/lib/lessonEvidence';
import { studyArt } from '@/lib/studyArt';
import { checkPractice, practiceQuestions, spokenChoice } from '@/lib/practiceQuestions';
import { answerPractice, attemptSummary, beginPractice, commitPractice, nextQuestion, reviewTarget, sameTopic, topicAttempts } from '@/lib/topicAttempts';
import { topicPracticeCopy } from '@/lib/topicPracticeCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProductState from '@/components/ui/ProductState';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { PracticeConcepts, PracticeDetails, PracticeTrend } from './TopicPracticeHistory';

const letter = index => String.fromCharCode(65 + index);
const promptForVoice = q => q.prompt + (q.options ? ' ' + q.options.map((value,i)=>letter(i)+'. '+value).join('. ') : ' '+q.unit);
const resultText = (t, q, passed) => t(passed ? 'Correct' : 'Let’s revisit this') + '. ' + q.explanation;
const scoreText = (t,row) => {
  const { first, total } = attemptSummary(row);
  return t('{count} of {total} correct on the first try', { count: first, total });
};

function Question({ q, answer, next, t, review, response, setResponse, hint, showHint, notice, submit, advance, onEdit, promptRef }) {
  const selected = Number.isInteger(response) || Boolean(response?.trim());
  const [retrying, setRetrying] = useState(false);
  const feedback = Boolean(answer) && (!retrying || answer.passed);
  const field = useRef(null);
  const outcome = useRef(null);
  const previous = useRef(answer);
  useEffect(() => {
    if (answer && answer !== previous.current) {
      setRetrying(false);
      const frame = requestAnimationFrame(() => outcome.current?.focus());
      previous.current = answer;
      return () => cancelAnimationFrame(frame);
    }
  }, [answer]);
  function retry() {
    onEdit();
    setResponse(null);
    setRetrying(true);
    requestAnimationFrame(() => field.current?.querySelector('textarea,input')?.focus());
  }
  // Keep the submitted response visible during this turn. Free text and numbers
  // are not in device history, so a restored result never shows an empty input.
  const responseText = Number.isInteger(response) ? q.options?.[response]
    : response && q.unit && /^[\d०-९০-৯.+-]+$/u.test(response.trim()) ? response.trim()+' '+q.unit : response;
  return <form onSubmit={event => { event.preventDefault(); if (selected && !feedback) submit(); }}>
    <fieldset ref={field} disabled={feedback}>
      <legend ref={promptRef} tabIndex={-1} aria-describedby="tp-position">{q.prompt}</legend>
      {feedback ? responseText && <div className="tp-submitted">
        <span>{t('Your answer')}</span>
        <p dir="auto">{responseText}</p>
      </div> : <>
      {q.id === 'sensor' && <label className="tp-reason">
        <span>{t('Explain in your own words or choose an answer.')}</span>
        <textarea rows={2} value={typeof response === 'string' ? response : ''} maxLength={500}
          onChange={event => { onEdit(); setResponse(event.target.value); }} />
      </label>}
      {q.options ? <div className="tp-choices">{q.options.map((option,index) => <label key={option} className="tp-option">
        <input type="radio" name="answer" checked={response === index}
          onChange={() => { onEdit(); setResponse(index); }} />
        <span>{letter(index)}</span><span>{option}</span>
      </label>)}</div> : <label className="tp-number">
        <span className="sr-only">{t('Your answer')}</span>
        <input type="text" inputMode="decimal" value={response ?? ''} maxLength={64} aria-invalid={!!notice}
          aria-describedby={notice ? 'tp-notice' : undefined}
          placeholder={t('Your answer')} autoComplete="off"
          onChange={event => { onEdit(); setResponse(event.target.value); }} />
        <span>{q.unit}</span>
      </label>}
      </>}
    </fieldset>
    {notice && <p id="tp-notice" role="status">{notice}</p>}
    {feedback ? <>
      <div className="tp-feedback" data-passed={answer.passed} ref={outcome} tabIndex={-1}
        role="group" aria-labelledby="tp-verdict" aria-describedby="tp-explanation">
        <strong id="tp-verdict">{answer.passed ? <CircleCheck size={19} aria-hidden="true"/> : <RotateCcw size={19} aria-hidden="true"/>}
          {t(answer.passed ? 'Correct' : 'Let’s revisit this')}</strong>
        <p id="tp-explanation">{q.explanation}</p>
        {!answer.passed && <Link className="v-action-link" to={review}>{t('Review this step')}</Link>}
      </div>
      <div className="tp-actions">
        {!answer.passed && <ProductAction variant="primary" onClick={retry}>{t('Try another answer')}</ProductAction>}
        <ProductAction variant={answer.passed ? 'primary' : 'quiet'} onClick={advance}>{next}</ProductAction>
      </div>
    </> : <>
      {hint && <div role="status" className="tp-feedback">
        <strong><Lightbulb size={18} aria-hidden="true"/>{t('Hint')}</strong>
        <p>{q.hint}</p><Link className="v-action-link" to={review}>{t('Review this step')}</Link>
      </div>}
      <div className="tp-actions">
        <ProductAction type="submit" variant="primary" disabled={!selected}>{t('Check answer')}</ProductAction>
        {!hint && <ProductAction variant="quiet" onClick={showHint}><Lightbulb size={17} aria-hidden="true"/>{t('Show hint')}</ProductAction>}
      </div>
    </>}
  </form>;
}

function Session({ accountId, workspaceId, context, options, selection, evidence }) {
  const { model, topic, subject, nodeId, locale } = context;
  const t = topicPracticeCopy(locale);
  const [attempts,setAttempts] = useState(() => topicAttempts(accountId,workspaceId).filter(row => sameTopic(row,context)));
  const [saved] = attempts;
  const round = attempts.filter(row => row.completedAt).length;
  const questions = practiceQuestions(model,locale,round);
  const [row,setRow] = useState(() => saved || beginPractice(context,questions));
  const [response,setResponse] = useState();
  const [hint,setHint] = useState(false);
  const [notice,setNotice] = useState('');
  const [status,setStatus] = useState('saved');
  const [pending,setPending] = useState(null);
  const promptRef = useRef(null);
  const moveFocus = useRef(false);
  const q = questions.find(item => item.id === row.order[row.cursor]);
  const answer = row.answers[row.cursor];
  const review = row.completedAt && reviewTarget(row);
  const focus = evidence.difficulties?.[0] || evidence.concepts?.at(-1);
  const name = exampleContent(model,locale)?.name || topic;
  const lesson = frame => examplePath('learn',nodeId,{ teach:locale, lab:options.lab, frame:String(frame) })+'&review=practice';
  const build = examplePath('build',nodeId,{ ...options, check:undefined, teach:locale });
  const warning = status === 'failed' ? t('Couldn’t save your progress on this device. Try again before leaving.')
    : status === 'changed' ? t('This attempt changed in another tab. Your latest saved answer is shown.') : '';
  useEffect(() => {
    if (moveFocus.current) {
      promptRef.current?.focus();
      moveFocus.current = false;
    }
  },[row.id,row.cursor]);

  function save(next) {
    const result = commitPractice(accountId,workspaceId,next,saved);
    setStatus(result.status);
    if (result.status === 'failed') {
      setPending(next);
      return false;
    }
    const rows = result.rows.filter(attempt => sameTopic(attempt,context));
    setAttempts(rows);
    setPending(null);
    const fresh = rows[0] || beginPractice(context,questions);
    if (fresh.cursor !== row.cursor || fresh.id !== row.id || result.status === 'changed') {
      setResponse(undefined);
      setNotice('');
      setHint(false);
      moveFocus.current = true;
    }
    setRow(fresh);
    return result.status === 'saved';
  }

  function submit(value) {
    const choice = q.options && typeof value === 'string' ? spokenChoice(q,value) : value;
    const passed = checkPractice(q,choice);
    if (passed === null) {
      const message = t(q.id === 'sensor' ? 'Tell me what happens to both the gap and capacitance, or choose an answer.'
        : q.options ? 'Choose an option or say its letter.' : 'Enter one number in the requested unit.');
      setNotice(message);
      return message;
    }
    setNotice('');
    const written = q.id === 'sensor' && typeof value === 'string';
    setResponse(q.options && !written ? choice : value);
    if (!save(answerPractice(row,q,passed,Date.now(),written ? undefined : choice))) return t('Try again');
    return resultText(t,q,passed);
  }
  function advance() {
    if (!answer) return promptForVoice(q);
    const next = nextQuestion(row,q.id);
    if (!save(next)) return t('Try again');
    return next.completedAt ? scoreText(t,next) : promptForVoice(questions.find(item => item.id === next.order[next.cursor]));
  }
  function requestHint() {
    setHint(true);
    return q.hint;
  }
  function onTurn(text, { signal }) {
    if (signal.aborted) return;
    if (row.completedAt) return scoreText(t,row);
    if (!q) return t('Back to lesson');
    if (/\b(?:next|continue|move on|go on|results)\b|अगला|পরের/iu.test(text)) return advance();
    if (/\b(?:repeat|read|again|options)\b|दोहर|আবার/iu.test(text)) return promptForVoice(q);
    if (answer?.passed) return resultText(t,q,true);
    if (/\b(?:why|explain|hint|how|stuck|help|unsure)\b|संकेत|কেন|ইঙ্গিত/iu.test(text)) return answer ? q.explanation : requestHint();
    return submit(text);
  }
  const live = useStudentLive({ locale, contextKey:'practice:'+nodeId+':'+model, onTurn });
  const say = message => { if (live.active) live.speak(message); };
  function onEdit() {
    if (live.active) live.interrupt();
    setNotice('');
    if (pending) { setPending(null); setStatus('saved'); }
  }
  function restart() {
    const newRow = beginPractice(context,questions,saved);
    if (save({...newRow, revision:1})) say(promptForVoice(questions.find(item => item.id === newRow.order[0])));
  }
  return <section className="tp-session" aria-labelledby="tp-name">
    <header className="tp-header">
      <Link className="tp-back" to="/dashboard/practice"><ChevronLeft size={18} aria-hidden="true"/>{t('All practice')}</Link>
      <h1 id="tp-name" dir="auto">{name}</h1>
    </header>
    {warning && <div className="tp-warning tp-actions" role="alert">
      <p>{warning}</p>
      {pending && <ProductAction onClick={() => save(pending)}>{t('Try again')}</ProductAction>}
    </div>}
    {row.completedAt ? <section className="tp-result">
      <div className="tp-score-block">
        <h2 ref={promptRef} tabIndex={-1} aria-describedby="tp-first">{t('Practice complete')}</h2>
        <p className="tp-score">{attemptSummary(row).accuracy}%</p>
        <p id="tp-first">{scoreText(t,row)}</p>
        <PracticeTrend attempts={attempts} t={t} />
      </div>
      <PracticeConcepts row={row} t={t} />
      <div className="tp-actions">
        {review && !review.passed && <ProductAction variant="primary" to={lesson(review.frame)}>{t('Review this step')}</ProductAction>}
        <ProductAction variant={review && !review.passed ? 'secondary' : 'primary'} to={build}>{t('Build a project')}</ProductAction>
        {review?.passed && <ProductAction to={lesson(review.frame)}>{t('Review this step')}</ProductAction>}
        <ProductAction variant="quiet" onClick={restart}>{t('New attempt')}</ProductAction>
      </div>
    </section> : q ? <>
      <div className="tp-position">
        <span id="tp-position">{t('Question {n} of {total}',{ n:row.cursor+1, total:row.order.length })}</span>
        <div className="tp-steps" aria-hidden="true">{row.order.map((id,i) =>
          <span key={id} data-filled={i<row.cursor || (i===row.cursor && !!answer) || undefined}
            data-current={i===row.cursor && !answer || undefined} />)}</div>
        <span className="tp-muted">{t('Attempt {n}',{ n:round+1 })}</span>
      </div>
      <Question key={row.id+':'+q.id} q={q} answer={answer} t={t} review={lesson(q.frame)}
        promptRef={promptRef}
        next={t(row.cursor === row.order.length-1 ? 'See results' : 'Next question')}
        response={response === undefined ? answer?.choice ?? null : response} setResponse={setResponse} hint={hint} notice={notice}
        showHint={() => say(requestHint())} submit={() => say(submit(response))}
        advance={() => say(advance())} onEdit={onEdit} />
    </> : <ProductAction to={lesson(0)}>{t('Back to lesson')}</ProductAction>}
    <div className="tp-support">
      <details className="tp-context v-details">
        <summary>{t('About this practice')}</summary>
        <div className="v-details-body">
          <p dir="auto">{[subject,selection.classLevel || selection.exam,selection.board].filter(Boolean).join(' · ')}</p>
          {topic !== name && topic !== subject && <p dir="auto">{topic}</p>}
          {focus && <p>{t(evidence.difficulties?.length ? 'Focus on' : 'From your lesson')} · <bdi>{focus}</bdi></p>}
          <p className="tp-muted">{t('Progress is saved on this device.')} {t('Accuracy uses your first answer to each question.')}</p>
          <Link className="v-action-link" to={lesson(options.frame ?? 0)}>{t('Back to lesson')}</Link>
        </div>
      </details>
      <PracticeDetails rows={attempts} locale={locale} inSession />
    </div>
  </section>;
}

export default function TopicPractice({ accountId, workspaceId, nodeId, options, locale }) {
  const hydrated = useHydrated();
  const read = useCurriculumOutline(nodeId ? accountId : null,workspaceId,nodeId);
  const t = topicPracticeCopy(locale);
  const title = <h1 className="v-title">{lessonCopy(locale)('Practice')}</h1>;
  if (!hydrated || (nodeId && read.isPending && !read.isPaused)) return <>
    {title}<WorkspaceSkeleton label={t('Opening practice…')} />
  </>;
  if (!nodeId || !read.isSuccess || read.isPaused || read.data?.node?.id !== nodeId) return <>
    {title}<ProductState title={t(read.isPaused ? 'Reconnect to open your lesson.' : 'We couldn’t open this lesson.')}
      live="status" actions={<>
        {nodeId && <ProductAction onClick={() => read.refetch()}>{t('Try again')}</ProductAction>}
        <ProductAction to="/dashboard/practice">{t('All practice')}</ProductAction>
      </>} />
  </>;
  const { node, trail, release, selection } = read.data;
  const subject = trail[0].title;
  const course = studyArt({subject});
  const featured = node.kind === 'subject' && subjectExample(read.data,nodeId);
  const model = options.lab === 'trolley' && node.kind === 'subject' && course === 'physics' ? 'trolley'
    : featured?.model || (['chapter','topic','concept'].includes(node.kind) && exampleFor(node.title,course));
  if (!model || !practiceQuestions(model,locale).length) return <>
    {title}<ProductState title={t('This topic has no practice questions yet.')}
      actions={<>
        <ProductAction to={examplePath('learn',nodeId,options)}>{t('Back to lesson')}</ProductAction>
        <ProductAction to="/dashboard/practice">{t('All practice')}</ProductAction>
      </>} />
  </>;
  const evidence = readLessonEvidence(accountId,workspaceId,nodeId);
  const context = { nodeId, model, subject, locale, edition:release.manifestDigest,
    topic: node.kind === 'subject' ? exampleContent(model,locale)?.name || node.title : node.title };
  return <Session key={context.edition+':'+model} accountId={accountId} workspaceId={workspaceId}
    context={context} selection={selection} evidence={evidence.model === model &&
      evidence.version === (release.manifestDigest ?? release.id) ? evidence : {}} options={options} />;
}
