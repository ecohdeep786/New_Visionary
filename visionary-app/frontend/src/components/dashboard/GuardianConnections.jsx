import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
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

function SharingDates({ maximum, withExpiry }) {
  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid min-w-0 gap-1">Period start<input className="v-field" type="date" name="from" required /></label>
      <label className="grid min-w-0 gap-1">Period end<input className="v-field" type="date" name="to" required /></label>
    </div>
    {withExpiry && <label className="grid min-w-0 gap-1">Sharing expires (UTC)
      <input className="v-field" type="date" name="expires" max={maximum} defaultValue={maximum} required />
    </label>}
  </>;
}

function ShareForm({ record, action, client, changed, capture = false }) {
  const [success, setSuccess] = useState(false);
  const submit = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = { from: form.get('from'), to: form.get('to') };
    if (!capture) Object.assign(values, { expires: form.get('expires'), name: form.get('name') });
    const body = { action: capture ? 'capture' : 'consent', linkId: record.id, expectedRevision: record.revision, ...values };
    void action.run(JSON.stringify(body), async commandId => {
      await client.linkCommand({ ...body, commandId });
      setSuccess(true);
      await changed();
    });
  };
  return <details className="v-details">
    <summary>{capture ? 'Share another period' : 'Choose what to share'}</summary>
    <form className="v-details-body grid gap-4" onSubmit={submit}>
      <p className="v-muted">{capture
        ? 'Choose a period within the consent dates. Each period keeps the totals that were captured when you shared it.'
        : 'Your guardian will see your chosen display name and totals from this period. Your private questions, answers and drafts stay in your account.'}</p>
      {!capture && <label className="grid gap-1">Name to show on reports<input className="v-field" name="name" maxLength={60} required /></label>}
      <SharingDates maximum={record.reviewExpiresAt?.slice(0,10)} withExpiry={!capture} />
      {!capture && <label className="flex items-start gap-3"><input className="mt-1 shrink-0" type="checkbox" required />
        <span>I agree to share this report with {record.guardianName} for the selected dates.</span>
      </label>}
      <ProductAction className="justify-self-start" variant="primary" type="submit" busy={action.pending}>
        {capture ? 'Capture and share' : 'Consent and share report'}
      </ProductAction>
      {success && <p className="v-muted" role="status">Report shared.</p>}
    </form>
  </details>;
}

function LinkRecord({ record, parent, childPage, locale, client, action, changed }) {
  const [confirm, setConfirm] = useState(false);
  const name = parent ? record.learnerName : record.guardianName;
  function revoke() {
    void action.run('revoke:' + record.id, async commandId => {
      await client.revoke(record.id, { commandId, expectedRevision: record.revision });
      setConfirm(false);
      await changed();
    });
  }
  return <li className="v-card grid min-w-0 gap-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="break-words text-lg font-semibold">{name ?? (record.state === 'closed' ? 'Closed connection' : 'Sharing request')}</h2>
        <p className="v-muted text-sm">{titles[record.state]}</p>
      </div>
      {parent && record.state === 'active' && <ProductAction to={guardianRoute('reports', { child: record.id })}>Open report</ProductAction>}
      {parent && childPage && record.state === 'closed' && <ProductAction to={guardianRoute('reports', { child: record.id })}>View sharing status</ProductAction>}
    </div>
    <p className="v-muted">{explanations[record.state]}</p>
    {record.period && <p className="text-sm">
      {displayDate(locale, record.period.from)} – {displayDate(locale, record.period.to)}
      {record.expiresAt && <> · Sharing ends {displayDate(locale, record.expiresAt)}</>}
    </p>}
    {!childPage && record.state !== 'closed' && <>
      {record.state !== 'active' && <div className="grid min-w-0 gap-1">
        <p className="text-sm">Private sharing reference</p>
        <code className="break-all rounded-lg bg-[var(--v-soft)] p-2 text-sm select-all">{record.id}</code>
      </div>}
      {!parent && record.state === 'awaiting_consent' && <ShareForm {...{ record, action, client, changed }} />}
      {!parent && record.state === 'active' && <ShareForm {...{ record, action, client, changed }} capture />}
      {confirm ? <div className="v-notice grid gap-3">
        <p>{record.state === 'active' ? 'End sharing? The guardian will immediately lose access to every report and question for this connection.' : 'Close this sharing request?'}</p>
        <div className="flex flex-wrap gap-2">
          <ProductAction variant="danger" busy={action.pending} onClick={revoke}>{record.state === 'active' ? 'Confirm end sharing' : 'Confirm close request'}</ProductAction>
          <ProductAction onClick={() => setConfirm(false)}>Keep connection</ProductAction>
        </div>
      </div> : <ProductAction className="justify-self-start" variant="quiet" onClick={() => setConfirm(true)}>
        {record.state === 'active' ? 'End sharing' : 'Close request'}
      </ProductAction>}
    </>}
  </li>;
}

