import { settingsCopy } from '@/lib/settingsCopy';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useState } from 'react';
import { Check, Palette, Save } from 'lucide-react';
import { googleColors } from '@/hooks/useThemeColor';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import AccountPreferences from './AccountPreferences';
import ConnectedAccountSecurity from '@/components/dashboard/ConnectedAccountSecurity';
import MigrationReview from '@/components/continuity/MigrationReview';
import WorkspaceSettingsPage from '@/components/dashboard/WorkspaceSettingsPage';

/* Reference basis: Apple HIG Settings, Layout and Writing — a stable settings
 * surface, related groups, concise labels and visible recovery actions; nothing copied. */
export default function Settings() {
  const { preference } = useWorkspace();
  return preference?.settings ? <WorkspaceSettingsPage /> : <LegacySettings />;
}

function LegacySettings() {
  const { account } = useAuth();
  const scope = useWorkspace();
  const locale = scope.ctx.locale;
  const organization = scope.ctx.role === 'organization';
  const t = settingsCopy(locale);
  const { active, ctx } = scope;
  const transfer = active?.role === 'OWNER' && (active.isPersonal && ['student', 'professional', 'teacher'].includes(ctx.role) ||
    !active.isPersonal && organization && account?.account_features?.organization_seat_requests);

  return <div className="v-page settings-page" lang={locale}>
    <header className="settings-heading">
      <h1 className="v-title">{t(organization ? 'Organization settings' : 'Settings')}</h1>
      <p className="v-muted">{t(organization
        ? 'Manage organization preferences and account security.'
        : 'Manage Guide preferences, appearance and account security.')}</p>
    </header>
    <nav className="settings-index" aria-label={t('Settings sections')}>
      <a href="#settings-preferences">{t('Preferences')}</a>
      {!organization && <a href="#settings-appearance">{t('Appearance')}</a>}
      <a href="#settings-security">{t('Account security')}</a>
    </nav>
    <div className="settings-groups">
      <AccountPreferences embedded />
      {!organization && <AccountAppearance key={scope.ctx.personId} locale={locale} />}
      <ConnectedAccountSecurity embedded />
      {transfer && <MigrationReview key={JSON.stringify([ctx.personId, active.id])} accountId={ctx.personId} accountEmail={account?.email}
        role={ctx.role} workspace={active} locale={locale} />}
    </div>
  </div>;
}

function AccountAppearance({ locale }) {
  const t = settingsCopy(locale);
  const { user, updateUser } = useAuth();
  const [theme, setTheme] = useState(user?.preferences?.theme_color || 'blue');
  const [savedTheme, setSavedTheme] = useState(user?.preferences?.theme_color || 'blue');
  const [status, setStatus] = useState('');
  const dirty = theme !== savedTheme;

  async function save(event) {
    event.preventDefault();
    if (status === 'saving') return;
    setStatus('saving');
    try {
      await updateUser({ preferences: { theme_color: theme } }, { expectedUserId: user.id, expectedThemeColor: savedTheme });
      setSavedTheme(theme);
      setStatus('saved');
    } catch (cause) {
      setStatus(cause.name === 'AppearanceConflictError' ? 'conflict' : 'error');
    }
  }

  async function reviewSaved() {
    try {
      const latest = await firebaseAuth.me();
      if (latest.id !== user.id) throw Error();
      setSavedTheme(latest.preferences?.theme_color || 'blue');
      setTheme(latest.preferences?.theme_color || 'blue');
      setStatus('');
    } catch {
      setStatus('error');
    }
  }

  return <form onSubmit={save} className="settings-group settings-appearance" id="settings-appearance" tabIndex={-1} lang={locale}>
    <h2 className="settings-section-title"><Palette size={20} aria-hidden="true" />{t('Account appearance')}</h2>
    <p className="v-muted mt-2">{t('This account accent applies to supported learning views. Language and Guide preferences above apply to the current workspace.')}</p>
    <fieldset className="settings-accent-options">
      <legend className="sr-only">{t('Choose an account accent')}</legend>
      {googleColors.map(color => <label key={color.name} className="settings-accent-option" data-selected={theme === color.name ? 'true' : undefined}>
        <input type="radio" name="accent" value={color.name} checked={theme === color.name} onChange={() => { setTheme(color.name); setStatus(''); }} className="sr-only peer" />
        <span className="settings-accent-swatch peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2" style={{ background: color.accent }} />
        <span className="capitalize">{t(color.name)}</span>
        {theme === color.name && <Check size={16} aria-hidden="true" />}
      </label>)}
    </fieldset>
    <button className="v-button primary" disabled={!dirty || status === 'saving'}><Save size={16} aria-hidden="true" />{status === 'saving' ? t('Saving…') : t('Save account accent')}</button>
    {status === 'saved' && <p role="status" className="v-notice mt-3">{t('Account accent saved.')}</p>}
    {status === 'conflict' && <p role="alert" className="v-notice mt-3">{t('The account accent changed in another tab. Your choice is still here.')}<button type="button" className="v-button mt-3" onClick={reviewSaved}>{t('Use saved account accent')}</button></p>}
    {status === 'error' && <p role="alert" className="v-notice v-error mt-3">{t('Account accent could not be saved. Your selection remains here for retry.')}</p>}
  </form>;
}
