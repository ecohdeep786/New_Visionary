import { useEffect, useId, useRef, useState } from 'react';
import { ListChecks, UsersRound } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { gradeCandidates, saveGroupGrade } from '@/services/groupGrading';
import './gradebook-actions.css';

function OutstandingWork({ client, filters, t }) {
  const dialog = useRef(null), request = useRef(null), title = useId();
  const action = useClassroomCommand();
  const [rows, setRows] = useState(null), [error, setError] = useState(false);
  const [notice, setNotice] = useState('');
  const id = filters.assignmentId;
  useEffect(() => () => request.current?.abort(), []);
  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    action.clearNotice(); setRows(null); setError(false); setNotice('');
    try {
      const list = [], seen = new Set();
      let after = null;
      do {
        if (seen.has(after)) throw Error();
        seen.add(after);
        const page = await client.outstanding(id, after, controller.signal);
        if (controller.signal.aborted) return;
        list.push(...page.items);
        after = page.nextAfter;
      } while (after);
      setRows(list.sort((a,b) => a.name.localeCompare(b.name)));
    } catch { if (!controller.signal.aborted) setError(true); }
  }
  async function mark(row, status) {
    const { enrollmentId, revision: expectedRevision } = row;
    if (status === row.status) return;
    setNotice('');
    await action.run([id, enrollmentId, expectedRevision, status].join('/'), async commandId => {
      const saved = await client.markWork(id, { commandId, enrollmentId, status, expectedRevision });
      if (saved.revision !== expectedRevision + 1) throw Error();
      setRows(current => current.map(item => item === row ? { ...row, status, revision: saved.revision } : item));
      setNotice(t('Status updated for {name}.', { name: row.name }));
    });
  }
  return <>
    <ProductAction onClick={() => { dialog.current.showModal(); void load(); }}>
      <UsersRound size={18} aria-hidden="true" />{t('Unsubmitted work')}
    </ProductAction>
    <dialog ref={dialog} className="v-card v-classroom-dialog v-material-sheet" aria-labelledby={title}
      onClose={() => request.current?.abort()} onCancel={event => { if (action.busy) event.preventDefault(); }}>
      <div className="v-materials">
        <h2 id={title}>{t('Unsubmitted work')}</h2>
        <strong dir="auto">{filters.assignmentTitle}</strong>
        <p className="v-muted">{t('Each student sees only their own status. Submitting work clears it.')}</p>
        {error || action.notice ? <><p role="alert">{t(action.notice || 'Could not load the class list.')}</p>
          <ProductAction onClick={load}>{t('Try again')}</ProductAction></> :
          !rows ? <p role="status">{t('Loading students…')}</p> :
            !rows.length ? <p role="status">{t('No outstanding work.')}</p> :
            <ul className="v-group-list">{rows.map(row => <li key={row.enrollmentId}>
              <label className="v-mark-row">
                <bdi>{row.name}</bdi>
                <select className="v-field" value={row.status || ''} disabled={action.busy || action.readOnly}
                  onChange={event => void mark(row, event.target.value || null)}>
                  <option value="">{t('Unmarked')}</option>
                  <option value="missing">{t('Missing')}</option>
                  <option value="excused">{t('Excused')}</option>
                </select>
              </label>
            </li>)}</ul>}
        {notice && <p role="status">{notice}</p>}
        <div className="v-classroom-actions v-material-actions">
          <ProductAction disabled={action.busy} variant="primary" onClick={() => dialog.current.close()}>{t('Done')}</ProductAction>
        </div>
      </div>
    </dialog>
  </>;
}

