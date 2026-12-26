import { useCallback, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useClassroomDraft as useServerDraft } from '@/hooks/useClassroomDraft';
import { useAuth } from '@/lib/AuthContext';
import { authErrorMessage, authFlowError } from '@/lib/authErrors';
import { changeOnboardingField, changeOnboardingRole } from '@/lib/onboardingDraft';
import { productSetupSteps, setupPayload, setupProgress, setupRoles, setupStepReady } from '@/lib/productSetup';
import OnboardingLayout from '@/components/onboarding/OnboardingLayout';
import ProductSetupFields from '@/components/onboarding/ProductSetupFields';
import IdentitySelection from '@/components/onboarding/steps/IdentitySelection';
import { authLink, safeReturnTo, setupRole } from '@/lib/authReturnTo';

const emptySetup = { revision: 0, value: { step: 'identity', data: {} } };
const saveable = value => Object.hasOwn(setupRoles, value.data.identity);
function normalize(value, approved = false) {
  const fields = Object.entries(value.data).filter(([key]) => approved || value.data.age_band === 'adult' || ['identity', 'age_band'].includes(key));
  return { step: value.step, data: Object.fromEntries(fields.sort(([left], [right]) => left.localeCompare(right))) };
}
function savedSetup(account) {
  const saved = account?.onboarding_draft;
  return saved ? { revision: saved.revision, value: normalize(saved.value, true) } : emptySetup;
}

export default function Onboarding() {
  const { account } = useAuth();
  const decision = account?.admission?.purpose === 'learner' ? account.admission : null;
  const verifiedAge = decision?.status === 'admitted' ? decision.classification : undefined;
  return <ProductSetup key={`${account?.id}:${decision ? verifiedAge ?? 'waiting' : 'setup'}`} decision={decision} verifiedAge={verifiedAge} />;
}

