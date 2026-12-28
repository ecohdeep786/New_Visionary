const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const positive = value => Number.isSafeInteger(value) && value > 0;
const invalid = () => Object.assign(new Error('Version history changed.'), { code: 'history_changed' });

// Keep the same command across a lost response. A new review of a different
// head is a different decision, even when restoring the same source version.
export function versionRestorer(send) {
  const pending = new Map();
  return async (id, revision, expectedHead, signal) => {
    if (!idPattern.test(id) || !positive(revision) || !positive(expectedHead) || revision >= expectedHead) throw invalid();
    const key = [id, revision, expectedHead].join('/');
    const body = pending.get(key) ?? { version: 1, commandId: crypto.randomUUID(), expectedHead };
    pending.set(key, body);
    try {
      const result = await send(id, revision, { method: 'POST', body, signal });
      if (result?.item?.id !== id || (result.revision ?? result.item.revision) !== expectedHead + 1) throw invalid();
      pending.delete(key);
      return result;
    } catch (cause) {
      if (cause?.status >= 400 && cause.status < 500 && cause.status !== 408) pending.delete(key);
      throw cause;
    }
  };
}

function validVersion(row, head) {
  return row && idPattern.test(row.id) && positive(row.revision) && row.revision <= head &&
    row.current === (row.revision === head) && typeof row.name === 'string' && row.name.trim() &&
    typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt)) &&
    positive(row.sizeBytes) && (row.savings === 0 || row.savings === row.sizeBytes) &&
    Number.isSafeInteger(row.generation) && row.generation >= 0 && typeof row.protected === 'boolean' &&
    (row.blocked === 'unavailable' || (row.protected === (row.generation % 2 === 1) && (
      row.current ? row.blocked === 'current' : row.protected ? row.blocked === 'protected' :
        [null, 'comment', 'referenced'].includes(row.blocked))));
}

export function checkedVersionHistory(reply, itemId, before) {
  if (reply?.itemId !== itemId || !positive(reply?.head) || !Array.isArray(reply.versions) ||
    reply.versions.length > 40 || (!before && reply.versions[0]?.revision !== reply.head)) throw invalid();
  let previous = before ?? Infinity;
  const ids = new Set();
  for (const row of reply.versions) {
    if (!validVersion(row, reply.head) || row.revision >= previous || ids.has(row.id)) throw invalid();
    previous = row.revision;
    ids.add(row.id);
  }
  if (reply.before !== null && (!reply.versions.length || reply.before !== previous)) throw invalid();
  return reply;
}

// Freeze the reviewed operation before rendering its confirmation. Background
// refetches must never replace the chosen revision with a different one.
export function versionReview(itemId, head, row, action) {
  if (action === 'restore') {
    // Shared editors receive ordinary version metadata without owner-only
    // protection controls or storage accounting.
    if (!idPattern.test(itemId) || !positive(head) || !idPattern.test(row?.id) || !positive(row.revision) ||
        row.revision >= head || row.current !== false || row.blocked === 'unavailable') throw invalid();
    return Object.freeze({
      itemId, revision: row.revision, name: row.name, sizeBytes: row.sizeBytes, createdAt: row.createdAt,
      command: Object.freeze({ action, expectedHead: head }),
    });
  }
  if (!idPattern.test(itemId) || !positive(head) || !validVersion(row, head) || row.blocked === 'unavailable' ||
    !(action === 'delete' ? row.blocked === null : action === (row.protected ? 'release' : 'protect'))) throw invalid();
  return Object.freeze({
    itemId, revision: row.revision, name: row.name, sizeBytes: row.sizeBytes, createdAt: row.createdAt,
    command: Object.freeze({ commandId: crypto.randomUUID(), action, revisionId: row.id,
      expectedHead: head, expectedGeneration: row.generation, expectedSavings: row.savings }),
  });
}

export function checkedVersionChange(reply, review) {
  const { itemId, revision, command } = review;
  if (reply?.itemId !== itemId || reply?.revisionId !== command.revisionId || reply?.revision !== revision ||
    reply?.action !== command.action || reply?.generation !== command.expectedGeneration + (command.action === 'delete' ? 0 : 1))
    throw invalid();
  return reply;
}
