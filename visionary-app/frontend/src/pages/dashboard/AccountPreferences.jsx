import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { privacyCopy } from '@/lib/privacyCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { roomCopy } from '@/lib/roomCopy';
import StagePresentationSummary from '@/components/dashboard/StagePresentationSummary';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';

export default function AccountPreferences() {
  const { account } = useAuth();
  const { ctx: { role, locale }, presentation } = useWorkspace();
  const unavailable = roomCopy(locale).unavailable;
  const t = privacyCopy(locale);
  if (role === 'organization') return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{organizationCopy(locale, 'Organization settings')}</h1></header>
    <section className="v-card"><h2 className="text-lg font-medium">{organizationCopy(locale, 'Content and distribution')}</h2>
      <p className="v-notice mt-3">{unavailable}</p><button className="v-button primary mt-4" disabled>{organizationCopy(locale, 'Save settings')}</button></section>
    <section className="v-card"><h2 className="text-lg font-medium">{organizationCopy(locale, 'Current safeguards')}</h2>
      <Link className="v-button mt-4" to="/dashboard/privacy">{t('Privacy & consent')}</Link></section>
  </div>;
  return <div className="v-page v-trust" lang={locale}>
    <header className="v-trust-heading"><h1 className="v-title">{t('Make Guide work for you')}</h1></header>
    {['student','professional'].includes(role) && <section className="v-card"><h2 className="text-lg font-medium">{t('Learning stage')}</h2>
      <StagePresentationSummary presentation={presentation} locale={locale} /></section>}
    <section className="v-card"><h2 className="text-lg font-medium">{t('Language and accessibility')}</h2>
      <p className="v-muted mt-3">{t('Interface language')} · {account.preferred_language || 'English'}</p>
      <Link className="v-button mt-4" to="/dashboard/profile">{t('Your profile')}</Link></section>
    <WorkspaceDetails title={t('What Guide remembers')}><p className="v-muted">{unavailable}</p>
      <Link className="v-button mt-4" to="/dashboard/privacy">{t('Privacy & consent')}</Link></WorkspaceDetails>
  </div>;
}
