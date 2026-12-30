import { FileCheck2 } from 'lucide-react';
import { useMemo } from 'react';
import { useIsRestoring, useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { privacyCopy } from '@/lib/privacyCopy';
import { createPrivacyPolicyClient, privacyPolicyKey } from '@/services/privacyPolicyClient';
const labels = { auth_device: 'Account and device security', learning_text: 'Private learning text', source_files: 'Source files', billing_audit: 'Billing and audit records', model_artifacts: 'Model operation metadata', admission_proof: 'Admission and relationship proof', voice_transcript: 'Requested voice input', offline_pack: 'Offline learning packs', pilot_feedback: 'Reviewed pilot feedback' };
export default function ApprovedPrivacyPolicy({ accountId, locale = 'en' }) {
  const t = privacyCopy(locale);
  const restoring = useIsRestoring();
  const client = useMemo(() => createPrivacyPolicyClient({ getAccountId: () => firebaseAuth.currentProfile?.()?.id === accountId ? accountId : null }), [accountId]);
  const query = useQuery({
    queryKey: privacyPolicyKey(accountId),
    queryFn: ({ signal }) => client.read(signal),
    retry: false, retryOnMount: false, refetchOnMount: false, gcTime: 0,
  });
  const policy = query.isSuccess ? query.data : null;
  return <section className="max-w-2xl rounded-2xl border bg-white p-6" lang="en" aria-labelledby="approved-policy-title">
    <h2 id="approved-policy-title" className="text-lg font-medium"><FileCheck2 aria-hidden="true" />Approved data policy</h2>
    {query.isPending && <p role="status" className="v-muted mt-3">Checking the approved policy for your account…</p>}
    {query.isError && <><p role="alert" className="v-notice v-error mt-3">The approved policy is unavailable. Your records are preserved. Retry when your account connection is ready.</p><button type="button" className="mt-3 min-h-11 rounded-xl border px-4" disabled={restoring || query.isFetching} onClick={() => query.refetch()}>Retry policy</button></>}
    {policy && <>
      <p className="v-muted mt-3">Approved by {policy.approvedBy.name}, {policy.approvedBy.role}.</p>
      <p className="mt-3">Your existing records are preserved. There is no automatic purge or default use for model training.</p>
      <p className="v-muted mt-3">Under-18 activation remains blocked. Cloud deletion and verified guardian workflows are not available through this policy view.</p>
      <details className="privacy-purposes">
        <summary lang={locale}>{t('How we use your data')}</summary>
        <p className="v-muted">Records are preserved under your controls; lifecycle requests need their supported workflow.</p>
        <dl>{policy.dataClasses.map(c => <div key={c.dataClass}>
          <dt className="font-medium">{labels[c.dataClass]}</dt>
          <dd className="v-muted">{c.purpose}</dd>
        </div>)}</dl>
      </details>
      <details className="mt-5"><summary>Policy reference</summary><p className="v-muted mt-3 break-all">Version: {policy.policyVersion}</p><p className="v-muted mt-2 break-all">Policy digest: {policy.policyDigest}</p></details>
    </>}
  </section>;
}
