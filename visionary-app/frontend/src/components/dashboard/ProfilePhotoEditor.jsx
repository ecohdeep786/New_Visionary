import { useRef, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import ProfileAvatar from '@/components/ProfileAvatar';
import { profileInitials, readProfilePhoto, validProfilePhoto } from '@/lib/profilePhoto';
import { accountContact } from '@/lib/accountContact';

/* Apple ID's photo step, reduced to one gesture: the portrait is the control.
 * Choosing a file prepares the square and saves it immediately, so there is no
 * separate confirm step. Removal stays deliberate: a quiet red action, then an
 * inline confirmation beside it. */
export default function ProfilePhotoEditor({ t }) {
  const { account, updateUser } = useAuth();
  const input = useRef(null);
  const [prepared, setPrepared] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [notice, setNotice] = useState(null);
  const saved = validProfilePhoto(account.photo_url);
  const preview = prepared ?? saved;
  const contact = accountContact(account.email, account.phone_number);
  const name = account.full_name || contact || t('Your account');
  const photoAction = preview ? t('Edit') : profileInitials(account.full_name) + ' ' + t('Add photo');

  const failure = code => t(code === 'photo/type' ? 'Choose a JPG, PNG or WebP photo.'
    : code === 'photo/size' ? 'That photo is larger than 25 MB. Choose a smaller one.'
      : 'That photo could not be prepared. Choose another photo.');

  async function write(next) {
    try {
      await updateUser({ photo_url: next }, { expectedUserId: account.id });
      setPrepared(null);
      setNotice({ text: t('Profile photo saved to your account.') });
      return true;
    } catch (error) {
      setPrepared(next);
      setNotice({
        error: true,
        retry: next,
        text: error?.status === 413 ? t('That photo is too large to save.')
          : t('Your photo could not be saved. Try again.'),
      });
      return false;
    }
  }

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setNotice(null); setConfirmRemove(false); setPrepared(null); setBusy(true);
    try {
      const next = await readProfilePhoto(file);
      setPrepared(next);
      await write(next);
    } catch (error) {
      setNotice({ error: true, text: failure(error?.code) });
    } finally { setBusy(false); }
  }

  async function retry() {
    if (!notice?.retry) return;
    setBusy(true); setNotice(null);
    try { await write(notice.retry); } finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setNotice(null);
    try {
      await updateUser({ photo_url: '' }, { expectedUserId: account.id });
      setPrepared(null); setConfirmRemove(false);
      setNotice({ text: t('Profile photo removed.') });
    } catch {
      setNotice({ error: true, text: t('Your photo could not be removed. Try again.') });
    } finally { setBusy(false); }
  }

  return <section className="settings-group profile-photo-group" id="profile-photo" tabIndex={-1}
    aria-labelledby="profile-photo-heading" aria-busy={busy || undefined}>
    <h2 id="profile-photo-heading" className="sr-only">{t('Profile photo')}</h2>
    <div className="profile-photo-editor">
      <div className="profile-photo-figure">
        <button type="button" className="profile-photo-trigger" disabled={busy}
          aria-label={photoAction + ' · ' + t('Profile photo')}
          onClick={() => input.current?.click()}>
          <ProfileAvatar name={account.full_name} photo={preview} size={116} className="profile-photo-avatar" />{' '}
          <span className="profile-photo-edit" aria-hidden="true">{t(preview ? 'Edit' : 'Add photo')}</span>
        </button>
        {busy && <span className="profile-photo-progress" role="status"><span className="sr-only">{t('Saving…')}</span></span>}
      </div>
      <p className="profile-photo-name">{name}</p>
      {contact && contact !== name && <p className="settings-account-email profile-photo-email"><bdi>{contact}</bdi></p>}
      {saved && (confirmRemove
        ? <div className="profile-photo-confirm">
            <button type="button" className="profile-photo-remove" disabled={busy} onClick={remove}>
              {busy ? t('Removing…') : t('Remove photo')}
            </button>
            <button type="button" className="profile-photo-cancel" disabled={busy}
              onClick={() => setConfirmRemove(false)}>{t('Cancel')}</button>
          </div>
        : <button type="button" className="profile-photo-remove" disabled={busy}
            onClick={() => { setConfirmRemove(true); setNotice(null); }}>{t('Remove photo')}</button>)}
      {notice && <p className={notice.error ? 'v-notice v-error profile-photo-message' : 'v-notice profile-photo-message'}
        role={notice.error ? 'alert' : 'status'}>
        {notice.text}
        {notice.error && notice.retry && <button type="button" className="profile-photo-retry" disabled={busy}
          onClick={retry}>{t('Try again')}</button>}
      </p>}
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={choose} />
    </div>
  </section>;
}