function ProductSetup({ decision, verifiedAge }) {
  const { account, checkUserAuth, completeOnboarding, logout } = useAuth();
  const navigate = useNavigate(), location = useLocation();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const lock = useRef(false);
  const accountId = account?.id;
  const read = useCallback(async () => {
    const latest = await checkUserAuth({ quiet: true, passive: true });
    if (latest?.id !== accountId) throw authFlowError('auth/account-changed');
    return savedSetup(latest);
  }, [accountId, checkUserAuth]);
  const lastAttempt = useRef(null);
  const write = useCallback(async (value, commandId, expectedRevision) => {
    if (lastAttempt.current === commandId) {
      const current = await read();
      if (current.revision === expectedRevision + 1 && JSON.stringify(current.value) === JSON.stringify(value)) {
        return { revision: current.revision };
      }
      if (current.revision !== expectedRevision) throw Object.assign(new Error('Setup changed.'), { status: 409 });
    }
    lastAttempt.current = commandId;
    try {
      return await firebaseAuth.saveOnboardingDraft({ value, commandId, expectedRevision }, accountId);
    } catch (failure) {
      // Only the draft POST can definitively reject these details. A failed
      // account read before or after the POST leaves the command uncertain.
      if (failure?.status === 400) return { rejected: true };
      throw failure;
    }
  }, [accountId, read]);
  const initial = useMemo(() => savedSetup(account), [account]);
  const normalizeDraft = useCallback(value => normalize(value, Boolean(verifiedAge)), [verifiedAge]);
  const draft = useServerDraft(initial, { read, write, normalize: normalizeDraft, validate: saveable, followSaved: true });
  const { step } = draft.value;
  const data = useMemo(() => verifiedAge ? { ...draft.value.data, age_band: verifiedAge } : draft.value.data, [draft.value.data, verifiedAge]);
  const steps = useMemo(() => productSetupSteps(data), [data]);
  const current = steps.find(candidate => candidate.id === step) || steps[0];
  const index = steps.indexOf(current);
  const labels = setupProgress(steps);
  function move(nextStep, details = data) {
    if (lock.current) return;
    setError('');
    draft.setValue({ step: nextStep, data: nextStep === 'review' ? setupPayload(details) : details });
  }
  function updateData(field, value) {
    setError('');
    draft.setValue(previous => {
      const details = verifiedAge ? { ...previous.data, age_band: verifiedAge } : previous.data;
      if (field === 'age_band' && value !== 'adult') {
        const age = value === 'minor' ? { age_band: value } : {};
        return { ...previous, data: { identity: details.identity, ...age } };
      }
      const updated = changeOnboardingField(details, field, value);
      if (field === 'age_band' && details.age_band !== 'adult') {
        updated.full_name ??= (account?.full_name || '').slice(0, 80);
        updated.preferred_language ??= 'English';
      }
      return { ...previous, data: updated };
    });
  }
  function next() {
    if (setupStepReady(current, data, verifiedAge)) move(steps[index + 1]?.id ?? 'review');
  }
  function back() {
    move(steps[index - 1]?.id ?? 'identity');
  }
  async function switchAccount() {
    if (lock.current || draft.unsettled) return;
    lock.current = true; setSwitchingAccount(true); setError('');
    try {
      await logout();
      navigate(authLink('/login', location), { replace: true });
    } catch (failure) {
      setError(failure?.status >= 500
        ? 'We couldn’t sign you out. Your edits are still here. Please try again shortly.'
        : authErrorMessage(failure, 'We couldn’t sign you out. Your edits are still here. Please try again.'));
    } finally { lock.current = false; setSwitchingAccount(false); }
  }
  const accountActions = {
    onChangeAccount: switchAccount, canChangeAccount: !draft.unsettled,
    isSubmitting: busy || switchingAccount, isSwitchingAccount: switchingAccount,
  };
  const readyToFinish = steps.every(candidate => setupStepReady(candidate, data, verifiedAge)) && draft.saved.revision > 0 &&
    !draft.unsettled && draft.phase !== 'conflict';
  async function finish() {
    if (lock.current || !readyToFinish) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const profile = await completeOnboarding({ expectedDraftRevision: draft.saved.revision });
      if (!profile?.onboarding_complete) throw authFlowError('auth/profile-unavailable');
      window.location.replace(safeReturnTo(location));
    } catch (failure) {
      if (failure?.code === 'onboarding_changed') {
        await draft.resolve(false);
        setError('Setup changed on another device. Review the saved details before continuing.');
      } else if (failure?.status >= 500) setError('We couldn’t prepare your workspace. Your setup is saved. Try again in a moment.');
      else setError(authErrorMessage(failure, 'We couldn’t finish setting up Visionary. Review your details and try again.'));
    } finally { lock.current = false; setBusy(false); }
  }
  async function verification(start) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (start) await firebaseAuth.admission('request', { purpose: 'learner' }, accountId);
      const saved = await checkUserAuth({ quiet: true, passive: true });
      if (saved?.id !== accountId) throw authFlowError('auth/account-changed');
      if (!saved.admission || saved.admission.status === 'unavailable') {
        setError('We couldn’t check verification. Try again in a moment.');
      }
    } catch (failure) {
      setError(authErrorMessage(failure, 'We couldn’t check verification. Try again in a moment.'));
    } finally { lock.current = false; setBusy(false); }
  }

  if (account?.onboarding_complete && !busy) return <Navigate to={safeReturnTo(location)} replace />;
  const accountEmail = account?.email || account?.phone_number;
  const alerts = <>
    {error && <p role="alert" className="mb-5 rounded-xl bg-[#fce8e6] p-4 text-sm leading-6 text-[#b3261e]">{error}</p>}
    <SetupSaveStatus draft={draft} />
  </>;
  if (decision && !verifiedAge) return <OnboardingLayout title="Guardian verification" illustration="shield"
    accountEmail={accountEmail} showNav={false} {...accountActions}>
    {error && <p role="alert" className="mb-4 text-sm text-[#b3261e]">{error}</p>}
    <p className="text-sm leading-6">{verificationMessage(decision)}</p>
    {decision.reference && <div className="mt-5 rounded-xl bg-[#f5f5f7] p-4">
      <p className="text-sm font-medium">Verification reference</p>
      <p className="mt-1 break-all font-mono text-sm">{decision.reference}</p>
      <p className="mt-2 text-xs text-[#6e6e73]">Share this reference privately with your guardian and designated reviewer.</p>
    </div>}
    <button type="button" onClick={() => verification(false)} className={statusButton + ' mt-3'}>Check status</button>
  </OnboardingLayout>;
  if (step === 'identity' && !verifiedAge) return <IdentitySelection key={draft.restoration} onContinue={identity => move('about', changeOnboardingRole(data, identity))}
    initialRole={data.identity ?? setupRole(location)} accountEmail={accountEmail} {...accountActions}>
    {alerts}
    {account.account_features?.admission && <Link className={statusButton + ' mb-3 inline-flex items-center'} to="/onboarding/verification">
      {account.account_features.admission_review ? 'Review student verification' : 'Verify a student account'}
    </Link>}
  </IdentitySelection>;
  if (step === 'review') {
    const payload = setupPayload(data);
    const rows = [['Using Visionary as', setupRoles[data.identity]], ['Name', data.full_name], ['Age range', data.age_band === 'adult' ? '18 or older' : data.age_band === 'minor' ? 'Under 18' : 'Choose your age range'], ['Learning language', payload.preferred_language],
      ...(data.identity === 'student' ? [['Learning focus', {school:'School',higher_ed:'Higher education',competitive:'Exam preparation',professional:'Independent learning'}[data.education_stage]], ['Board', data.board], ['Class', data.grade_level], ['State', data.state], ['Course', data.degree_program], ['Exam', data.target_exam], ['Subjects', data.subjects?.join(', ')]] : []),
      ...(data.identity === 'teacher' ? [['Teaching context', {school:'School',higher_ed:'Higher education',university:'University',coaching:'Coaching',independent:'Independent teaching'}[data.teacher_category]], ['Subjects', data.teacher_subjects?.join(', ')]] : []),
      ...(data.identity === 'organization' ? [['Organization', data.org_name], ['Organization type', data.org_type]] : []), ['Goal or interest', data.career_goal]].filter(([, value]) => value);
    return <OnboardingLayout title={data.identity === 'teacher' ? 'Review your teaching profile' : 'Ready to start with Visionary?'}
      subtitle={data.identity === 'teacher' ? 'You can create your first class from Home.' : 'Review the details for your personal workspace.'}
      step={labels.length} stepLabels={labels} accountEmail={accountEmail}
      onBack={() => move(steps.at(-1).id)} onContinue={finish} canContinue={readyToFinish} {...accountActions} continueLabel="Start using Visionary">
      {alerts}
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1">{!verifiedAge && <button type="button" onClick={() => move('identity')} className="min-h-11 rounded-xl bg-[#eff6ff] px-4 font-medium text-[#0066cc] hover:underline">Change role</button>}<button type="button" onClick={() => move('about')} className="min-h-11 rounded-xl bg-[#eff6ff] px-4 font-medium text-[#0066cc] hover:underline">Edit details</button></div>
      <dl className="divide-y divide-[#d2d2d7]/60 text-sm">{rows.map(([label, value]) => <div key={label} className="grid gap-1 py-3 sm:grid-cols-2 sm:gap-4"><dt className="text-[#6e6e73]">{label}</dt><dd className="break-words font-medium leading-6">{value}</dd></div>)}</dl>

    </OnboardingLayout>;
  }
  return <OnboardingLayout step={index + 2} stepLabels={labels} title={current.title} subtitle={current.subtitle} illustration={current.illustration} accountEmail={accountEmail}
    onBack={verifiedAge && index === 0 ? undefined : back} onContinue={next} canContinue={setupStepReady(current, data, verifiedAge)}
    {...accountActions} optional={current.optional} onSkip={next}>
    {alerts}<ProductSetupFields key={`${current.id}:${data.education_stage || ''}:${draft.restoration}`} step={current} data={data}
      verifiedAge={verifiedAge} updateData={updateData} guardianAction={account.account_features?.admission && data.identity === 'student' &&
        <button type="button" disabled={draft.unsettled || draft.phase === 'conflict'} onClick={() => verification(true)}
          className={statusButton + ' disabled:opacity-50'}>Request guardian verification</button>} />
  </OnboardingLayout>;
}

