import { confirmedCopy, DeviceImportError, importIssue, readDeviceImport, sourceLimit } from './deviceImport.js';
import { ownedPickerText } from './filePickerSources.js';

const matches = ['id', 'name', 'revision', 'mimeType', 'sizeBytes', 'digest'];
const allowed = {
  documents: ['text/plain', 'text/markdown', 'text/csv', 'application/json'],
  sheets: ['text/plain', 'text/csv'],
};

// Review authorizes one version of one personal file. Keep the same immutable
// byte buffer for both the hash check and the existing safe device parser.
async function verifiedBytes(app, file, files, client, signal) {
  const owns = item => ownedPickerText(item, client.workspaceId, client.accountId);
  signal.throwIfAborted();
  if (!owns(file) || !allowed[app]?.includes(file.mimeType) || !file.id || !file.name?.trim()
    || !Number.isSafeInteger(file.revision) || file.revision < 1 || !/^[0-9a-f]{64}$/.test(file.digest)
    || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1) throw new DeviceImportError('unreadable');
  if (file.sizeBytes > sourceLimit) throw new DeviceImportError('sourceLimit');
  const { item, capabilities } = await files.detail(file.id, signal);
  signal.throwIfAborted();
  if (!owns(item) || capabilities?.edit !== true) throw new DeviceImportError('denied');
  if (!matches.every(key => item[key] === file[key])) throw new DeviceImportError('unreadable');
  const { blob, mimeType } = await files.content(file.id, { version: file.revision, signal });
  signal.throwIfAborted();
  if (blob.size !== file.sizeBytes || mimeType?.split(';')[0] !== file.mimeType
    || (blob.type && blob.type.split(';')[0] !== file.mimeType)) throw new DeviceImportError('unreadable');
  const bytes = await blob.arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== file.sizeBytes) throw new DeviceImportError('unreadable');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  signal.throwIfAborted();
  if (Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') !== file.digest) throw new DeviceImportError('unreadable');
  return bytes;
}

export async function createComputerCopy(app, file, files, client, signal) {
  const bytes = await verifiedBytes(app, file, files, client, signal);
  const name = app === 'sheets' ? 'source.csv' : file.mimeType === 'text/markdown' ? 'source.md' : 'source.txt';
  const content = await readDeviceImport(app, { name, size: bytes.byteLength, arrayBuffer: () => bytes });
  const title = file.name.replace(/\.[^.]+$/, '').trim() || file.name.trim();
  const issue = importIssue(title, content);
  if (issue) throw new DeviceImportError(issue);
  content.title = title;
  signal.throwIfAborted();
  let created;
  try {
    created = await client.appCreate(app, title, content, signal);
  } catch (error) {
    signal.throwIfAborted();
    throw new DeviceImportError(error?.status >= 400 && error.status < 500 ? 'failed' : 'uncertain');
  }
  signal.throwIfAborted();
  if (!confirmedCopy(created, app, client.workspaceId, content)) throw new DeviceImportError('uncertain');
  return created;
}
