import { Link } from 'react-router-dom';
import { profileText } from '@/lib/profileCopy';
import ConnectedPlanBadge from './ConnectedPlanBadge';
import { useRef, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';
import SavedSectionNavigation from './SavedSectionNavigation';

/* The interface languages the product actually ships (FHE-19): the shell's
 * workspace strings exist for exactly these three. The saved account value
 * may be any onboarding learning-language label; when it is not one of the
 * three, the control shows it honestly (interface not available yet) instead
 * of silently presenting a wrong selection. */
const supportedLanguages = [
  ['English', 'English', 'en'],
  ['Hindi', 'हिन्दी — Hindi', 'hi'],
  ['Bengali', 'বাংলা — Bengali', 'bn'],
];
const languageCodes = { English: 'en', Hindi: 'hi', Bengali: 'bn', বাংলা: 'bn' };

export default function ConnectedProfile() {
  const { account, updateUser, checkUserAuth } = useAuth();
  const { data, preference } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const settingsCopy = workspaceSettingsCopy(locale);
  const settingsEnabled = Boolean(preference?.settings);
  const learningAreas = ['student', 'professional'].includes(account.identity);
  const profileSections = [
    { key: 'profile', anchor: 'profile-display-name', label: settingsCopy('Display name') },
    { key: 'language', anchor: 'profile-interface-language', label: settingsCopy('Interface language') },
    ...(learningAreas ? [{ key: 'learning', anchor: 'profile-learning-areas', label: settingsCopy('Learning areas') }] : []),
  ];
  const savedName = account.full_name || '';
  // Keep the base and edits together so a cross-device refresh cannot silently
  // rebase a draft. A successful write or explicit reload clears both.
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState(null);
  const lock = useRef(false);
  const value = draft?.name ?? savedName;
  const changed = draft && draft.base !== savedName;

  const savedLanguage = account.preferred_language || 'English';
  const savedLanguageSupported = supportedLanguages.some(([stored]) => stored === savedLanguage);

  async function refresh() {
    setChecking(true); setMessage(null);
    const latest = await checkUserAuth({ quiet: true, passive: true });
    setChecking(false);
    setMessage(latest ? { text: t('Profile checked against your account.') } : { error: true, text: t('Could not check your profile. Try again when connected.') });
  }
  async function save(event) {
    event.preventDefault();
    if (lock.current || checking || changed || !draft || !value.trim() || value.trim() === savedName) return;
    lock.current = true; setBusy(true); setMessage(null);
    try {
      await updateUser({ full_name: value.trim() }, { expectedUserId: account.id, expectedProfileName: draft.base });
      setDraft(null);
      setMessage({ text: t('Display name saved to your account.') });
    } catch (error) {
      if (error.status === 409) await checkUserAuth({ quiet: true, passive: true });
      setMessage({ error: true, text: error.status === 409 ? t('Your name changed on another device. Your edits are still here. Review the saved name before trying again.') : t('Could not confirm the save. Your edits are still here.') });
    } finally { lock.current = false; setBusy(false); }
  }
  async function changeLanguage(event) {
    /* The registered profile-update contract currently accepts only the
     * display name and the account accent. Until its owner extends it with
     * the interface language (one bounded field — see the FHE-19 receipt),
     * the control is an honest, disabled preview of the coming choice: the
     * interface locale follows the onboarding language selection. */
    event.preventDefault();
  }

  return <div className="v-page v-profile-page settings-page account-profile-page" lang={locale}>
    <header className="settings-heading">
      <h1 className="v-title">{t('Your profile')}</h1>
      <p className="v-muted">{profileText(locale, 'One account with separate workspaces and preferences.')}</p>
      <div className="profile-plan"><ConnectedPlanBadge key={account.id} />
        <Link className="profile-plan-link" to="/dashboard/subscription">{t('Plans & usage')}</Link>
      </div>
    </header>
    {settingsEnabled && <SavedSectionNavigation preferenceKey="profileSection" sections={profileSections}
      label={settingsCopy('Profile sections')} locale={locale} />}
    <section className="settings-group" id="profile-display-name">
      <h2 className="settings-section-title">{profileText(locale, 'Account display name')}</h2>
      <p className="settings-account-email">{account.email || account.phone_number}</p>
      <p className="v-muted">{profileText(locale, 'Your display name applies to this account. Language and learning areas belong to the active workspace.')}</p>
      <form onSubmit={save} className="settings-profile-form">
        <label htmlFor="connected-display-name" className="settings-field-label">{t('Display name')}</label>
        <input id="connected-display-name" className="v-field settings-field" value={value} required maxLength={80} disabled={busy}
          onChange={event => { setDraft({ base: draft?.base ?? savedName, name: event.target.value }); setMessage(null); }} />
        {changed && <p role="alert" className="v-notice">{t('The name on your account is now')} <strong>{savedName || 'blank'}</strong>.</p>}
        <div className="settings-form-actions">
          <button className="v-button primary" disabled={busy || checking || changed || !value.trim() || value.trim() === savedName}>{busy ? t('Saving…') : t('Save name')}</button>
          <button type="button" className="v-button" disabled={busy || checking} onClick={refresh}>{checking ? t('Checking…') : t('Refresh profile')}</button>
          {draft && <button type="button" className="v-button" disabled={busy} onClick={() => { setDraft(null); setMessage(null); }}>{t('Discard edits')}</button>}
        </div>
        {!settingsEnabled && <fieldset className="settings-language">
          <legend className="settings-field-label">{t('Interface language')}</legend>
          <select id="connected-interface-language" className="v-field settings-field" value={savedLanguage}
            disabled onChange={changeLanguage} lang={languageCodes[savedLanguage] || 'en'}
            aria-describedby="connected-interface-language-note">
            {!savedLanguageSupported && <option value={savedLanguage}>{t('{label} — interface not available yet', { label: savedLanguage })}</option>}
            {supportedLanguages.map(([stored, label, lang]) => <option key={stored} value={stored} lang={lang}>{label}</option>)}
          </select>
          <p id="connected-interface-language-note" className="v-muted settings-field-note">{t('The interface follows the language you chose during setup. English, Hindi and Bengali interfaces are available; switching here is coming soon. Your learning-language preference and your sources are separate choices.')}</p>
        </fieldset>}
        {message && <p className={message.error ? 'v-notice v-error settings-form-message' : 'v-notice settings-form-message'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      </form>
    </section>
    {settingsEnabled && <section className="settings-group" id="profile-interface-language">
      <h2 className="settings-section-title">{settingsCopy('Interface language')}</h2>
      <p className="v-muted" lang={locale}>{supportedLanguages.find(([, , code]) => code === locale)?.[1]}</p>
      <Link className="v-button mt-3" to="/dashboard/settings?section=language#settings-language">{settingsCopy('Language & Region')}</Link>
    </section>}
    {learningAreas && <section className="settings-group" id="profile-learning-areas">
      <h2 className="settings-section-title">{profileText(locale, 'Learning areas')}</h2>
      {account.subjects?.length ? <ul className="settings-subject-list">{account.subjects.map(subject => <li key={subject}>{subject}</li>)}</ul> : <p className="v-muted">{profileText(locale, 'No learning areas added yet.')}</p>}
      <Link className="v-button mt-4" to="/dashboard/learn">{profileText(locale, 'Open Learn')}</Link>
    </section>}
  </div>;
}
