import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { classroomCopy } from '@/lib/classroomCopy';
import InviteValue from './InviteValue';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { guardianRoute } from '@/services/guardianClient';

const titles = {
  awaiting_guardian: 'Waiting for guardian',
  pending_review: 'Awaiting relationship review',
  awaiting_consent: 'Ready for learner consent',
  active: 'Sharing active',
  closed: 'No longer shared',
};
const explanations = {
  awaiting_guardian: 'Give this private reference to your guardian so they can request access.',
  pending_review: 'A designated reviewer needs to verify this relationship before any report can be shared.',
  awaiting_consent: 'The relationship was verified. The learner chooses the dates and gives consent before a report becomes available.',
  active: 'This connection shares fixed totals for learning, practice and released classroom reviews.',
  closed: 'Reports and report questions for this connection are closed.',
};
export const displayDate = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  .format(new Date(value.length === 10 ? value + 'T00:00:00Z' : value));

const utcDay = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function ConnectionDialog({ prompt, title, description, children, confirm, onConfirm, disabled, destructive, t }) {
  useEffect(() => {
    if (disabled && prompt.current?.open) prompt.current.close();
  }, [disabled, prompt]);
  const heading = useId();
  const body = useId();
  return <dialog ref={prompt} className="v-card v-connection-dialog" aria-labelledby={heading} aria-describedby={body}>
    <h2 id={heading}>{title}</h2>
    <div id={body} className="v-connection-terms">
      <p>{description}</p>
      {children}
    </div>
    <div className="v-connection-actions">
      <ProductAction autoFocus onClick={() => prompt.current.close()}>{t('Cancel')}</ProductAction>
      <ProductAction variant={destructive ? 'danger' : 'primary'} disabled={disabled}
        onClick={() => { prompt.current.close(); onConfirm(); }}>{confirm}</ProductAction>
    </div>
  </dialog>;
}

function ShareForm({ record, action, client, changed, capture = false, locked, locale, t, reportResult }) {
  const prompt = useRef(null);
  const [preview, setPreview] = useState(null);
  const [shared, setShared] = useState(false);
  const [sending, setSending] = useState(false);
  const [invalid, setInvalid] = useState('');
  const errorId = useId();
  const minimum = record.period?.from ?? '2000-01-01';
  const maximum = record.period?.to ?? utcDay(0);
  const expiry = record.reviewExpiresAt?.slice(0, 10);
  const disabled = locked || action.pending;
  function review(event) {
    event.preventDefault();
    if (disabled) return;
    const fields = event.currentTarget.elements;
    const form = new FormData(event.currentTarget);
    const from = form.get('from');
    const to = form.get('to');
    const name = form.get('name')?.trim();
    const problem = !capture && !name ? 'name' : to < from || Date.parse(to) - Date.parse(from) >= 90 * 86400000 ? 'to' : '';
    if (problem) {
      setInvalid(problem);
      fields.namedItem(problem).focus();
      return;
    }
    setPreview(capture ? { from, to } : { from, to, expires: form.get('expires'), name });
    prompt.current.showModal();
    prompt.current.scrollTop = 0;
  }
  function share() {
    if (disabled || !preview) return;
    const body = { action: capture ? 'capture' : 'consent', linkId: record.id, expectedRevision: record.revision, ...preview };
    setSending(true);
    void action.run(JSON.stringify(body), async commandId => {
      await client.linkCommand({ ...body, commandId });
      if (capture) setShared(true);
      else reportResult(record.id, 'active', 'Report shared.');
      await changed();
    }).finally(() => setSending(false));
  }
  return <details className="v-details v-report-dates">
    <summary>{t(capture ? 'Share another period' : 'Choose what to share')}</summary>
    <form className="v-details-body" onSubmit={review} onChange={() => { setShared(false); setInvalid(''); }}>
      <p className="v-muted">{t(capture
        ? 'Choose dates within your original report. Each report keeps the totals from the day you shared it.'
        : 'Your guardian sees your display name and totals for lessons started, checks passed and teacher reviews released. Your answers, questions and drafts stay private.')}</p>
      {!capture && <label>{t('Name on the report')}
        <input className="v-field" name="name" autoComplete="off" maxLength={60} required disabled={disabled}
          aria-invalid={invalid === 'name' || undefined} aria-describedby={invalid === 'name' ? errorId : undefined} />
      </label>}
      <div className="v-report-range">
        <label>{t('Start date')}<input className="v-field" type="date" name="from" required min={minimum} max={maximum} disabled={disabled} /></label>
        <label>{t('End date')}<input className="v-field" type="date" name="to" required min={minimum} max={maximum} disabled={disabled}
          aria-invalid={invalid === 'to' || undefined} aria-describedby={invalid === 'to' ? errorId : undefined} /></label>
      </div>
      {invalid && <p id={errorId} role="alert" className="v-error">{t(invalid === 'name'
        ? 'Enter a name for this report.' : 'Choose up to 90 days, starting with the earlier date.')}</p>}
      {!capture && <>
        <label>{t('Access ends at midnight (UTC)')}
          <input className="v-field" type="date" name="expires" min={utcDay(1)} max={expiry} defaultValue={expiry} required disabled={disabled} />
        </label>
        <label className="v-report-agreement">
          <input type="checkbox" disabled={disabled} required />
          <span>{t('I agree to share this report with {name}.', { name: record.guardianName })}</span>
        </label>
      </>}
      <ProductAction variant="primary" type="submit" disabled={disabled} busy={sending}>{t('Review report')}</ProductAction>
      {shared && <p className="v-muted" role="status">{t('Report shared.')}</p>}
    </form>
    <ConnectionDialog {...{ prompt, disabled, t }} confirm={t('Share report')} onConfirm={share}
      title={t('Share with {name}?', { name: record.guardianName })}
      description={t('Only your display name and totals for this period will be shared.')}>
      {preview && <>
        <strong>{preview.name ?? record.learnerName}</strong>
        <p>{displayDate(locale, preview.from)} – {displayDate(locale, preview.to)}</p>
        <p>{t('Access ends {date} (UTC)', { date: displayDate(locale, preview.expires ?? record.expiresAt) })}</p>
      </>}
    </ConnectionDialog>
  </details>;
}

