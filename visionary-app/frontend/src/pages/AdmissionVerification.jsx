import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { authErrorMessage } from '@/lib/authErrors';
import OnboardingLayout from '@/components/onboarding/OnboardingLayout';
import { primaryBtnAutoClass } from '@/components/auth/AuthUI';

const referencePattern = /^admission_[A-Za-z0-9_-]{24}$/;
const proofPattern = /^proof_[A-Za-z0-9_-]{16,100}$/;
const field = 'mt-1 block min-h-12 w-full rounded-xl border border-[#d2d2d7] bg-white px-3 text-sm';
const secondary = 'min-h-11 text-sm font-medium text-[#0066cc] hover:underline disabled:opacity-50';
const linkStatus = {
  offer: 'This reference is ready for a guardian request.',
  requested: 'The relationship is waiting for independent review.',
  approved: 'The relationship was verified. The guardian can confirm consent.',
  linked: 'Guardian consent is active.',
  revoked: 'Guardian consent was withdrawn.',
  renewal_required: 'The guardian connection needs a new review.',
};

export default function AdmissionVerification() {
  const { account, serverSession } = useAuth();
  return <Verification key={account?.id} account={account} initialConnections={serverSession?.admissionConnections} />;
}

function Verification({ account, initialConnections }) {
  const { checkUserAuth } = useAuth();
  const [reference, setReference] = useState('');
  const [connections, setConnections] = useState(initialConnections);
  const [openCase, setOpenCase] = useState(null);
  const [proof, setProof] = useState('');
  const [expiration, setExpiration] = useState('');
  const [age, setAge] = useState('');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const lock = useRef(false);
  const attempt = useRef(null);
  const reviewer = account.account_features?.admission_review === true;
  const ownAgeReview = ['guardian', 'adult'].includes(account.admission?.purpose) ? account.admission : null;
  const adult = account.admission?.classification === 'adult' && account.admission.status === 'admitted';
  const title = reviewer ? 'Review student verification' : 'Verify a student account';

  const call = (action, payload) => firebaseAuth.admission(action, payload, account.id);
  async function run(action) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setProblem('');
    try { await action(); }
    catch (error) { setProblem(authErrorMessage(error, 'We couldn’t confirm verification. Try again.')); }
    finally { lock.current = false; setPending(false); }
  }

  async function loadCase(value) {
    const state = await call('case', { reference: value });
    setOpenCase({ reference: value, state });
    return state;
  }

  const start = () => run(async () => {
    await call('request', { purpose: 'guardian' });
    await refresh();
  });

  async function refresh() {
    const profile = await checkUserAuth({ quiet: true, passive: true });
    if (!profile || profile.id !== account.id || profile.admission?.status === 'unavailable') {
      throw Object.assign(new Error('Verification unavailable.'), { code: 'admission_unavailable' });
    }
  }

  const open = value => run(async () => {
    setWithdrawing(false);
    setProof('');
    setExpiration('');
    setAge('');
    setOpenCase(null);
    await loadCase(value);
  });

  async function loadConnections(after) {
    const page = await firebaseAuth.admissionConnections(account.id, after);
    setConnections(previous => ({ items: after ? [...(previous?.items ?? []), ...page.items] : page.items, next: page.next }));
  }

  function submit(operation, payload = {}) {
    if (!openCase) return;
    return run(async () => {
      const { reference: selected, state } = openCase;
      const ageOperation = operation.startsWith('age.');
      const field = ageOperation ? 'ageRevision' : 'linkRevision';
      const input = { reference: selected, operation, expectedRevision: state[field], payload };
      const fingerprint = JSON.stringify(input);
      if (attempt.current?.fingerprint === fingerprint) {
        const latest = await loadCase(selected);
        if (latest[field] !== input.expectedRevision) {
          attempt.current = null;
          throw Object.assign(new Error('Verification changed.'), { code: 'admission_changed' });
        }
      } else attempt.current = { fingerprint, commandId: crypto.randomUUID() };
      try {
        const receipt = await call('command', { ...input, commandId: attempt.current.commandId });
        const current = await loadCase(selected);
        attempt.current = null;
        if (current[field] !== receipt.revision) throw Object.assign(new Error('Verification changed.'), { code: 'admission_changed' });
        setWithdrawing(false);
        setProof('');
        if (current.scope === 'guardian') await loadConnections();
      } catch (error) {
        if (error?.status && error.status < 500) attempt.current = null;
        throw error;
      }
    });
  }

  const state = openCase?.state;
  const currentRelationship = state?.relationship && state?.linkState && state.linkState !== 'revoked';
  const canConnect = adult && state?.scope === 'guardian' && (state.status === 'offer' || state.linkState === 'revoked');
  const canConfirm = adult && currentRelationship && state.linkState === 'approved';
  const canWithdraw = currentRelationship || reviewer && state?.scope === 'reviewer' && state.linkState && state.linkState !== 'revoked';
  const canReview = state?.scope === 'reviewer';
  const proofReady = proofPattern.test(proof.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(expiration);
  const proofPayload = () => ({ evidenceRef: proof.trim(), expiresAt: new Date(expiration + 'T00:00:00Z').toISOString() });

  return <OnboardingLayout title={title} subtitle={reviewer ? 'Open a supplied reference to record completed verification.' :
    'Confirm a verified guardian connection so the learner can finish setup.'} illustration="shield" showNav={false}
    accountEmail={account.email || account.phone_number} isSubmitting={pending}>
    <Link className={secondary + ' inline-flex items-center'} to={account.onboarding_complete ? '/dashboard/home' : '/onboarding'}>
      {account.onboarding_complete ? 'Back to Home' : 'Back to account setup'}
    </Link>
    {problem && <p role="alert" className="mt-3 rounded-xl bg-[#fce8e6] p-4 text-sm text-[#b3261e]">{problem}</p>}
    {account.account_features?.admission ? <div className="mt-4 grid gap-6">
      {!reviewer && !adult && <section aria-labelledby="guardian-own">
        <h2 id="guardian-own" className="font-medium">Verify your age range</h2>
        {ownAgeReview?.reference ? <>
          <p className="mt-2 text-sm leading-6">Give your designated reviewer this reference to record your verified age range.</p>
          <p className="mt-2 break-all rounded-xl bg-[#f5f5f7] p-3 font-mono text-sm">{ownAgeReview.reference}</p>
          <button className={secondary} type="button" onClick={() => run(refresh)}>Check status</button>
        </> : <>
          <p className="mt-2 text-sm leading-6">An independent reviewer must confirm that you are 18 or older before you can connect.</p>
          <button className={primaryBtnAutoClass + ' mt-4'} type="button" onClick={start}>Request age review</button>
        </>}
      </section>}
      {(reviewer || adult) && <section aria-labelledby="admission-case-title">
        <h2 id="admission-case-title" className="font-medium">Open a verification case</h2>
        <label htmlFor="admission-reference" className="mt-3 block text-sm">Verification reference</label>
        <input id="admission-reference" className={field} autoComplete="off" spellCheck={false} maxLength={34}
          value={reference} onChange={event => { setReference(event.target.value); setOpenCase(null); }} />
        <button className={secondary} type="button" disabled={!referencePattern.test(reference.trim())} onClick={() => open(reference.trim())}>Open case</button>
      </section>}
      {!reviewer && (ownAgeReview?.purpose === 'guardian' || adult) && <section aria-labelledby="saved-connections">
        <h2 id="saved-connections" className="font-medium">Saved connections</h2>
        {connections?.items?.length > 0 && <ul className="mt-2 grid gap-2">
          {connections.items.map(row => <li key={row.reference} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f5f5f7] px-3">
            <span className="text-sm">Reference ending {row.reference.slice(-6)}</span>
            <button type="button" className={secondary} onClick={() => open(row.reference)}>Open connection</button>
          </li>)}
        </ul>}
        {connections?.next && <button type="button" className={secondary} onClick={() => run(() => loadConnections(connections.next))}>More connections</button>}
        <button type="button" className={secondary} onClick={() => run(() => loadConnections())}>Refresh connections</button>
      </section>}
      {state && <section aria-labelledby="admission-progress" className="grid gap-3 rounded-xl border border-[#d2d2d7] p-4">
        <h2 id="admission-progress" className="font-medium">{{ guardian: 'Adult guardian verification', adult: 'Adult account verification', learner: 'Student verification' }[state.purpose]}</h2>
        <p role="status" className="text-sm">{linkStatus[state.status] || linkStatus[state.linkState] ||
          (state.status === 'admitted' ? 'Account verification is complete.' :
            state.status === 'pending_guardian' ? 'Waiting for a guardian connection.' : 'Age review is pending.')}</p>
        {canConnect && <button className={primaryBtnAutoClass} type="button" onClick={() => submit('link.request')}>Request connection</button>}
        {canConfirm && <>
          <p className="text-sm leading-6">Confirm that you consent to the verified learner activating a Visionary workspace. You can withdraw this consent here.</p>
          <button className={primaryBtnAutoClass} type="button" onClick={() => submit('link.confirm')}>Confirm guardian consent</button>
        </>}
        {canReview && <>
          <p className="text-sm">Verified age range · {state.classification === 'adult' ? '18 or older' : state.classification === 'minor' ? 'Under 18' : 'Pending'}</p>
          <div><label htmlFor="age-reviewed" className="text-sm">Age range reviewed</label>
            <select id="age-reviewed" className={field} value={age} onChange={event => setAge(event.target.value)}>
              <option value="">Choose a verified age range</option>
              <option value="adult">18 or older</option><option value="minor">Under 18</option>
            </select>
          </div>
          <div><label htmlFor="proof-reviewed" className="text-sm">Completed review reference</label>
            <input id="proof-reviewed" className={field} maxLength={106} value={proof} onChange={event => setProof(event.target.value)} />
          </div>
          <div><label htmlFor="review-expiration" className="text-sm">Review expires on</label>
            <input id="review-expiration" className={field} type="date" value={expiration} onChange={event => setExpiration(event.target.value)} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button className={secondary} type="button" disabled={!proofReady || !age}
              onClick={() => submit('age.assure', { classification: age, ...proofPayload() })}>Record age review</button>
            {state.linkState === 'requested' && <button className={secondary} type="button" disabled={!proofReady}
              onClick={() => submit('link.review', proofPayload())}>Record relationship review</button>}
            {state.classification && <button className={secondary} type="button" onClick={() => submit('age.revoke')}>Withdraw age assurance</button>}
          </div>
        </>}
        {canWithdraw && (withdrawing ? <div className="flex flex-wrap gap-3">
          <p className="w-full text-sm leading-6">Withdrawing consent pauses the learner’s workspace access until their account is eligible again.</p>
          <button className={secondary} type="button" onClick={() => setWithdrawing(false)}>Keep consent</button>
          <button className={secondary + ' text-[#b3261e]'} type="button" onClick={() => submit('link.revoke')}>Withdraw guardian consent</button>
        </div> : <button className={secondary} type="button" onClick={() => setWithdrawing(true)}>Review withdrawal</button>)}
      </section>}
    </div> : <p className="mt-4 text-sm">Account verification is currently unavailable.</p>}
    {pending && <p role="status" className="mt-3 text-sm">Checking verification…</p>}
  </OnboardingLayout>;
}
