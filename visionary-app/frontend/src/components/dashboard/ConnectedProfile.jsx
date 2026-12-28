import { BookOpen, Camera, Globe, UserRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { profileText } from '@/lib/profileCopy';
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

const languageNames = { en: 'English', hi: 'हिन्दी', bn: 'বাংলা' };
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
  const { data } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const settingsCopy = workspaceSettingsCopy(locale);
  const draftCopy = classroomCopy(locale);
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
  const [message, setMessage] = useState(null);
  const value = draft.value?.name ?? savedName;
  const changed = draft.value && draft.value.baseRevision !== nameRevision;
  const busy = action.pending || restoring || draft.readOnly;
  const canApply = !busy && !changed && !draft.unsettled && draft.phase !== 'conflict' &&
    draft.saved.revision === savedDraft.revision && Boolean(value.trim()) && value.trim() !== savedName;

  function editName(name) {
    draft.setValue(current => name === savedName ? null : { baseRevision: current?.baseRevision ?? nameRevision, name });
    setMessage(null);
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
        setMessage(t('Display name saved to your account.'));
      } catch (error) {
        if (error.status === 409) await readProfile().catch(() => {});
        throw error;
      }
    });
  }

  return <div className="v-page v-profile-page settings-page account-profile-page" lang={locale}>
    <header className="settings-heading">
      <h1 className="v-title">{t('Your profile')}</h1>
    </header>
    <SavedSectionNavigation preferenceKey="profileSection" sections={profileSections}
      label={settingsCopy('Profile sections')} locale={locale} />
    <div className="settings-groups">
    <ProfilePhotoEditor t={t} />
    <section className="settings-group" id="profile-display-name" tabIndex={-1}>
      <h2 className="settings-section-title">{profileText(locale, 'Account display name')}</h2>
      <form onSubmit={save} className="settings-profile-form">
        <label htmlFor="connected-display-name" className="settings-field-label">{t('Display name')}</label>
        <input id="connected-display-name" className="v-field settings-field" value={value} required maxLength={80} disabled={busy}
          onChange={event => editName(event.target.value)} />
        {changed && <div className="v-notice">
          <p role="alert">{t('The name on your account is now')} <strong>{savedName || 'blank'}</strong>.</p>
          {draft.phase !== 'conflict' && <button type="button" className="v-button" disabled={busy || draft.phase === 'retry'}
            onClick={() => draft.setValue(current => ({ ...current, baseRevision: nameRevision }))}>{draftCopy('Keep my edits')}</button>}
        </div>}
        <ClassroomDraftStatus draft={draft} copy={key => profileText(locale, t(draftCopy(key)))} leaveLabel="Leave profile editor?" autoSaveOnly
          disabled={busy} statusLabel={draft.unsettled ? undefined : draft.value && !changed && !action.pending
            ? settingsCopy('Draft saved. Save changes to update your display name.') : ''} />
        <div className="settings-form-actions">
          <button className="v-button primary" disabled={!canApply}>{action.pending ? t('Saving…') : settingsCopy('Save changes')}</button>
          {draft.value && <button type="button" className="v-button" disabled={busy || ['conflict', 'retry'].includes(draft.phase)}
            onClick={() => { draft.setValue(null); setMessage(null); }}>{t('Discard edits')}</button>}
        </div>
        {message && <p className="v-notice settings-form-message" role="status">{message}</p>}
        {action.notice && !message && <p className="v-notice v-error settings-form-message" role="alert">{t(action.notice)}</p>}
      </form>
    </section>
    <section className="settings-group" id="profile-interface-language" tabIndex={-1}>
      <h2 className="settings-section-title">{settingsCopy('Interface language')}</h2>
      <p className="v-muted" lang={locale}>{languageNames[locale]}</p>
      <Link className="v-button mt-3" to="/dashboard/personalization?section=language#settings-language">{settingsCopy('Language & Region')}</Link>
    </section>
    {learningAreas && <section className="settings-group" id="profile-learning-areas" tabIndex={-1}>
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
