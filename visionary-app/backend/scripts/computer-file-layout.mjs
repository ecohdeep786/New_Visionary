import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';

// Files imported directly by the local adapter, relative to the backend.
// The bridge and operator check must agree before either calls it usable.
export const fileRuntimeEntries = Object.freeze([
  'scripts/computer-file-database.mjs',
  'scripts/local-files.mjs',
  'scripts/local-files.database.mjs',
  'scripts/local-files.identity.mjs',
  ...[
    'workspace-files/workspace-files.service',
    'workspace-files/workspace-files.storage',
    'workspace-files/workspace-files.contract',
    'workspace-files/workspace-files.usage',
    'workspace-apps/workspace-apps.authority',
    'workspace-apps/workspace-activity',
    'workspaces/workspace-runtime-identity',
    'data/migration-identities',
    'data/migration-registry',
    'data/migration-runner',
    'data/migration-store',
  ].map(name => 'upstream/backend/dist/src/' + name + '.js'),
  'upstream/backend/node_modules/@nestjs/common/index.js',
  'upstream/backend/node_modules/@prisma/client/default.js',
  'upstream/backend/node_modules/.prisma/client/default.js',
]);

// A cached adapter still writes by path. Identify the directory itself as
// well as the proof, so moving the store cannot redirect the next request.
export async function fileStoreIdentity(directory) {
  const root = join(directory, 'objects');
  const marker = join(root, '.visionary-file-instance');
  const folder = await lstat(root, { bigint: true });
  if (!folder.isDirectory() || await realpath(root) !== root) throw Error('File store unavailable.');
  const info = await lstat(marker, { bigint: true });
  if (!info.isFile() || info.nlink !== 1n || info.size !== 64n || await realpath(marker) !== marker)
    throw Error('File marker unavailable.');
  const proof = await readFile(marker, 'utf8');
  if (!/^[a-f0-9]{64}$/.test(proof)) throw Error('Invalid File marker.');
  return createHash('sha256').update([folder.dev, folder.ino, info.dev, info.ino, proof].join(':')).digest('hex');
}
