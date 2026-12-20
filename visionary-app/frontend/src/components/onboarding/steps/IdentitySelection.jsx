import { useState } from 'react';
import { GraduationCap, BookOpen, Building2, Users, Briefcase } from 'lucide-react';
import OnboardingLayout from '../OnboardingLayout';
import ChoiceGrid from '../ChoiceGrid';
const roles = [
  { id: 'student', label: 'I am a Learner', desc: 'Study subjects or prepare for exams.', icon: GraduationCap },
  { id: 'professional', label: 'I am a Professional', desc: 'Set goals for learning new skills.', icon: Briefcase },
  { id: 'teacher', label: 'I am a Teacher', desc: 'Plan lessons and manage classes.', icon: BookOpen },
  { id: 'parent', label: 'I am a Parent', desc: 'Set up a parent or guardian profile.', icon: Users },
  { id: 'organization', label: 'We are an Organization', desc: 'Create an organization profile.', icon: Building2 },
];
export default function IdentitySelection({ onContinue, initialRole, accountEmail, onChangeAccount, canChangeAccount, isSubmitting, isSwitchingAccount, children }) {
  const [selected, setSelected] = useState(initialRole || null);
  // Keep the entry role in view on phones. A selection must never reorder the focused control.
  const choices = initialRole ? [...roles].sort((a, b) => Number(b.id === initialRole) - Number(a.id === initialRole)) : roles;
  return <OnboardingLayout title="Make Visionary your own"
    step={1} totalSteps={selected === 'student' ? 5 : 4} stepLabels={selected === 'student' ? ['Your role', 'About you', 'Your focus', 'Details', 'Review'] : undefined} illustration="compass" onContinue={() => onContinue(selected)} canContinue={!!selected} accountEmail={accountEmail} onChangeAccount={onChangeAccount} canChangeAccount={canChangeAccount} isSubmitting={isSubmitting} isSwitchingAccount={isSwitchingAccount}>
    {children}
    <div className="setup-roles"><ChoiceGrid options={choices} columns={1} value={selected} onChange={setSelected} /></div>
    <p className="mt-4 text-xs leading-5 text-[#6e6e73]">Your personal activity stays private. Access to another account or organization requires verification.</p>
  </OnboardingLayout>;
}