const learnerDetails = {
  awaiting_guardian: 'Give this private reference only to your guardian.',
  pending_review: 'A reviewer will check your relationship before you choose what to share.',
  awaiting_consent: 'Your relationship is verified. You decide whether to share a progress report.',
  active: 'Your guardian can see the totals for this period.',
  closed: 'This connection no longer gives access to reports or questions.',
};

function LinkRecord({ record, parent, childPage, locale, client, action, changed, locked, student, message, reportResult }) {
  const t = classroomCopy(locale);
  const prompt = useRef(null);
  const heading = useRef(null);
  const [closing, setClosing] = useState(false);
  const name = parent ? record.learnerName : record.guardianName;
  const active = record.state === 'active';
  const closed = record.state === 'closed';
  const waiting = record.state === 'awaiting_guardian';
  const disabled = locked || action.pending;
  const Heading = student ? 'h3' : 'h2';
  useEffect(() => {
    if (message) heading.current?.focus();
  }, [message]);
  function revoke() {
    if (disabled) return;
    setClosing(true);
    void action.run('revoke:' + record.id, async commandId => {
      await client.revoke(record.id, { commandId, expectedRevision: record.revision });
      if (student) reportResult(record.id, 'closed', active ? 'Sharing ended.' : 'Request closed.');
      await changed();
    }).finally(() => setClosing(false));
  }
  return <li className={student ? 'v-guardian-record' : 'v-card grid min-w-0 gap-3'}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <Heading ref={heading} tabIndex={-1} className="break-words text-lg font-semibold">
          {name ?? (student ? t('Invitation from {date}', { date: displayDate(locale, record.createdAt) })
            : t(closed ? 'Closed connection' : 'Sharing request'))}
        </Heading>
        {!student && <p className="v-muted text-sm">{titles[record.state]}</p>}
      </div>
      {parent && active && <ProductAction to={guardianRoute('reports', { child: record.id })}>Open report</ProductAction>}
      {parent && childPage && closed && <ProductAction to={guardianRoute('reports', { child: record.id })}>View sharing status</ProductAction>}
    </div>
    {message && <p role="status">{t(message)}</p>}
    <p className="v-muted">{student ? t(learnerDetails[record.state]) : explanations[record.state]}</p>
    {record.period && <div className="v-report-period">
      <p>{displayDate(locale, record.period.from)} – {displayDate(locale, record.period.to)}</p>
      {!closed && record.expiresAt && <p className="v-muted">{t('Access ends {date} (UTC)', { date: displayDate(locale, record.expiresAt) })}</p>}
    </div>}
    {!childPage && !closed && <>
      {!parent && (record.state === 'awaiting_consent' || active) &&
        <ShareForm {...{ record, action, client, changed, locale, locked, t, reportResult }} capture={active} />}
      {!active && (student ? <>
        {waiting ? <InviteValue wrap value={record.id} label="Private sharing reference" action="Copy reference" t={t} />
          : <details className="v-details v-report-reference">
            <summary>{t('Private sharing reference')}</summary>
            <div className="v-details-body"><InviteValue wrap value={record.id} label="Private sharing reference" action="Copy reference" t={t} /></div>
          </details>}
      </> : <div className="grid min-w-0 gap-1">
        <p className="text-sm">Private sharing reference</p>
        <code className="break-all rounded-lg bg-[var(--v-soft)] p-2 text-sm select-all">{record.id}</code>
      </div>)}
      <ProductAction className="justify-self-start" variant="quiet" busy={closing} disabled={disabled} onClick={() => { prompt.current.showModal(); prompt.current.scrollTop = 0; }}>
        {t(active ? 'End sharing' : 'Close request')}
      </ProductAction>
      <ConnectionDialog {...{ prompt, disabled, t }} destructive onConfirm={revoke}
        title={t(active && !parent ? 'End sharing with {name}?' : active ? 'End sharing?' : 'Close this request?', { name })}
        description={t(active ? parent ? 'You will lose access to every report and question for this connection immediately.'
          : 'Your guardian will lose access to every report and question for this connection immediately.'
          : 'This request can no longer be used. You can start again with a new reference.')}
        confirm={t(active ? 'End sharing' : 'Close request')} />
    </>}
  </li>;
}

