import { useEffect, useId, useRef, useState } from 'react';
import { CalendarClock, UsersRound } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import ProductState from '@/components/ui/ProductState';
import WorkspaceInvite from './WorkspaceInvite';
import { dateLocale } from '@/lib/datetime';
import { localRelease, releaseInstant } from '@/services/assignmentPlan';

export const releaseLabel = (instant, locale) => new Intl.DateTimeFormat(dateLocale(locale),
  { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(instant));

export function audienceLabel(plan, t) {
  return plan?.recipients?.length ? t('Selected students · {count}', { count: plan.recipients.length }) : t('All students in this class');
}

export function AudiencePicker({ scope, client, classroom, plan, locked, disabled, change, t }) {
  const dialog = useRef(null);
  const trigger = useRef(null);
  const dismiss = useRef(null);
  const id = useId();
  const request = useRef(null);
  const [roster, setRoster] = useState(null);
  const [error, setError] = useState(false);
  const [everyone, setEveryone] = useState(true);
  const [selected, setSelected] = useState([]);
  useEffect(() => () => request.current?.abort(), []);
  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRoster(null); setError(false);
    try {
      const rows = [], visited = new Set();
      let cursor = null;
      do {
        if (visited.has(cursor)) throw Error();
        visited.add(cursor);
        const page = await client.roster(classroom.classId, cursor, controller.signal);
        if (controller.signal.aborted) return;
        rows.push(...page.items);
        cursor = page.nextAfter;
      } while (cursor);
      setRoster(rows.sort((a, b) => a.name.localeCompare(b.name)));
      setSelected(plan.recipients.filter(value => rows.some(row => row.enrollmentId === value)));
    } catch { if (!controller.signal.aborted) setError(true); }
  }
  function open() {
    if (!dialog.current?.isConnected || dialog.current.open || disabled) return;
    setEveryone(!plan.recipients.length);
    dialog.current.returnValue = '';
    dialog.current.showModal();
    // The invite action unmounts when we refresh the list. Keep keyboard
    // focus on a control that remains present during that refresh.
    dismiss.current?.focus({ preventScroll: true });
    void load();
  }
  const empty = roster?.length === 0;
  return <>
    <ProductAction ref={trigger} aria-haspopup="dialog" className="v-audience-button" disabled={disabled} onClick={open}>
      <UsersRound size={17} aria-hidden="true" />{audienceLabel(plan, t)}
    </ProductAction>
    <dialog ref={dialog} onClose={() => {
      if (dialog.current?.open) return;
      request.current?.abort();
      if (dialog.current?.returnValue !== 'invite') trigger.current?.focus({ preventScroll: true });
    }} aria-labelledby={id} className="v-card v-classroom-dialog v-material-sheet v-audience-sheet">
      <div className="v-materials">
        <div className="audience-heading">
          <h2 id={id}>{t('Assign to')}</h2>
          <p className="v-muted" dir="auto">{classroom.name}</p>
        </div>
        {error ? <><p role="alert">{t('Could not load the class list.')}</p>
          <ProductAction onClick={load}>{t('Try again')}</ProductAction></> :
          roster === null ? <p role="status">{t('Loading students…')}</p> :
          empty ? <ProductState headingLevel={3} artwork={<EmptyArtwork kind="students" />}
            title={t('No students yet')}
            description={t(everyone ? 'Everyone who joins can see this assignment once it’s published.'
              : 'The selected students are no longer in this class.')}
            actions={<WorkspaceInvite scope={scope} directory recipientPicker={{ close: () => dialog.current.close('invite'), reopen: open }} />}>
            {!locked && plan.recipients.length > 0 && <div className="v-audience-list">
              <label><input type="checkbox" checked={everyone} onChange={event => setEveryone(event.target.checked)} />
                {t('All students in this class')}</label>
            </div>}
          </ProductState>
          : <>
            <div className="v-audience-list">
              <label><input type="checkbox" checked={everyone} disabled={locked}
                onChange={event => { setEveryone(event.target.checked); setSelected([]); }} />{t('All students in this class')}</label>
              {roster.map(({ enrollmentId: key, name }) => <label key={key}>
                <input type="checkbox" checked={everyone || selected.includes(key)} disabled={locked}
                  onChange={event => {
                    const current = everyone ? roster.map(row => row.enrollmentId) : selected;
                    setEveryone(false);
                    setSelected(event.target.checked ? current.concat(key) : current.filter(value => value !== key));
                  }} />
                <span dir="auto">{name}</span>
              </label>)}
            </div>
            {locked && <p className="v-muted">{t('The audience is fixed after publication.')}</p>}
            {!locked && !everyone && selected.length > 200 && <p role="alert">{t('Select up to 200 students or the whole class.')}</p>}
          </>}
        <div className="v-classroom-actions v-material-actions">
          <ProductAction ref={dismiss} variant="quiet" onClick={() => dialog.current.close()}>{locked ? t('Close') : t('Cancel')}</ProductAction>
          {!locked && <ProductAction variant="primary" disabled={disabled || !roster || (!everyone && (!selected.length || selected.length > 200))}
            onClick={() => {
              if (!empty || plan.recipients.length) change({ recipients: everyone ? [] : [...selected].sort() });
              dialog.current.close();
            }}>{t('Done')}</ProductAction>}
        </div>
      </div>
    </dialog>
  </>;
}

export function DeliveryControls({ plan, dueDate, published, change, disabled, locale, issue, schedule, setSchedule, t }) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const warningId = useId();
  return <div className="v-materials v-plan">
    <label>{t('Topic (optional)')}
      <input className="v-field" maxLength={80} disabled={disabled} value={plan.topic}
        onChange={event => change({ topic: event.target.value })} />
    </label>
    {dueDate && <label>{t('Due time (optional)')}
      <input className="v-field" type="time" disabled={disabled} value={plan.dueTime?.slice(0, 5) ?? ''}
        onChange={event => change({ dueTime: event.target.value ? event.target.value + ' ' + zone : null })} />
      <span className="v-muted">{plan.dueTime?.slice(6) ?? zone}</span>
    </label>}
    {!published && !schedule && !plan.releaseAt && <ProductAction disabled={disabled} onClick={() => setSchedule({ text: '', issue: '' })}>
      <CalendarClock size={18} aria-hidden="true" />{t('Schedule')}
    </ProductAction>}
    {!published && (schedule || plan.releaseAt) && <>
      <label>{t('Release date and time')}
        <input className="v-field" type="datetime-local" disabled={disabled} value={schedule?.text ?? localRelease(plan.releaseAt)}
          aria-invalid={!!issue} aria-describedby={issue ? warningId : undefined}
          onChange={event => {
            const text = event.target.value;
            const releaseAt = releaseInstant(text);
            if (!releaseAt || Date.parse(releaseAt) <= Date.now()) {
              setSchedule({ text, issue: text && !releaseAt ? 'Choose a valid local time.' : 'Choose a future time or clear the schedule.' });
              return;
            }
            setSchedule(null);
            change({ releaseAt });
          }} />
        <span className="v-muted">{zone}</span>
      </label>
      <ProductAction variant="quiet" disabled={disabled} onClick={() => {
        setSchedule(null);
        if (plan.releaseAt !== null) change({ releaseAt: null });
      }}>{t('Clear schedule')}</ProductAction>
    </>}
    {issue && <p id={warningId} role="alert">{t(issue)}</p>}
    {published && plan.releaseAt && <p className="v-muted">{t('Release date and time')} · {releaseLabel(plan.releaseAt, locale)}</p>}
  </div>;
}
