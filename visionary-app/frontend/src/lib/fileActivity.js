export const activityIconKinds = {
  'files.upload.complete': 'uploaded',
  'files.folder.create': 'folder',
  'files.item.rename': 'renamed',
  'files.item.description': 'edited',
  'files.item.move': 'moved',
  'files.item.duplicate': 'copied',
  'files.item.shortcut': 'shortcut',
  'files.item.color': 'colored',
  'files.item.trash': 'trashed',
  'files.item.restore': 'restored',
  'files.item.share': 'shared',
  'files.item.share.revoke': 'removed',
  'files.item.share.change': 'shared',
  'files.item.link.create': 'linked',
  'files.item.link.update': 'linked',
  'files.item.link.revoke': 'removed',
  'files.item.open': 'opened',
  'files.item.version.restore': 'restored',
  'files.item.comment': 'commented',
};

const phrases = {
  'files.upload.complete': 'Uploaded {name}',
  'files.folder.create': 'Created folder {name}',
  'files.item.rename': 'Renamed {name}',
  'files.item.description': 'Edited the description of {name}',
  'files.item.move': 'Moved {name}',
  'files.item.duplicate': 'Copied {name}',
  'files.item.shortcut': 'Added a shortcut to {name}',
  'files.item.color': 'Changed the colour of {name}',
  'files.item.trash': 'Moved {name} to bin',
  'files.item.restore': 'Restored {name} from bin',
  'files.item.share': 'Shared {name}',
  'files.item.share.revoke': 'Removed access to {name}',
  'files.item.share.change': 'Updated access to {name}',
  'files.item.link.create': 'Created a link to {name}',
  'files.item.link.update': 'Updated a link to {name}',
  'files.item.link.revoke': 'Revoked a link to {name}',
  'files.item.open': 'Opened {name}',
  'files.item.version.restore': 'Restored a version of {name}',
  'files.item.comment': 'Commented on {name}',
};

export function activitySummary(kind, name, t) {
  const key = phrases[kind] || 'Updated {name}';
  return t(key, { name: name || '' });
}

// Keep activity rows copy-safe: names are rendered through t() so translated
// templates keep the filename verbatim as a replacement value.
export function activityActor(actorUid, accountId, t) {
  return actorUid === accountId ? t('You') : t('Collaborator');
}
