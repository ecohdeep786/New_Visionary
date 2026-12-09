import ProductAction from '@/components/ui/ProductAction';

const privacyLabels = {
  auth_device: 'Sign-in and devices',
  learning_text: 'Learning activity',
  source_files: 'Source files',
  billing_audit: 'Billing and audit records',
  model_artifacts: 'Model operation records',
  admission_proof: 'Verification records',
  voice_transcript: 'Voice and transcript records',
  offline_pack: 'Offline resources',
  pilot_feedback: 'Pilot feedback',
};

const accessLabels = { owner: 'Account owner', operator: 'Authorized operator', service: 'Authorized service' };
const retentionLabels = {
  owner_controlled: 'Owner-controlled retention',
  ephemeral: 'Temporary processing',
  bounded_days: 'Retention period of {days} days',
  legal_hold: 'Legal hold',
};

export default function WorkspaceInvitationReview({ access, operation, t, onCheck, onRequest, onAcknowledge }) {
  if (access.state === 'verify_email') {
    return <div className="membership-invite-status space-y-3">
      <p>{t('Verify the email address on your account before accepting an invitation.')}</p>
      <ProductAction onClick={onCheck} disabled={Boolean(operation)}>{t('Check again')}</ProductAction>
    </div>;
  }
  if (access.state === 'age_review_required') {
    return <section className="membership-invite-status space-y-3" aria-labelledby="workspace-age-review">
      <h2 id="workspace-age-review" className="font-medium">{t('Adult verification')}</h2>
      {access.reference ? <>
        <p>{t('Give your designated reviewer this reference to complete verification.')}</p>
        <dl><dt>{t('Verification reference')}</dt><dd className="break-all font-mono">{access.reference}</dd></dl>
        <ProductAction onClick={onCheck} disabled={Boolean(operation)}>{t('Check verification status')}</ProductAction>
      </> : <>
        <p>{t('A reviewer must confirm that you are 18 or older before you can use workspace invitations.')}</p>
        <ProductAction onClick={onRequest} disabled={Boolean(operation)}>{t(operation === 'age-review' ? 'Checking…' : 'Request age verification')}</ProductAction>
      </>}
    </section>;
  }
  if (access.state !== 'policy_review_required') return null;
  const { policy } = access;
  return <section className="membership-invite-status space-y-4" aria-labelledby="workspace-policy-review">
    <h2 id="workspace-policy-review" className="font-medium">{t('Review the approved privacy policy')}</h2>
    <p className="break-words">{t('Policy version {version}', { version: policy.policyVersion })}</p>
    <p>{t('Self-service invitation access requires an age of {age} or older.', { age: policy.admission.minimumSelfServeAge })}</p>
    <dl className="space-y-4 break-words">
      {policy.classes.map(item => <div key={item.dataClass}>
        <dt className="font-medium">{t(privacyLabels[item.dataClass] || item.dataClass)}</dt>
        <dd>{item.purpose}</dd>
        <dd>{t('Access')} · {t(accessLabels[item.access])}</dd>
        <dd>{t(retentionLabels[item.retention.mode], { days: item.retention.days })} · {item.retention.rationale}</dd>
        {item.retention.mode === 'legal_hold' && <dd>{t('Authority reference')} · {item.retention.authorityRef}</dd>}
        <dd>{t('Recorded fields')} · {item.permittedFields.join(', ')}</dd>
      </div>)}
    </dl>
    <ProductAction onClick={onAcknowledge} disabled={Boolean(operation)}>
      {t(operation === 'policy-review' ? 'Checking…' : 'Acknowledge privacy policy')}
    </ProductAction>
  </section>;
}
