import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Rocket } from 'lucide-react';
import ProjectRunPanel from './ProjectRunPanel';
import ProductAction from '@/components/ui/ProductAction';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import '@/styles/project-deployments.css';

const issues = {
  deployment_review_stale: 'The project or active deployment changed. Open a new review.',
  deployment_review_expired: 'This review expired. Open a new review.',
  deployment_review_consumed: 'This review already produced a deployment.',
  deployment_artifact_unavailable: 'Run the saved revision with an HTML preview first.',
  deployment_current: 'Choose an earlier deployment to restore.',
  command_conflict: 'Refresh the release history before trying again.',
};
const unavailableStatus = error => [400, 401, 403, 404].includes(error?.status);

function ReviewDialog({ state, blocked, onClose, onConfirm, locale, id }) {
  const t = projectSourceCopy(locale);
  const initialReview = state?.review;
  const [approved, setApproved] = useState(false);
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function confirm(event) {
    event.preventDefault();
    if (sending.current || !approved || blocked || initialReview?.state !== 'ready') return;
    const command = pending ?? { deploymentId: crypto.randomUUID(), reviewId: id, artifactDigest: initialReview.artifactDigest };
    setPending(command);
    setNotice(null);
    setBusy(true);
    sending.current = true;
    try {
      await onConfirm(command, initialReview);
    } catch (failure) {
      if (!active.current) return;
      const rejected = issues[failure?.code] || unavailableStatus(failure);
      if (rejected) setPending(null);
      setNotice(issues[failure?.code] ?? (rejected
        ? 'This deployment is unavailable.' : 'Deployment readback was interrupted. Retry to verify the same release.'));
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  }

  const rollback = Boolean(initialReview?.rollbackOf);
  const title = rollback ? 'Review rollback' : 'Review deployment';
  const ready = initialReview?.state === 'ready' && state?.artifactHtml;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="v-deployment-dialog" lang={locale}>
      <DialogTitle>{t(title)}</DialogTitle>
      <DialogDescription>{t('The reviewed revision will become the active private release for this project.')}</DialogDescription>
      {state?.error ? <p role="alert">{t('The deployment review could not be opened.')}</p>
        : !initialReview ? <p role="status">{t('Opening deployment review…')}</p>
          : <div className="v-deployment-review">
            <h3>{initialReview.title}</h3>
            <dl className="v-deployment-metadata">
              <div><dt>{t('Project revision')}</dt><dd>{initialReview.projectRevision}</dd></div>
              <div><dt>{t('Source digest')}</dt><dd><code>{initialReview.sourceDigest}</code></dd></div>
              <div><dt>{t('Artifact digest')}</dt><dd><code>{initialReview.artifactDigest}</code></dd></div>
            </dl>
            {ready ? <form className="v-deployment-review" onSubmit={confirm}>
              <iframe className="v-deployment-frame" title={t('Artifact to deploy')} sandbox="" referrerPolicy="no-referrer" srcDoc={state.artifactHtml} />
              <label className="v-deployment-confirm">
                <input type="checkbox" checked={approved} disabled={busy} onChange={event => setApproved(event.target.checked)} />
                <span>{t('I reviewed revision {number} and its artifact.', { number: initialReview.projectRevision })}</span>
              </label>
              <div className="v-deployment-actions">
                <ProductAction type="submit" variant="primary" busy={busy} disabled={!approved || blocked}>
                  {t(pending ? 'Verify the same deployment' : rollback ? 'Confirm rollback' : 'Deploy revision {number}',
                    { number: initialReview.projectRevision })}
                </ProductAction>
                <ProductAction disabled={busy} onClick={onClose}>{t('Cancel')}</ProductAction>
              </div>
            </form> : <p role="status">{t(initialReview.state === 'deployed' ? issues.deployment_review_consumed
              : initialReview.state === 'expired' ? issues.deployment_review_expired : issues.deployment_review_stale)}</p>}
          </div>}
      {notice && <p role="alert" className="v-notice">{t(notice)}</p>}
    </DialogContent>
  </Dialog>;
}

export default function ProjectDelivery({ id, client, locale, seed, runId, head, blocked, onRun, runAnchor, runPosition, onRunPosition, reviewId, onReview }) {
  const deployments = client.deployments;
  const t = projectSourceCopy(locale);
  const heading = useId();
  const [history, setHistory] = useState(seed?.deployments ?? null);
  const [review, setReview] = useState(seed?.review ?? null);
  const [notice, setNotice] = useState(null);
  const [verified, setVerified] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const active = useRef(true);
  const preparingRef = useRef(null);
  const busy = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (!deployments) return;
    const controller = new AbortController();
    deployments.list(id, null, controller.signal).then(page => {
      if (!controller.signal.aborted) setHistory(page);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (unavailableStatus(error)) {
        setHistory(null);
        setVerified(null);
      }
      setNotice('Release history could not be loaded.');
    });
    return () => controller.abort();
  }, [deployments, id, refresh]);
  useEffect(() => {
    if (!deployments || !reviewId) return;
    const controller = new AbortController();
    deployments.review(id, reviewId, controller.signal).then(view => {
      if (!controller.signal.aborted) setReview(view);
    }).catch(() => {
      if (!controller.signal.aborted) setReview({ id: reviewId, error: true });
    });
    return () => controller.abort();
  }, [deployments, id, reviewId]);

  async function prepare(target) {
    if (!deployments || busy.current || blocked) return;
    const prev = preparingRef.current;
    const same = prev?.action === target.action &&
      (target.action === 'publish' ? prev.runId === target.runId : prev.deploymentId === target.deploymentId);
    const command = same ? prev : { ...target, reviewId: crypto.randomUUID() };
    preparingRef.current = command;
    busy.current = true;
    setPreparing(true);
    setNotice(null);
    try {
      const view = await deployments.prepare(id, command);
      if (active.current) {
        setReview(view);
        onReview(view.review.reviewId);
      }
      preparingRef.current = null;
    } catch (failure) {
      if (issues[failure?.code] || unavailableStatus(failure)) preparingRef.current = null;
      if (active.current) setNotice(issues[failure?.code] ?? 'The deployment review could not be opened.');
    } finally {
      busy.current = false;
      if (active.current) setPreparing(false);
    }
  }

  async function confirm(command, approvedReview) {
    const saved = await deployments.confirm(id, command, approvedReview);
    const result = await deployments.read(id, saved.deploymentId);
    if (result.deployment.ordinal !== saved.ordinal || result.deployment.reviewId !== saved.reviewId ||
        result.deployment.artifactDigest !== saved.artifactDigest || result.deployment.projectRevision !== saved.projectRevision)
      throw Error('Deployment readback did not match.');
    if (!active.current) return;
    setVerified(result.deployment);
    onReview(null);
    setRefresh(value => value + 1);
  }

  async function older() {
    if (!history?.nextBefore || loadingMore) return;
    setLoadingMore(true);
    setNotice(null);
    try {
      const page = await deployments.list(id, history.nextBefore);
      if (!active.current) return;
      if (page.activeId !== history.activeId) setRefresh(value => value + 1);
      else setHistory(previous => ({ ...previous, items: [...previous.items, ...page.items], nextBefore: page.nextBefore }));
    } catch {
      if (active.current) setNotice('Release history could not be loaded.');
    } finally {
      if (active.current) setLoadingMore(false);
    }
  }

  const view = (review?.review?.reviewId ?? review?.id) === reviewId ? review : null;
  return <>
    <ProjectRunPanel id={id} client={client.runs} apps={client.apps} locale={locale} seed={seed?.runs} selected={runId} head={head}
      blocked={blocked} onOpen={onRun} anchor={runAnchor} position={runPosition} onPosition={onRunPosition} reviewing={preparing}
      onReview={deployments ? run => prepare({ action: 'publish', runId: run.runId }) : undefined} />
    {deployments && <section id="project-releases-panel" className="v-card v-project-deployments" aria-labelledby={heading}>
      <div className="v-deployment-actions v-deployment-header">
        <div className="v-project-deployments-heading">
          <span className="v-project-deployments-mark" aria-hidden="true"><Rocket size={18} strokeWidth={1.75} /></span>
          <h2 id={heading}>{t('Release history')}</h2>
        </div>
        {history?.activeUrl && <ProductAction to={history.activeUrl} target="_blank" rel="noopener">{t('Open active release')}</ProductAction>}
      </div>
      {notice && <p className="v-notice" role="alert">{t(notice)}</p>}
      {verified && <p className="v-notice" role="status">
        {t('Deployment verified.')} <Link className="v-action-link" to={verified.url} target="_blank" rel="noopener">{t('Open verified release')}</Link>
      </p>}
      {history?.pendingReviewId && !reviewId && <ProductAction disabled={blocked || preparing} onClick={() => onReview(history.pendingReviewId)}>
        {t('Resume deployment review')}
      </ProductAction>}
      {history ? history.items.length ? <ol className="v-deployment-list">
        {history.items.map(item => <li key={item.deploymentId}
          data-active={item.deploymentId === history.activeId || undefined}
          data-rollback={Boolean(item.rollbackOf) || undefined}>
          <div className="v-deployment-copy">
            <Link className="v-action-link v-deployment-link" to={item.url} target="_blank" rel="noopener">
              {t('Deployment {number}', { number: item.ordinal })}
            </Link>
            <div className="v-deployment-meta v-muted text-sm">
              <span>{t('Revision {number}', { number: item.projectRevision })}</span>
              {item.deploymentId === history.activeId && <span className="v-deployment-tag" data-tone="active">{t('Active')}</span>}
              {item.rollbackOf && <span className="v-deployment-tag">{t('Rollback')}</span>}
            </div>
          </div>
          {item.deploymentId !== history.activeId && <ProductAction busy={preparing} disabled={blocked}
            onClick={() => prepare({ action: 'rollback', deploymentId: item.deploymentId })}>
            {t('Review rollback')}
          </ProductAction>}
        </li>)}
      </ol> : <p className="v-muted v-deployment-empty">{t('No deployed revisions yet.')}</p>
        : !notice && <p role="status">{t('Opening release history…')}</p>}
      <div className="v-deployment-actions">
        {history?.nextBefore && <ProductAction busy={loadingMore} onClick={older}>{t('Load earlier deployments')}</ProductAction>}
        <ProductAction onClick={() => { setNotice(null); setRefresh(value => value + 1); }}>{t('Refresh releases')}</ProductAction>
      </div>
    </section>}
    {deployments && reviewId && <ReviewDialog key={reviewId} id={reviewId} state={view} blocked={blocked}
      onClose={() => onReview(null)} onConfirm={confirm} locale={locale} />}
  </>;
}
