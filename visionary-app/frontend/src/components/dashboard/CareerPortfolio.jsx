import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ProductAction from '@/components/ui/ProductAction';
import { useCareerAction } from '@/hooks/useCareerAction';
import { WorkspaceWriteContext, workspaceWriteAllowed } from '@/lib/workspaceWrites';
import { BuildPinPicker } from '@/components/dashboard/CareerSourcePicker';
import PortfolioVersion from '@/components/dashboard/PortfolioVersion';
import { portfolioURL } from '@/services/careerClient';

function ShareDetails({ item, t, dates, id }) {
  const time = dates.format(new Date(item.createdAt));
  return <div id={id} className="grid min-w-0 gap-1 break-words">
    <h3 className="font-semibold">{item.title}</h3>
    {!item.revokedAt && <p>{item.recipientName
      ? t('Shared with {name}', { name: item.recipientName })
      : t('Recipient name unavailable')}</p>}
    <p className="v-muted text-sm">{t('Revision {number}', { number: item.revision })} · {t(item.revokedAt ? 'Revoked' : 'Active')}</p>
    <time className="v-muted text-sm" dateTime={item.createdAt}>{t('Shared {time} UTC', { time })}</time>
    <p className="v-muted text-sm">{t('Link ID')} <bdi dir="ltr" className="break-all">{item.id}</bdi></p>
  </div>;
}

function ShareConfirmation({ t, dates, confirmation, onClose, onAccept, pending, readOnly, notice }) {
  const dialog = useRef(null);
  const description = useId();
  useEffect(() => {
    if (confirmation && !dialog.current.open) dialog.current.showModal();
    if (!confirmation && dialog.current.open) dialog.current.close();
  }, [confirmation]);
  const sharing = confirmation?.kind === 'share';
  const title = t(sharing ? 'Share this revision?' : 'Revoke access?');
  return <dialog ref={dialog} className="v-card v-classroom-dialog" aria-label={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); if (!pending) onClose(); }}>
    <h2 className="text-lg font-semibold">{title}</h2>
    <p>{sharing
      ? t('This account will be able to open the saved project description and source files in the preview.')
      : t('The recipient will lose access to this portfolio link.')}</p>
    {sharing ? <p id={description} className="font-medium break-words">{confirmation.recipient}</p>
      : confirmation && <ShareDetails id={description} item={confirmation.item} t={t} dates={dates} />}
    {readOnly && <p role="status">{t('Wait for your saved goals to be checked before changing access.')}</p>}
    {notice && <p role="alert">{t(notice)}</p>}
    <div className="v-classroom-actions">
      <ProductAction autoFocus disabled={pending} onClick={onClose}>{t('Cancel')}</ProductAction>
      <ProductAction variant="primary" busy={pending} disabled={readOnly}
        onClick={onAccept}>{t(sharing ? 'Confirm share' : 'Confirm revoke')}</ProductAction>
    </div>
  </dialog>;
}

function CopyPortfolioLink({ id, t }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = shown ? new URL(portfolioURL(id), window.location.origin).href : '';
  async function copy() {
    const url = new URL(portfolioURL(id), window.location.origin).href;
    setShown(true);
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setCopied(false); }
  }
  return <div className="grid gap-2 min-w-0">
    <ProductAction className="justify-self-start" onClick={copy}>{t('Copy recipient link')}</ProductAction>
    {shown && <input className="v-field" aria-label={t('Recipient link')} value={link} readOnly onFocus={event => event.target.select()} />}
    {copied && <p role="status" className="v-muted text-sm">{t('Link copied')}</p>}
  </div>;
}