function GroupGrades({ client, filters, classId, t, reload }) {
  const dialog = useRef(null), title = useId(), request = useRef(null), lock = useRef(false);
  const [candidates, setCandidates] = useState(null), [phase, setPhase] = useState('load');
  const [score, setScore] = useState(''), [replace, setReplace] = useState(false), [release, setRelease] = useState(false);
  const [confirmed, setConfirmed] = useState(0);
  const action = useClassroomCommand();
  const rows = candidates?.eligible.filter(row => replace || row.points === null) ?? [];
  const max = rows.length ? Math.min(...rows.map(row => row.maximum)) : 0;
  const valid = rows.length && score !== '' && Number.isInteger(Number(score)) && Number(score) >= 0 && Number(score) <= max;
  const finished = phase === 'done' || phase === 'interrupted';
  useEffect(() => () => request.current?.abort(), []);
  async function start() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPhase('load'); setConfirmed(0); setScore(''); setReplace(false); setRelease(false); setCandidates(null);
    if (!dialog.current.open) dialog.current.showModal();
    try {
      const result = await gradeCandidates(client, classId, filters.assignmentId, controller.signal);
      if (!controller.signal.aborted) { setCandidates(result); setPhase('score'); }
    } catch { if (!controller.signal.aborted) setPhase('error'); }
  }
  async function save() {
    if (lock.current || phase !== 'confirm' || !valid || action.readOnly) return;
    lock.current = true; setPhase('saving');
    try {
      for (const [index, row] of rows.entries()) {
        if (request.current.signal.aborted) return;
        await saveGroupGrade(client, row, Number(score), release);
        setConfirmed(index + 1);
      }
      setPhase('done');
    } catch { setPhase('interrupted'); }
    finally { lock.current = false; }
  }
  return <>
    <ProductAction disabled={action.readOnly} onClick={start}><ListChecks size={18} aria-hidden="true" />{t('Grade submissions')}</ProductAction>
    <dialog ref={dialog} className="v-card v-classroom-dialog v-material-sheet" aria-labelledby={title}
      onClose={() => { request.current?.abort(); if (finished) reload(); }}
      onCancel={event => { if (lock.current) event.preventDefault(); }}>
      <div className="v-materials">
        <h2 id={title}>{t(phase === 'confirm' ? 'Review grades' : 'Grade submissions')}</h2>
        <strong dir="auto">{filters.assignmentTitle}</strong>
        {phase === 'load' && <p role="status">{t('Checking submissions…')}</p>}
        {phase === 'error' && <><p role="alert">{t('Could not check submissions.')}</p><ProductAction onClick={start}>{t('Try again')}</ProductAction></>}
        {phase === 'score' && <>
          <p className="v-muted">{t('Only submitted work without a rubric is included. Released grades stay unchanged.')}</p>
          {candidates.skipped > 0 && <p>{t('Skipped · {count}', { count: candidates.skipped })}</p>}
          {candidates.eligible.some(row => row.points !== null) && <label className="v-grade-check">
            <input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} />{t('Replace draft scores')}
          </label>}
          {rows.length ? <>
            <label>{t('Points for each student')} · {t('Up to {count}', { count: max })}
              <input type="number" className="v-field" min="0" max={max} step="1" value={score}
                onChange={event => setScore(event.target.value)} />
            </label>
            <label className="v-grade-check"><input type="checkbox" checked={release}
              onChange={event => setRelease(event.target.checked)} />{t('Release scores and saved feedback to students')}</label>
            {!release && <p className="v-muted">{t('Scores will stay private until you release them.')}</p>}
          </> : <p role="status">{t('No eligible submissions.')}</p>}
        </>}
        {phase === 'confirm' && <>
          <p>{t(release ? 'Students will see these grades and any feedback shown below.' : 'Only you can see these drafts.')}</p>
          <ul className="v-group-list">{rows.map(row => <li key={row.id}>
            <div className="v-mark-row"><bdi>{row.learnerName}</bdi><strong>{score} / {row.maximum}</strong></div>
            {release && row.feedback && <p className="v-muted" dir="auto">{row.feedback}</p>}
          </li>)}</ul>
        </>}
        {(finished || phase === 'saving') && <p role="status">{t(release ? 'Grades released · {count} of {total}' : 'Drafts saved · {count} of {total}', { count: confirmed, total: rows.length })}</p>}
        {phase === 'interrupted' && <p role="alert">{t('Some changes may already be saved. Check the gradebook before continuing.')}</p>}
        <div className="v-classroom-actions v-material-actions v-group-confirm">
          {phase === 'confirm' && <ProductAction onClick={() => setPhase('score')}>{t('Back')}</ProductAction>}
          <ProductAction disabled={phase === 'saving'} onClick={() => dialog.current.close()}>{t(finished ? 'Done' : 'Cancel')}</ProductAction>
          {phase === 'score' && rows.length > 0 && <ProductAction variant="primary" disabled={!valid} onClick={() => setPhase('confirm')}>
            {t('Review grades')} · {rows.length}
          </ProductAction>}
          {phase === 'confirm' && <ProductAction variant="primary" disabled={action.readOnly} onClick={save}>
            {t(release ? 'Release grades' : 'Save draft grades')}
          </ProductAction>}
        </div>
      </div>
    </dialog>
  </>;
}

export default function GradebookActions({ gradebook, client, t, reload }) {
  const { classId, filters, marksAvailable } = gradebook;
  if (!filters.assignmentId) return null;
  return <div className="v-classroom-actions v-grade-actions">
    {marksAvailable && filters.status === 'all' && <OutstandingWork client={client} filters={filters} t={t} />}
    {['submitted', 'all'].includes(filters.status) && <GroupGrades client={client} classId={classId} filters={filters} reload={reload} t={t} />}
  </div>;
}
