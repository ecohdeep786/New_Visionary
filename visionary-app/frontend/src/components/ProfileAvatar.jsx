import { profileInitials, validProfilePhoto } from '@/lib/profilePhoto';

/* The single face used wherever a person appears. Classroom surfaces already
   own their avatar sizing, so AvatarFace fills their circle; ProfileAvatar is
   the self-contained account face used by the top bar and profile page. */
export function AvatarFace({ name, photo }) {
  const source = validProfilePhoto(photo);
  return source
    ? <img className="v-avatar-image" src={source} alt="" aria-hidden="true" draggable="false" />
    : <span aria-hidden="true">{profileInitials(name)}</span>;
}

export default function ProfileAvatar({ name, photo, size = 44, className = '' }) {
  const source = validProfilePhoto(photo);
  return <span className={'profile-avatar' + (source ? ' has-photo' : '') + (className ? ' ' + className : '')}
    style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.38)) }}>
    {source
      ? <img className="v-avatar-image" src={source} alt="" aria-hidden="true" draggable="false" />
      : <span aria-hidden="true">{profileInitials(name)}</span>}
  </span>;
}
