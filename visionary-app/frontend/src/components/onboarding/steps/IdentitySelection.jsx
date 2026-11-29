import { useState } from 'react';
import { GraduationCap, BookOpen, Building2, Users, Briefcase } from 'lucide-react';
import OnboardingLayout from '../OnboardingLayout';
import ChoiceGrid from '../ChoiceGrid';
const roles = [
  { id: 'student', label: 'I am a Learner', icon: GraduationCap },
  { id: 'professional', label: 'I am a Professional', icon: Briefcase },
  { id: 'teacher', label: 'I am a Teacher', icon: BookOpen },
  { id: 'parent', label: 'I am a Parent', icon: Users },
  { id: 'organization', label: 'We are an Organization', icon: Building2 },
];
export default function IdentitySelection({ onContinue, initialRole, accountEmail, onChangeAccount, isSubmitting, isSwitchingAccount, error }) {
  const [selected, setSelected] = useState(initialRole || null);
  return <OnboardingLayout title="Make Visionary your own" subtitle="How will you use Visionary?"
    step={1} totalSteps={selected === 'student' ? 5 : 4} illustration={({ student: "student", teacher: "teacher", parent: "parent", professional: "briefcase", organization: "team" })[selected] || "compass"} onContinue={() => onContinue(selected)} canContinue={!!selected} accountEmail={accountEmail} onChangeAccount={onChangeAccount} isSubmitting={isSubmitting} isSwitchingAccount={isSwitchingAccount}>
    {error && <p role="alert" className="mb-5 rounded-xl bg-[#fce8e6] p-4 text-sm leading-6 text-[#b3261e]">{error}</p>}
    <ChoiceGrid list options={roles} value={selected} onChange={setSelected} />
    <p className="mt-3 text-sm leading-5 text-[#6e6e73]">School, team and family access require separate verification.</p>
  </OnboardingLayout>;
}
