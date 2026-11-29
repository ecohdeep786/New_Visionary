import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { authErrorMessage, authFlowError } from '@/lib/authErrors';
import { changeOnboardingField, changeOnboardingRole, skipOnboardingStep } from '@/lib/onboardingDraft';
import { productSetupSteps, setupPayload, setupRoles, setupStepReady } from '@/lib/productSetup';
import OnboardingLayout from '@/components/onboarding/OnboardingLayout';
import ProductSetupFields from '@/components/onboarding/ProductSetupFields';
import IdentitySelection from '@/components/onboarding/steps/IdentitySelection';
import { authLink, safeReturnTo } from '@/lib/authReturnTo';

export default function Onboarding() {
  const { account } = useAuth();
  return <ProductSetup key={account?.id} />;
}
function ProductSetup() {
  const { account, completeOnboarding, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // History carries only a step marker. Personal answers stay in this mounted form.
  const [visit] = useState(() => crypto.randomUUID());
  const [data, setData] = useState({ full_name: account?.full_name || '', preferred_language: 'English' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const lock = useRef(false);
  const steps = useMemo(() => productSetupSteps(data), [data]);
  const marker = location.state?.setup;
  const requested = marker?.visit === visit ? marker.step : 'identity';
  const firstMissing = steps.find(step => !setupStepReady(step, data));
  const allowedIndex = firstMissing ? steps.indexOf(firstMissing) : steps.length;
  const targetIndex = steps.findIndex(step => step.id === requested);
  const current = steps[targetIndex < 0 ? 0 : Math.min(targetIndex, allowedIndex)];
  const phase = !data.identity || requested === 'identity' ? 'identity'
    : requested === 'review' && !firstMissing ? 'review' : 'flow';
  const displayed = phase === 'flow' ? current.id : phase;
  function show(step, backwards = false) {
    setError('');
    if (backwards && marker?.visit === visit && marker.from === step) navigate(-1);
    else navigate(location.pathname + location.search, { state: { setup: { visit, step, from: displayed } } });
  }
  useEffect(() => {
    if (!data.identity || account?.onboarding_complete) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [data.identity, account?.onboarding_complete]);
  const index = steps.indexOf(current), total = steps.length + 2;
  const updateData = (field, value) => { setError(''); setData(previous => changeOnboardingField(previous, field, value)); };
  function chooseRole(identity) {
    if (lock.current) return;
    setData(previous => changeOnboardingRole(previous, identity)); show('about');
  }
  function next() {
    if (lock.current || !setupStepReady(current, data)) return;
    show(steps[index + 1]?.id || 'review');
  }
  function skip() {
    if (lock.current || !current.optional) return;
    setData(previous => skipOnboardingStep(current.id, previous));
    next();
  }
  function back() {
    setError('');
    show(steps[index - 1]?.id || 'identity', true);
  }
  async function switchAccount() {
    if (lock.current) return;
    lock.current = true; setSwitchingAccount(true); setError('');
    try {
      await logout();
      navigate(authLink('/login'), { replace: true });
    } catch (failure) {
      setError(failure?.status >= 500
        ? 'We couldn’t sign you out. Your edits are still here. Please try again shortly.'
        : authErrorMessage(failure, 'We couldn’t sign you out. Your edits are still here. Please try again.'));
    } finally { lock.current = false; setSwitchingAccount(false); }
  }
  const accountActions = { onChangeAccount: switchAccount, isSubmitting: busy || switchingAccount, isSwitchingAccount: switchingAccount };
  async function finish() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (!data.age_band) throw authFlowError('auth/age-required');
      if (data.age_band !== 'adult') throw authFlowError('auth/guardian-required');
      if (!steps.every(step => setupStepReady(step, data))) throw new Error('Incomplete product setup');
      const payload = setupPayload(data);
      const profile = await completeOnboarding(payload);
      if (!profile?.onboarding_complete) throw authFlowError('auth/profile-unavailable');
    } catch (failure) { setError(authErrorMessage(failure, 'We couldn’t finish setting up Visionary. Review your details and try again.')); }
    finally { lock.current = false; setBusy(false); }
  }
  if (account?.onboarding_complete && !busy) return <Navigate to={safeReturnTo()} replace />;
  if (phase === 'identity') return <IdentitySelection onContinue={chooseRole} initialRole={data.identity} accountEmail={account?.email || account?.phone_number} error={error} {...accountActions} />;
  const alerts = <>{error && <p role="alert" className="mb-5 rounded-xl bg-[#fce8e6] p-4 text-sm leading-6 text-[#e30000]">{error}</p>}</>;
  if (phase === 'review') {
    const payload = setupPayload(data);
    const rows = [['Using Visionary as', setupRoles[data.identity]], ['Name', data.full_name], ['Age range', data.age_band === 'adult' ? '18 or older' : data.age_band === 'minor' ? 'Under 18' : 'Choose your age range'], ['Learning language', payload.preferred_language],
      ...(data.identity === 'student' ? [['Learning focus', {school:'School',higher_ed:'Higher education',competitive:'Exam preparation',professional:'Independent learning'}[data.education_stage]], ['Board', data.board], ['Class', data.grade_level], ['State', data.state], ['Course', data.degree_program], ['Exam', data.target_exam], ['Subjects', data.subjects?.join(', ')]] : []),
      ...(data.identity === 'teacher' ? [['Teaching context', {school:'School',higher_ed:'Higher education',university:'University',coaching:'Coaching',independent:'Independent teaching'}[data.teacher_category]], ['Subjects', data.teacher_subjects?.join(', ')]] : []),
      ...(data.identity === 'organization' ? [['Organization', data.org_name], ['Organization type', data.org_type]] : []), ['Goal or interest', data.career_goal]].filter(([, value]) => value);
    const ready = steps.every(step => setupStepReady(step, data));
    return <OnboardingLayout title="Ready to start with Visionary?" subtitle="Review your details before saving." step={total} totalSteps={total} illustration="shield" accountEmail={account?.email || account?.phone_number}
      onBack={() => show(steps.at(-1).id, true)} onContinue={finish} canContinue={ready} {...accountActions} continueLabel="Start using Visionary">
      {alerts}
      <div className="mb-5 flex flex-wrap gap-4"><button type="button" onClick={() => show('identity')} className="min-h-11 text-sm font-medium text-[#0066cc] hover:underline">Change role</button><button type="button" onClick={() => show('about')} className="min-h-11 text-sm font-medium text-[#0066cc] hover:underline">Edit details</button></div>
      <dl className="divide-y divide-[#d2d2d7]/60 text-sm">{rows.map(([label, value]) => <div key={label} className="grid gap-1 py-3 sm:grid-cols-2 sm:gap-4"><dt className="text-[#6e6e73]">{label}</dt><dd className="break-words font-medium leading-6">{value}</dd></div>)}</dl>
      {!ready && <p role="status" className="mt-4 rounded-xl bg-[#f5f5f7] p-4 text-sm leading-6">{data.age_band === 'minor' ? 'Under-18 setup needs a verified guardian connection. Your account remains available.' : 'A required detail is missing. Select Edit details to finish it.'}</p>}
      <p className="mt-5 text-xs leading-6 text-[#6e6e73]">Your details are saved when you finish setup.</p>
    </OnboardingLayout>;
  }
  return <OnboardingLayout step={index + 2} totalSteps={total} title={current.title} subtitle={current.subtitle} illustration={current.illustration} accountEmail={account?.email || account?.phone_number}
    onBack={back} onContinue={next} canContinue={setupStepReady(current, data)} {...accountActions} optional={current.optional} onSkip={skip}>
    {alerts}<ProductSetupFields key={current.id} step={current} data={data} updateData={updateData} />
  </OnboardingLayout>;
}