function ReviewForm({ record, action, client }) {
  const navigate = useNavigate();
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = { action: 'review', linkId: record.id, expectedRevision: record.revision,
      proofRef: form.get('proof'), expires: form.get('expires') };
    void action.run(JSON.stringify(body), async commandId => {
      await client.linkCommand({ ...body, commandId });
      navigate(guardianRoute('links'), { replace: true });
    });
  }
  return <ProductPanel className="min-w-0">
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
        <ProductAction type="submit" variant="primary" busy={action.pending}>Record verification</ProductAction>
        <ProductAction to={guardianRoute('links')}>Return to connections</ProductAction>
      </div>
    </form>
  </ProductPanel>;
}

export default function GuardianConnections({ data, mode, account, locale, client, action, changed, selection }) {
  const parent = account.identity === 'parent';
  const childPage = mode === 'children';
  const reviewer = account.account_features.guardian_review;
  const navigate = useNavigate();
  const [requested, setRequested] = useState('');
  const [reference, setReference] = useState('');
  function request(event) {
    event.preventDefault();
    const body = parent ? { action: 'claim', linkId: reference.trim().toLowerCase() } : { action: 'invite' };
    void action.run(JSON.stringify(body), async commandId => {
      await client.linkCommand({ ...body, commandId });
      setReference('');
      setRequested(parent ? 'Request sent for relationship review.' : 'Your private sharing reference is ready.');
      await changed();
    });
  }
  if (data.review) return <ReviewForm record={data.review} {...{ action, client }} />;
  return <>
    {data.list && !childPage && <ProductPanel className="grid gap-3">
      <h2 className="text-xl font-semibold">{parent ? 'Request progress sharing' : 'Share with a guardian'}</h2>
      <p className="v-muted">{parent
        ? 'Enter the private sharing reference from the learner. Relationship review and the learner’s consent are required.'
        : 'Create a private reference for your guardian. You choose the dates and see exactly what will be shared after review.'}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={request}>
        {parent && <label className="grid min-w-0 flex-1 basis-52 gap-1">Private sharing reference
          <input className="v-field" value={reference} autoComplete="off" autoCapitalize="off" spellCheck="false" onChange={event => setReference(event.target.value)} maxLength={36} required />
        </label>}
        <ProductAction type="submit" variant="primary" busy={action.pending}>{parent ? 'Request sharing' : 'Create sharing reference'}</ProductAction>
      </form>
      {requested && <p role="status" className="v-muted">{requested}</p>}
    </ProductPanel>}
    {reviewer && !childPage && <details className="v-details">
      <summary>Review a relationship</summary>
      <form className="v-details-body flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        navigate(guardianRoute('links', { review: String(form.get('review')).trim().toLowerCase() }));
      }}>
        <label className="grid min-w-0 flex-1 basis-52 gap-1">Request reference
          <input className="v-field" name="review" autoComplete="off" autoCapitalize="off" spellCheck="false" maxLength={36} required />
        </label>
        <ProductAction type="submit">Open review request</ProductAction>
      </form>
    </details>}
    {childPage && <ProductAction className="justify-self-start" to={guardianRoute('links')}>Manage sharing</ProductAction>}
    {data.list && (data.list.items.length ? <ul className="grid gap-3" aria-label={childPage ? 'Children and sharing status' : 'Sharing connections'}>
      {data.list.items.map(record => <LinkRecord key={record.id} {...{ record, parent, childPage, locale, client, action, changed }} />)}
    </ul> : <ProductPanel><h2 className="font-semibold">{childPage ? 'No shared reports yet' : 'No sharing requests yet'}</h2>
      {childPage && <p className="v-muted mt-2">A report appears after relationship review and consent.</p>}
    </ProductPanel>)}
    <div className="flex flex-wrap gap-2">
      {selection.after && <ProductAction to={guardianRoute(mode)}>Newest connections</ProductAction>}
      {data.list?.next && <ProductAction to={guardianRoute(mode, { after: data.list.next })}>Older connections</ProductAction>}
    </div>
  </>;
}