function verificationMessage(decision) {
  if (decision.status === 'unavailable') return 'Verification is temporarily unavailable. Your saved work will be here when verification resumes.';
  if (decision.status === 'blocked') return 'Your age range is waiting for independent review.';
  if (decision.linkState === 'approved') return 'Your verified guardian can now confirm consent.';
  if (decision.linkState === 'requested') return 'Your requested guardian connection is waiting for relationship review.';
  if (['revoked', 'renewal_required'].includes(decision.linkState)) return 'Your guardian connection needs renewal before you can open your workspace.';
  return 'Your guardian can enter this reference on the student verification page to request a connection.';
}

const statusButton = 'min-h-11 text-sm font-medium text-[#0066cc] hover:underline';
function SetupSaveStatus({ draft }) {
  const { phase, dirty, saved, blocker, leavePrompt } = draft;
  const status = phase === 'saving' ? 'Saving setup…' : dirty ? 'Waiting to save setup' : saved.revision ? 'Setup saved to your account' : '';
  return <>
    {phase === 'conflict' ? <div className="mb-5 rounded-xl bg-[#f5f5f7] p-4">
      <p role="alert" className="text-sm">Setup changed on another device.</p>
      <div className="flex flex-wrap gap-4">
        <button type="button" className={statusButton} onClick={() => draft.resolve(false)}>Load saved setup</button>
        <button type="button" className={statusButton} onClick={() => draft.resolve(true)}>Keep my changes</button>
      </div>
    </div> : phase === 'rejected' ? <p role="alert" className="mb-5 text-sm text-[#b3261e]">
      We couldn’t save these details. Check your entries. Changes will save automatically.
    </p> : phase === 'retry' ? <div className="mb-5 rounded-xl bg-[#f5f5f7] p-4">
      <p role="alert" className="text-sm">We couldn’t confirm your latest changes.</p>
      <button type="button" className={statusButton} onClick={draft.save}>Retry save</button>
    </div> : <p role="status" className={status ? 'mb-4 text-xs text-[#6e6e73]' : 'sr-only'}>{status}</p>}
    <dialog ref={leavePrompt} aria-labelledby="leave-setup-title" className="m-auto max-w-sm rounded-2xl bg-white p-6 text-[#1d1d1f] shadow-xl backdrop:bg-black/40"
      onCancel={event => { event.preventDefault(); blocker.reset?.(); }}>
      <h2 id="leave-setup-title" className="text-lg font-medium">Leave setup?</h2>
      <p className="mt-2 text-sm text-[#6e6e73]">Stay to save your latest changes. You can resume the last saved step from your account.</p>
      <div className="mt-4 flex flex-wrap gap-4">
        <button autoFocus type="button" className={statusButton} onClick={() => blocker.reset?.()}>Continue setup</button>
        <button type="button" className={statusButton} onClick={() => blocker.proceed?.()}>Leave setup</button>
      </div>
    </dialog>
  </>;
}