function ReviewForm({ record, action, client, locked }) {
  const navigate = useNavigate();
  function submit(event) {
    event.preventDefault();
    if (locked) return;
    const form = new FormData(event.currentTarget);
    const body = { action: 'review', linkId: record.id, expectedRevision: record.revision,
      proofRef: form.get('proof'), expires: form.get('expires') };
    void action.run(JSON.stringify(body), async commandId => {
      await client.linkCommand({ ...body, commandId });
      navigate(guardianRoute('links'), { replace: true });
    });
  }
  return <ProductPanel className="min-w-0" lang="en">
    <h2 className="text-xl font-semibold">Verify this relationship</h2>
    <p className="v-muted mt-2">Match both account references to the completed review before recording verification.</p>
    <dl className="grid gap-3 my-4">
      <div><dt className="v-muted text-sm">Learner account</dt><dd className="break-all">{record.learnerUid}</dd></div>
      <div><dt className="v-muted text-sm">Guardian account</dt><dd className="break-all">{record.guardianUid}</dd></div>
    </dl>
    <form className="grid gap-4" onSubmit={submit}>
      <label className="grid gap-1">Verification reference<input className="v-field" name="proof" pattern="proof_[A-Za-z0-9_\-]{16,100}" required /></label>
      <label className="grid gap-1">Verification expires (UTC)<input className="v-field" name="expires" type="date" required /></label>
      <label className="flex items-start gap-3"><input className="mt-1 shrink-0" type="checkbox" required />
        <span>I verified the relationship between these two accounts.</span></label>
      <div className="flex flex-wrap gap-2">
        <ProductAction type="submit" variant="primary" disabled={locked} busy={action.pending}>Record verification</ProductAction>
        <ProductAction to={guardianRoute('links')}>Return to connections</ProductAction>
      </div>
    </form>
  </ProductPanel>;
}

const sharingGroups = [
  ['awaiting_consent', 'Ready for your decision'],
  ['active', 'Sharing progress'],
  ['pending_review', 'Waiting for review'],
  ['awaiting_guardian', 'Waiting for a guardian'],
  ['closed', 'Closed connections'],
];

function SharingGroups({ items, result, ...props }) {
  const t = classroomCopy(props.locale);
  return sharingGroups.map(([state, label]) => {
    const records = items.filter(record => record.state === state);
    if (!records.length) return null;
    const id = 'sharing-' + state;
    return <section key={state} className={'v-guardian-group' + (state === 'closed' ? ' v-guardian-history' : '')}
      aria-labelledby={id}>
      <h2 id={id}>{t(label)}</h2>
      <ul>{records.map(record => <LinkRecord key={record.id + ':' + record.revision}
        record={record} message={record.id === result?.id && state === result.state ? result.text : null} {...props} />)}</ul>
    </section>;
  });
}

