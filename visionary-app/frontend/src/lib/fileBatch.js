// One intent and command ID per item, retained only for this account session.
// A lost HTTP response can follow a committed operation. Never allocate a new
// command or infer a new star direction when the user asks us to retry it.
export function prepareFileBatch(action, items) {
  if (!['star', 'trash', 'restore', 'delete'].includes(action) || !items.length) throw Error('Invalid file operation.');
  const distinct = new Map(items.map(item => [item.id, item]));
  const starred = action === 'star' ? !items.every(item => item.starred) : undefined;
  return {
    action, starred,
    rows: [...distinct.values()].map(({ id, name, updatedAt }) => ({
      id, name, expectedUpdatedAt: updatedAt, commandId: crypto.randomUUID(), status: 'pending',
    })),
  };
}

const conflicts = new Set(['item_changed', 'command_conflict', 'file_unavailable', 'access_denied', 'forbidden', 'folder_cycle', 'audience_changed']);
export const retryableRow = row => row.status === 'failed' && !conflicts.has(row.code);

export function restartFileBatch(batch) {
  return { ...batch, rows: batch.rows.map(row => retryableRow(row)
    ? { ...row, status: 'pending', code: undefined } : row) };
}

async function executeRow(client, batch, row, signal) {
  const { id, commandId, expectedUpdatedAt } = row;
  const guard = { commandId, expectedUpdatedAt };
  if (batch.action !== 'star' && !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    throw Object.assign(Error('Missing file version.'), { code: 'item_changed' });
  }
  switch (batch.action) {
    case 'star': {
      const { item } = await client.star(id, batch.starred, signal, commandId);
      if (item?.id === id && item.starred === batch.starred) return;
      break;
    }
    case 'move': {
      const { item } = await client.move(id, batch.parentId, signal, expectedUpdatedAt, row.audience, row.sourceAudience, commandId);
      if (item?.id === id && item.parentId === batch.parentId) return;
      break;
    }
    case 'trash': {
      const receipt = await client.trash(id, signal, guard);
      if (receipt?.id === id && receipt.trashed === true) return;
      break;
    }
    case 'restore': {
      const { item } = await client.restore(id, signal, undefined, guard);
      if (item?.id === id && item.trashedAt === null) return;
      break;
    }
    case 'delete': {
      const receipt = await client.deleteForever(id, signal, guard);
      if (receipt?.id === id && receipt.deleted === true) return;
      break;
    }
  }
  throw Error('Invalid batch receipt.');
}

export async function dispatchFileBatch(client, batch, signal, publish) {
  const rows = [...batch.rows];
  for (const [index, row] of rows.entries()) {
    if (signal.aborted) return null;
    if (row.status !== 'pending') continue;
    try {
      await executeRow(client, batch, row, signal);
      rows[index] = { ...row, status: 'complete' };
    } catch (error) {
      const code = conflicts.has(error?.code) ? error.code : 'unconfirmed';
      rows[index] = { ...row, status: 'failed', code };
    }
    if (signal.aborted) return null;
    publish({ ...batch, rows: [...rows] });
  }
  return { ...batch, rows };
}
