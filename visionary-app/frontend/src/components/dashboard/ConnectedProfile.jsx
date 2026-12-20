import { BookOpen, Camera, Globe, UserRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { profileText } from '@/lib/profileCopy';
import ConnectedPlanBadge from './ConnectedPlanBadge';
import { useCallback, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { useAuth } from '@/lib/AuthContext';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { classroomCopy } from '@/lib/classroomCopy';
import { workspaceSettingsCopy } from '@/lib/workspaceSettingsCopy';
import SavedSectionNavigation from './SavedSectionNavigation';
import ClassroomDraftStatus from './ClassroomDraftStatus';
import ConnectedStageProfile from './ConnectedStageProfile';
import ProfilePhotoEditor from './ProfilePhotoEditor';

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
const emptyNameDraft = { revision: 0, value: null };

export default function ConnectedProfile() {
  const { account } = useAuth();
  const { data, workspaces } = useConnectedWorkspace();
  const [params] = useSearchParams();
  if (params.get('view') === 'learning-stage' && account.account_features?.stage_profile_transfer &&
      ['student', 'professional'].includes(account.identity)) {
    const personal = workspaces?.find(row => row.isPersonal && row.role === 'OWNER');
    return <ConnectedStageProfile workspaceId={personal?.id} after={params.get('after') || undefined}
      locale={data?.preferences?.interfaceLocale || 'en'} />;
  }
  return <ProfileEditor />;
}

function ProfileEditor() {
  const { account, updateUser, checkUserAuth } = useAuth();
  const { data, preference } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const settingsCopy = workspaceSettingsCopy(locale);
  const draftCopy = classroomCopy(locale);
  const settingsEnabled = Boolean(preference?.settings);
  const learningAreas = ['student', 'professional'].includes(account.identity);
  const profileSections = [
    { key: 'photo', persist: false, icon: Camera, anchor: 'profile-photo', label: t('Profile photo') },
    { key: 'profile', icon: UserRound, anchor: 'profile-display-name', label: settingsCopy('Display name') },
    { key: 'language', icon: Globe, anchor: 'profile-interface-language', label: settingsCopy('Interface language') },
    ...(learningAreas ? [{ key: 'learning', icon: BookOpen, anchor: 'profile-learning-areas', label: settingsCopy('Learning areas') }] : []),
  ];
  const savedName = account.full_name || '';
  const nameRevision = account.display_name_revision ?? 0;
  const savedDraft = account.display_name_draft ?? emptyNameDraft;
  const readProfile = useCallback(async () => {
    const latest = await checkUserAuth({ quiet: true, passive: true });
    if (!latest || latest.id !== account.id) throw Error('Profile readback unavailable.');
    return latest;
  }, [account.id, checkUserAuth]);
  const writeEdit = useCallback((payload, commandId, expectedRevision) => updateUser({
    display_name_edit: { version: 1, commandId, expectedRevision, payload },
  }, { expectedUserId: account.id }), [account.id, updateUser]);
  const readDraft = useCallback(async () => (await readProfile()).display_name_draft ?? emptyNameDraft, [readProfile]);
  const writeDraft = useCallback(async (value, commandId, revision) =>
    (await writeEdit({ draft: value }, commandId, revision)).display_name_draft, [writeEdit]);
  const draft = useClassroomDraft(savedDraft, { read: readDraft, write: writeDraft, followSaved: true });
  const action = useCareerAction();
  const restoring = useIsRestoring();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState(null);
  const value = draft.value?.name ?? savedName;
  const changed = draft.value && draft.value.baseRevision !== nameRevision;
  const busy = action.pending || restoring || draft.readOnly;
  const canApply = !busy && !checking && !changed && !draft.unsettled && draft.phase !== 'conflict' &&
    draft.saved.revision === savedDraft.revision && Boolean(value.trim()) && value.trim() !== savedName;

  function editName(name) {
    draft.setValue(current => name === savedName ? null : { baseRevision: current?.baseRevision ?? nameRevision, name });
    setMessage(null);
  }

  const savedLanguage = account.preferred_language || 'English';
  const savedLanguageSupported = supportedLanguages.some(([stored]) => stored === savedLanguage);

  async function refresh() {
    setChecking(true); setMessage(null);
    try {
      await readProfile();
      setMessage({ text: t('Profile checked against your account.') });
    } catch {
      setMessage({ error: true, text: t('Could not check your profile. Try again when connected.') });
    } finally { setChecking(false); }
  }
  async function save(event) {
    event.preventDefault();
    if (!canApply) return;
    setMessage(null);
    const revision = draft.saved.revision;
    await action.run('apply-name:' + revision, async commandId => {
      try {
        const receipt = await writeEdit({ apply: true }, commandId, revision);
        const latest = await readProfile();
        if (latest.full_name !== value.trim() || latest.display_name_draft?.value !== null ||
            latest.display_name_draft.revision !== receipt.display_name_draft.revision) {
          throw Object.assign(Error('The saved profile changed.'), { status: 409 });
        }
        setMessage({ text: t('Display name saved to your account.') });
      } catch (error) {
        if (error.status === 409) await readProfile().catch(() => {});
        throw error;
      }
    });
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
      <div className="profile-plan"><ConnectedPlanBadge key={account.id} />
        <Link className="profile-plan-link" to="/dashboard/subscription">{t('Plans & usage')}</Link>
      </div>
    </header>
    {settingsEnabled && <SavedSectionNavigation preferenceKey="profileSection" sections={profileSections}
      label={settingsCopy('Profile sections')} locale={locale} />}
    <div className="settings-groups">
    <ProfilePhotoEditor t={t} />
    <section className="settings-group" id="profile-display-name">
      <h2 className="settings-section-title">{profileText(locale, 'Account display name')}</h2>
      <p className="v-muted">{profileText(locale, 'Your display name applies to this account. Language and learning areas belong to the active workspace.')}</p>
      <form onSubmit={save} className="settings-profile-form">
        <label htmlFor="connected-display-name" className="settings-field-label">{t('Display name')}</label>
        <input id="connected-display-name" className="v-field settings-field" value={value} required maxLength={80} disabled={busy}
          onChange={event => editName(event.target.value)} />
        {changed && <div className="v-notice">
          <p role="alert">{t('The name on your account is now')} <strong>{savedName || 'blank'}</strong>.</p>
          {draft.phase !== 'conflict' && <button type="button" className="v-button" disabled={busy || draft.phase === 'retry'}
            onClick={() => draft.setValue(current => ({ ...current, baseRevision: nameRevision }))}>{draftCopy('Keep my edits')}</button>}
        </div>}
        <ClassroomDraftStatus draft={draft} copy={key => profileText(locale, t(draftCopy(key)))} leaveLabel="Leave profile editor?"
          disabled={busy} statusLabel={draft.value || draft.unsettled ? undefined : ''} />
        <div className="settings-form-actions">
          <button className="v-button primary" disabled={!canApply}>{action.pending ? t('Saving…') : t('Save name')}</button>
          <button type="button" className="v-button" disabled={action.pending || restoring || checking} onClick={refresh}>{checking ? t('Checking…') : t('Refresh profile')}</button>
          {draft.value && <button type="button" className="v-button" disabled={busy || ['conflict', 'retry'].includes(draft.phase)}
            onClick={() => { draft.setValue(null); setMessage(null); }}>{t('Discard edits')}</button>}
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
        {action.notice && !message && <p className="v-notice v-error settings-form-message" role="alert">{t(action.notice)}</p>}
      </form>
    </section>
    {settingsEnabled && <section className="settings-group" id="profile-interface-language">
      <h2 className="settings-section-title">{settingsCopy('Interface language')}</h2>
      <p className="v-muted" lang={locale}>{supportedLanguages.find(([, , code]) => code === locale)?.[1]}</p>
      <Link className="v-button mt-3" to="/dashboard/personalization?section=language#settings-language">{settingsCopy('Language & Region')}</Link>
    </section>}
    {learningAreas && <section className="settings-group" id="profile-learning-areas">
      <h2 className="settings-section-title">{profileText(locale, 'Learning areas')}</h2>
      {account.subjects?.length ? <ul className="settings-subject-list">{account.subjects.map(subject => <li key={subject}>{subject}</li>)}</ul> : <p className="v-muted">{profileText(locale, 'No learning areas added yet.')}</p>}
      <Link className="v-button mt-4" to="/dashboard/learn">{profileText(locale, 'Open Learn')}</Link>
      {account.account_features?.stage_profile_transfer && <Link className="v-button mt-4" to="/dashboard/profile?view=learning-stage">
        {profileText(locale, 'Learning-stage records')}
      </Link>}
    </section>}
    </div>
  </div>;
}