export default function GuardianConnections({ data, mode, account, locale, client, action, changed, selection, locked }) {
  const parent = account.identity === 'parent';
  const childPage = mode === 'children';
  const student = account.identity === 'student';
  const reviewer = account.account_features.guardian_review;
  const navigate = useNavigate();
  const t = classroomCopy(locale);
  const [params] = useSearchParams();
  const invite = !parent && params.get('invite') === 'guardian';
  const heading = useRef(null);
  const hasList = Boolean(data.list);
  const hasRecords = Boolean(data.list?.items.length);
  const inviteFirst = invite || !hasRecords;
  const [result, setResult] = useState(null);
  const reportResult = (id, state, text) => setResult({ id, state, text });
  const itemProps = { parent, childPage, locale, client, action, changed, locked, student, reportResult };
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (invite && hasList) heading.current?.focus();
  }, [invite, hasList]);
  const [requested, setRequested] = useState('');
  const [invitationId, setInvitationId] = useState(null);
  const invitation = data.list?.items.find(row => row.id === invitationId && row.state === 'awaiting_guardian');
  const [reference, setReference] = useState('');
  function request(event) {
    event.preventDefault();
    if (locked || action.pending) return;
    const body = parent ? { action: 'claim', linkId: reference.trim().toLowerCase() } : { action: 'invite' };
    setCreating(true);
    void action.run(JSON.stringify(body), async commandId => {
      const receipt = await client.linkCommand({ ...body, commandId });
      if (student) reportResult(receipt.id, 'awaiting_guardian', 'Your private sharing reference is ready.');
      else setInvitationId(parent ? null : receipt.id);
      setReference('');
      setRequested(parent ? 'Request sent for relationship review.' : 'Your private sharing reference is ready.');
      if (selection.after && student) navigate(guardianRoute('links'));
      await changed();
    }).finally(() => setCreating(false));
  }
  if (data.review) return <ReviewForm record={data.review} {...{ action, client, locked }} />;
  const invitationPanel = data.list && !childPage && <ProductPanel variant={student ? 'soft' : 'panel'}
      className={student ? 'v-guardian-invite' : 'grid gap-3'}>
      <h2 ref={heading} tabIndex={-1} lang={parent ? 'en' : locale} className="text-xl font-medium">{parent ? 'Request progress sharing' : t('Invite a guardian')}</h2>
      <p className="v-muted" lang={parent ? 'en' : locale}>{parent
        ? 'Enter the private sharing reference from the learner. Relationship review and the learner’s consent are required.'
        : t('Create a private reference for your guardian. You choose what to share after the relationship is reviewed.')}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={request}>
        {parent && <label className="grid min-w-0 flex-1 basis-52 gap-1">Private sharing reference
          <input className="v-field" value={reference} autoComplete="off" autoCapitalize="off" spellCheck="false" onChange={event => setReference(event.target.value)} maxLength={36} required />
        </label>}
        <ProductAction lang={parent ? 'en' : locale} type="submit" variant={student && hasRecords && !invite ? "secondary" : "primary"} disabled={locked || action.pending} busy={creating}>{parent ? 'Request sharing' : t('Create sharing reference')}</ProductAction>
      </form>
      {!student && (parent ? requested : invitation) && <p lang={parent ? 'en' : locale} role="status" className="v-muted">{parent ? requested : t(requested)}</p>}
      {!student && invitation && <div lang={locale}><InviteValue key={invitation.id} value={invitation.id} label="Private sharing reference" action="Copy reference" t={t} /></div>}
    </ProductPanel>;
  return <>
    {(!student || inviteFirst) && invitationPanel}
    {reviewer && !childPage && <details className="v-details" lang="en">
      <summary>Review a relationship</summary>
      <form className="v-details-body flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        navigate(guardianRoute('links', { review: String(form.get('review')).trim().toLowerCase() }));
      }}>
        <label className="grid min-w-0 flex-1 basis-52 gap-1">Request reference
          <input className="v-field" name="review" autoComplete="off" autoCapitalize="off" spellCheck="false" maxLength={36} required />
        </label>
        <ProductAction type="submit" disabled={locked}>Open review request</ProductAction>
      </form>
    </details>}
    {childPage && <ProductAction className="justify-self-start" to={guardianRoute('links')}>Manage sharing</ProductAction>}
    {student && data.list && <SharingGroups items={data.list.items} {...itemProps} result={result} />}
    {!student && data.list && (data.list.items.length ? <ul className="grid gap-3" aria-label={childPage ? 'Children and sharing status' : 'Sharing connections'}>
      {data.list.items.map(record => <LinkRecord key={record.id} record={record} {...itemProps} />)}
    </ul> : <ProductPanel><h2 className="font-semibold">{childPage ? 'No shared reports yet' : 'No sharing requests yet'}</h2>
      {childPage && <p className="v-muted mt-2">A report appears after relationship review and consent.</p>}
    </ProductPanel>)}
    {(selection.after || data.list?.next) && <div className="flex flex-wrap gap-2">
      {selection.after && <ProductAction to={guardianRoute(mode)}>{t('Newest connections')}</ProductAction>}
      {data.list?.next && <ProductAction to={guardianRoute(mode, { after: data.list.next })}>{t('Older connections')}</ProductAction>}
    </div>}
    {student && !inviteFirst && invitationPanel}
  </>;
}