export default function CareerPortfolio({ t, locale = 'en', scope, id, client, draft, ready, panel, reload }) {
  const { portfolio: pin, recipient } = draft.value;
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' });
  const writeStatus = useContext(WorkspaceWriteContext);
  const action = useCareerAction();
  const paging = useCareerAction();
  const [confirmation, setConfirmation] = useState(null);
  const [reviewed, setReviewed] = useState(null);
  const [earlier, setEarlier] = useState(null);
  const shares = earlier?.firstPage === panel.shares ? earlier.shares : panel.shares;
  const pinKey = pin && pin.projectId + ':' + pin.revision;
  const preview = useQuery({
    queryKey: [...scope, 'portfolio-preview', pinKey],
    queryFn: ({ signal }) => client.preview(pin, signal),
    enabled: Boolean(pin && reviewed === pinKey), retry: false,
  });
  const shown = reviewed === pinKey && preview.isSuccess && !preview.isPaused ? preview.data : null;
  const change = patch => draft.setValue(current => ({ ...current, ...patch }));
  const cancel = () => setConfirmation(null);
  function confirm(event) {
    event.preventDefault();
    if (!shown || !ready || !recipient.trim() || !workspaceWriteAllowed(writeStatus)) return;
    setConfirmation({ kind: 'share', recipient: recipient.trim(), pin, digest: shown.digest });
  }
  async function apply() {
    const current = confirmation;
    if (!current || !workspaceWriteAllowed(writeStatus)) return;
    const key = current.kind === 'share' ? 'share:' + current.digest + ':' + current.recipient : 'revoke:' + current.item.id;
    await action.run(key, async commandId => {
      if (current.kind === 'share') {
        await client.share({ goalId: id, commandId, pin: current.pin, digest: current.digest, recipient: current.recipient });
      } else await client.revoke(current.item.id, { commandId });
      await reload();
      setConfirmation(null);
    });
  }
  function older() {
    void paging.run(shares.next, async () => {
      const next = await client.shares(id, shares.next);
      setEarlier({ firstPage: panel.shares, shares: { ...next, items: [...shares.items, ...next.items] } });
    });
  }
  return <>
    <form className="v-card grid gap-4" onSubmit={confirm}>
      <h2 className="text-lg font-semibold">{t('Share a saved project')}</h2>
      <BuildPinPicker t={t} scope={scope} client={client} sources={panel.sources} pin={pin} readOnly={draft.readOnly}
        onChange={portfolio => change({ portfolio })} />
      <ProductAction className="justify-self-start" disabled={!pin} busy={Boolean(pin && reviewed === pinKey && preview.isFetching)}
        onClick={() => reviewed === pinKey ? preview.refetch() : setReviewed(pinKey)}>{t('Preview revision')}</ProductAction>
      {preview.isError && reviewed === pinKey && <p role="alert">{t('This saved revision could not be opened.')}</p>}
      {shown && <PortfolioVersion key={shown.digest} snapshot={shown.snapshot} revision={shown.revision} t={t} />}
      <label className="grid gap-1 text-sm font-medium">{t('Recipient email')}
        <input type="email" required className="v-field" value={recipient} maxLength={254} readOnly={draft.readOnly}
          onChange={event => change({ recipient: event.target.value })} />
      </label>
      <p className="v-muted">{t('The link opens for the verified account you choose.')}</p>
      <ProductAction className="justify-self-start" variant="primary" type="submit"
        disabled={!shown || !ready || !recipient.trim() || action.pending}>{t('Share revision')}</ProductAction>
    </form>
    {action.notice && !confirmation && <p role="alert" className="v-notice">{t(action.notice)}</p>}
    <section className="v-card grid gap-3" aria-label={t('Portfolio links')}>
      <h2 className="text-lg font-semibold">{t('Portfolio links')}</h2>
      {shares.items.length ? <ul className="grid gap-3">{shares.items.map(item => <li className="v-notice grid gap-2 min-w-0" key={item.id}>
        <ShareDetails id={'portfolio-share-' + item.id} item={item} t={t} dates={dates} />
        {!item.revokedAt && <>
          <div className="flex flex-wrap gap-2">
            <ProductAction to={portfolioURL(item.id)}>{t('Open shared view')}</ProductAction>
            <ProductAction disabled={draft.readOnly} aria-describedby={'portfolio-share-' + item.id}
              onClick={() => setConfirmation({ kind: 'revoke', item })}>{t('Revoke access')}</ProductAction>
          </div>
          <CopyPortfolioLink id={item.id} t={t} />
        </>}
      </li>)}</ul> : <p className="v-muted">{t('No portfolio links yet.')}</p>}
      {shares.next && <ProductAction className="justify-self-start" busy={paging.pending} onClick={older}>{t('Older links')}</ProductAction>}
      {paging.notice && <p role="alert">{t(paging.notice)}</p>}
    </section>
    <ShareConfirmation t={t} dates={dates} confirmation={confirmation} onClose={cancel} onAccept={apply}
      pending={action.pending} readOnly={draft.readOnly} notice={action.notice} />
  </>;
}
