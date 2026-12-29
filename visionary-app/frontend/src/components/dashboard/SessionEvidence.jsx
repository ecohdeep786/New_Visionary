import { useEffect, useRef, useState } from 'react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';

const getAccountId = () => firebaseAuth.currentProfile()?.id;
const labels = {
  passed: 'Last assessed check passed',
  review: 'Last assessed check needs review',
  draft: 'Answer saved, awaiting submission',
  none: 'No assessed check to show',
};

export default function SessionEvidence({ accountId, workspaceId, sessionId, t }) {
  const [evidence, setEvidence] = useState(null);
  const [state, setState] = useState('closed');
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);
  const expanded = state !== 'closed';

  async function load(updateReceipt) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setState('loading');
    try {
      const { readSessionEvidence } = await import('@/services/learningEvidence');
      const result = await readSessionEvidence({ accountId, workspaceId, sessionId },
        { getAccountId, signal: controller.signal, updateReceipt });
      if (controller.signal.aborted) return;
      setEvidence(result);
      setState('ready');
    } catch {
      if (controller.signal.aborted) return;
      setEvidence(null);
      setState('error');
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }
  function toggle() {
    if (!expanded) return load();
    pending.current?.abort();
    pending.current = null;
    setState('closed');
    setEvidence(null);
  }
  return <div>
    <ProductAction variant="quiet" aria-expanded={expanded} onClick={toggle}>
      {t(expanded ? 'Hide progress details' : 'Show progress details')}
    </ProductAction>
    {expanded && <div className="v-muted" aria-live="polite">
      {state === 'loading' && <p>{t('Checking…')}</p>}
      {state === 'error' && <>
        <p>{t('Couldn’t confirm this session’s progress. Reopen the lesson or try again.')}</p>
        <ProductAction variant="quiet" onClick={() => load()}>{t('Try again')}</ProductAction>
      </>}
      {state === 'ready' && evidence && <>
        <p>{t(labels[evidence.result])}</p>
        {evidence.practice && <p>{t('{correct} of {count} practice answers correct', evidence.practice)}
          {evidence.practice.due && <> · {t('Practice due')}</>}</p>}
        {evidence.estimate && <>
          <p>{t('Estimated familiarity {percent}% · Assessed checks included {count}', evidence.estimate)}</p>
          <p>{t('Model {model} · Revision {revision}', evidence.estimate)}</p>
        </>}
        {evidence.updateReceipt && <ProductAction variant="quiet" onClick={() => load(evidence.updateReceipt)}>
          {t('Include this check in my estimate')}
        </ProductAction>}
      </>}
    </div>}
  </div>;
}
