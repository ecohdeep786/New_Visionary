// The server computes grants. The UI only describes them and returns the
// exact tokens it received. Never report an incomplete response as private.
const roles = new Set(['viewer', 'commenter', 'editor']);
const count = value => Number.isSafeInteger(value) && value >= 0;
const grant = value => value === null || roles.has(value);
const fingerprint = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function checkedMoveReview(review, itemId, parentId) {
  const links = review?.links;
  if (!review || review.itemId !== itemId || review.parentId !== parentId ||
      !fingerprint(review.sourceAudience) || !(review.audience === null || fingerprint(review.audience)) ||
      typeof review.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(review.expectedUpdatedAt)) ||
      !count(review.itemCount) || !review.itemCount || !count(review.shortcutCount) || review.shortcutCount > review.itemCount ||
      !count(review.classworkCount) || !count(review.suspendedCount) ||
      !Array.isArray(review.people) || !links ||
      ![links.before, links.after, links.lost, links.gained, links.retained].every(count) ||
      links.before !== links.lost + links.retained || links.after !== links.gained + links.retained ||
      review.people.some(person => !person || typeof person.recipientEmail !== 'string' || !person.recipientEmail.trim() ||
        !(person.before || person.after) || !grant(person.before) || !grant(person.after) ||
        typeof person.direct !== 'boolean' || typeof person.viaLink !== 'boolean' ||
        typeof person.includesRoot !== 'boolean' || !count(person.itemCount) ||
        person.itemCount < 1 || person.itemCount > review.itemCount)) {
    throw new Error('Incomplete move review.');
  }
  return review;
}

export function moveChange(person) {
  if (!person.after) return 'loss';
  if (!person.before) return 'gain';
  return person.before === person.after ? 'keep' : 'change';
}

export function moveConsent(review) {
  const transitions = new Set(review.people.map(moveChange));
  if (transitions.has('loss') || transitions.has('change') || review.links.lost || review.suspendedCount) return 'changes';
  return transitions.has('gain') || review.links.gained ? 'grant' : null;
}

export function reviewIdentity(review) {
  return JSON.stringify([review.itemId, review.parentId, review.expectedUpdatedAt, review.audience, review.sourceAudience]);
}

// Keep only IDs in memory. Never show a previously viewed name after a
// workspace or permission change. Every label comes from the latest listing.
export function rememberDestination(previous, id) {
  return id ? [id, ...previous.filter(value => value !== id)].slice(0, 6) : previous;
}

export function folderPath(folder, byId) {
  const names = [];
  const visited = new Set();
  let current = folder;
  while (current && !visited.has(current.id)) {
    names.push(current.name);
    visited.add(current.id);
    current = byId.get(current.parentId);
  }
  return names.reverse().join(' / ');
}

export function forbiddenDestinations(folders, item, mode) {
  const selection = Array.isArray(item) ? item : [item];
  const roots = selection.filter(row => row?.kind === 'folder');
  if (mode === 'shortcut' || !roots.length) return new Set();
  const children = new Map();
  for (const { id, parentId } of folders) {
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(id);
  }
  const blocked = new Set(roots.map(row => row.id));
  for (const parent of blocked) {
    for (const id of children.get(parent) || []) blocked.add(id);
  }
  return blocked;
}

export function folderChoices({ folders, byId, blocked, tab, query, recent, destination }) {
  const term = query.trim().toLowerCase();
  const ranks = new Map(recent.map((id, i) => [id, i]));
  const results = [];
  for (const folder of folders) {
    const suggested = ranks.has(folder.id) && !blocked.has(folder.id);
    if (!term && tab === 'suggested' && folder.parentId && !folder.starred && !suggested && folder.id !== destination) continue;
    if (!term && tab === 'starred' && !folder.starred) continue;
    const path = folderPath(folder, byId);
    if (term && !path.toLowerCase().includes(term)) continue;
    results.push({ ...folder, path, blocked: blocked.has(folder.id), recent: suggested });
  }
  const rank = row => tab === 'suggested' && !term
    ? row.id === destination ? -1 : row.recent ? ranks.get(row.id) : Infinity
    : Infinity;
  return results.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path) || a.id.localeCompare(b.id));
}

export const canMoveFile = item => Boolean(item?.id && !item.shared && !item.trashedAt && ['owner', 'editor'].includes(item.capability));

// A selected descendant stays in its selected ancestor. Never flatten a
// hierarchy when the current search results happen to include both.
export function planFileMoves(selection, byId, destination) {
  const sources = new Map(selection.map(item => [item.id, item]));
  const targets = [], included = [], unchanged = [];
  for (const item of sources.values()) {
    let parent = item.parentId;
    const visited = new Set();
    while (parent && !sources.has(parent)) {
      if (!byId.has(parent) || visited.has(parent)) return null;
      visited.add(parent);
      parent = byId.get(parent).parentId;
    }
    if (parent) included.push(item);
    else if ((item.parentId || null) === destination) unchanged.push(item);
    else targets.push(item);
  }
  return { targets, included, unchanged };
}

export async function reviewFileMoves(client, targets, parentId, signal) {
  const reviews = [];
  // Bound concurrent permission reads, cancel when the destination changes,
  // and keep review order independent of network delivery order.
  for (let index = 0; index < targets.length; index += 3) {
    signal.throwIfAborted();
    reviews.push(...await Promise.all(targets.slice(index, index + 3).map(item =>
      client.reviewMove(item.id, parentId, signal))));
  }
  signal.throwIfAborted();
  return reviews;
}

export function prepareFileMoves(targets, parentId, reviews, canReviewMoves) {
  if (!targets.length || !targets.every(canMoveFile) || new Set(targets.map(row => row.id)).size !== targets.length
    || typeof canReviewMoves !== 'boolean' || (canReviewMoves && reviews?.length !== targets.length)) {
    throw Error('Incomplete move selection.');
  }
  const rows = targets.map((item, index) => {
    const review = canReviewMoves ? checkedMoveReview(reviews[index], item.id, parentId) : null;
    if (!Number.isFinite(Date.parse(item.updatedAt)) || (review && review.expectedUpdatedAt !== item.updatedAt)
        || item.id === parentId || (item.parentId || null) === parentId) throw Error('Invalid move selection.');
    // Keep only write fences in the retry log, never the private audience.
    return {
      id: item.id, name: item.name, expectedUpdatedAt: item.updatedAt,
      commandId: crypto.randomUUID(), status: 'pending',
      audience: review?.audience || null, sourceAudience: review?.sourceAudience,
    };
  });
  return { action: 'move', rows, parentId };
}
