import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { privacyCopy } from '@/lib/privacyCopy';
import SpotIllustration from '@/components/landing/SpotIllustration';
import ApprovedPrivacyPolicy from './ApprovedPrivacyPolicy';
import ConnectedConsents from './ConnectedConsents';
import PrivacyRequests from './PrivacyRequests';

export default function AccountPrivacy() {
  const { account } = useAuth();
  const { ctx: { locale } } = useWorkspace();
  const t = privacyCopy(locale);
  return <div className="v-page v-trust" lang={locale}>
    <header className="v-trust-heading flex items-center justify-between gap-6">
      <h1 className="v-title">{t('Privacy & consent')}</h1><SpotIllustration subject="shield" className="v-trust-art" />
    </header>
    <div className="v-trust-actions grid gap-5 lg:grid-cols-2">
      <section className="v-card"><h2 className="text-lg font-medium">{t('Sharing boundaries')}</h2>
        <p className="v-muted mt-3">{t('Personal doubts, notes and project drafts stay private. Family billing does not grant guardian access. Organization access is limited to the work explicitly assigned or shared.')}</p></section>
      <section className="v-card"><h2 className="text-lg font-medium">{t('Review sharing permissions')}</h2>
        <Link className="v-button mt-5" to="/dashboard/connections">{t('Open connections')}</Link></section>
    </div>
    {(account.account_features?.privacy_exports || account.account_features?.privacy_deletions) &&
      <PrivacyRequests key={account.id} uid={account.id} features={account.account_features} locale={locale} />}
    <ConnectedConsents key={'consents-' + account.id} accountId={account.id} /><ApprovedPrivacyPolicy accountId={account.id} />
  </div>;
}
