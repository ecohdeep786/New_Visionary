import { LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { privacyCopy } from '@/lib/privacyCopy';
import ApprovedPrivacyPolicy from './ApprovedPrivacyPolicy';
import ConnectedConsents from './ConnectedConsents';
import PrivacyRequests from './PrivacyRequests';

export default function AccountPrivacy() {
  const { account } = useAuth();
  const { ctx: { locale } } = useWorkspace();
  const t = privacyCopy(locale);
  return <div className="v-page v-trust privacy-center" lang={locale}>
    <header className="v-trust-heading">
      <h1 className="v-title">{t('Privacy & consent')}</h1>
    </header>
    <div className="v-trust-actions">
      <section className="v-card"><h2 className="text-lg font-medium"><LockKeyhole aria-hidden="true" />{t('Sharing boundaries')}</h2>
        <p className="v-muted mt-3">{t('Personal questions, notes and project drafts stay private. Family billing does not grant guardian access. Organization access is limited to the work explicitly assigned or shared.')}</p>
        <Link className="v-button mt-5" to="/dashboard/connections">{t('Open connections')}</Link></section>
    </div>
    <ConnectedConsents key={'consents-' + account.id} accountId={account.id} />
    {(account.account_features?.privacy_exports || account.account_features?.privacy_deletions) &&
      <PrivacyRequests key={account.id} uid={account.id} features={account.account_features} locale={locale} />}
    <ApprovedPrivacyPolicy accountId={account.id} locale={locale} />
  </div>;
}
