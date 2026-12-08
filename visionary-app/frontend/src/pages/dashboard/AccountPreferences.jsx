import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { privacyCopy } from '@/lib/privacyCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { roomCopy } from '@/lib/roomCopy';
import StagePresentationSummary from '@/components/dashboard/StagePresentationSummary';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import WorkspaceSettingsPage from '@/components/dashboard/WorkspaceSettingsPage';

export default function AccountPreferences({ embedded = false }) {
  const { preference } = useWorkspace();
  if (!embedded && preference?.settings) return <WorkspaceSettingsPage personalization />;
  return <GuidePreferences embedded={embedded} />;
}

function GuidePreferences({ embedded }) {
  const { account } = useAuth();
  const { ctx: { role, locale }, presentation } = useWorkspace();
  const unavailable = roomCopy(locale).unavailable;
  const t = privacyCopy(locale);
  const Heading = embedded ? 'h2' : 'h1';
  const SectionHeading = embedded ? 'h3' : 'h2';
  const anchorProps = embedded ? { id: 'settings-preferences', tabIndex: -1 } : {};
  const groupClass = embedded ? 'settings-subgroup' : 'v-card';

  if (role === 'organization') return <div className={embedded ? 'settings-group settings-preferences' : 'v-page'} lang={locale} {...anchorProps}>
    <header><Heading className={embedded ? 'settings-section-title' : 'v-title'}>{embedded ? t('Organization preferences') : organizationCopy(locale, 'Organization settings')}</Heading></header>
    <section className={groupClass}><SectionHeading>{organizationCopy(locale, 'Content and distribution')}</SectionHeading>
      <p className="v-notice mt-3">{unavailable}</p><button className="v-button primary mt-4" disabled>{organizationCopy(locale, 'Save settings')}</button></section>
    <section className={groupClass}><SectionHeading>{organizationCopy(locale, 'Current safeguards')}</SectionHeading>
      <Link className="v-button mt-4" to="/dashboard/privacy">{t('Privacy & consent')}</Link></section>
  </div>;

  return <div className={embedded ? 'settings-group settings-preferences' : 'v-page v-trust'} lang={locale} {...anchorProps}>
    <header className={embedded ? undefined : 'v-trust-heading'}><Heading className={embedded ? 'settings-section-title' : 'v-title'}>{t(embedded ? 'Guide preferences' : 'Make Guide work for you')}</Heading></header>
    {['student', 'professional'].includes(role) && <section className={groupClass}><SectionHeading>{t('Learning stage')}</SectionHeading>
      <StagePresentationSummary presentation={presentation} locale={locale} /></section>}
    <section className={groupClass}><SectionHeading>{t('Language and accessibility')}</SectionHeading>
      <p className="v-muted mt-3">{t('Interface language')} · {account.preferred_language || 'English'}</p>
      <Link className="v-button mt-4" to="/dashboard/profile">{t('Your profile')}</Link></section>
    <WorkspaceDetails title={t('What Guide remembers')} className={embedded ? 'settings-memory' : ''}><p className="v-muted">{unavailable}</p>
      <Link className="v-button mt-4" to="/dashboard/privacy">{t('Privacy & consent')}</Link></WorkspaceDetails>
  </div>;
}
