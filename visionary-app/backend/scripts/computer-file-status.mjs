// Read-only operator check. Never load a module from the configured paths,
// contact a database, look up a person or print private configuration.
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireRunningDatabase } from './computer-file-database.mjs';

async function regular(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1 || await realpath(path) !== path) throw Error();
  return path;
}

async function contents(path) {
  return readFile(await regular(path), 'utf8');
}

export async function inspectComputerFiles(product, directory) {
  const issues = [];
  const frontend = join(product, 'frontend');
  try {
    if (await realpath(directory) !== directory) return ['directory'];
    const config = JSON.parse(await contents(join(directory, 'runtime.json')));
    if (config.version !== 1) issues.push('runtime');
    if (config.frontendRoot !== frontend || await realpath(frontend) !== frontend) issues.push('frontend');
    if (config.product !== product || await realpath(product) !== product) issues.push('product');
  } catch { issues.push('runtime'); }
  try {
    const pin = JSON.parse(await contents(join(frontend, '.visionary-file-computer.local')));
    if (pin.storage !== 'computer') issues.push('pin');
  } catch { issues.push('pin'); }
  try {
    for (const file of ['scripts/computer-file-database.mjs', 'scripts/computer-file-backup.mjs',
      'scripts/local-files.mjs', 'scripts/local-files.identity.mjs',
      'upstream/backend/dist/src/workspace-files/workspace-files.service.js'])
      await regular(join(product, 'backend', file));
  } catch { issues.push('build'); }
  try {
    const instance = await contents(join(directory, 'objects', '.visionary-file-instance'));
    if (!/^[a-f0-9]{64}$/.test(instance)) issues.push('marker');
  } catch { issues.push('marker'); }
  try {
    const cluster = join(directory, 'postgres');
    await regular(join(cluster, 'postmaster.pid'));
    requireRunningDatabase(cluster);
  } catch { issues.push('database'); }
  return issues;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA || process.env.NODE_ENV === 'production' ||
      process.env.CI || process.env.K_SERVICE || process.env.CLOUD_RUN_JOB) {
    console.error('Use a local Windows development checkout.');
    process.exitCode = 1;
  } else {
    const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
    const directory = resolve(process.env.LOCALAPPDATA, 'Visionary', 'FileDevelopment');
    const issues = await inspectComputerFiles(root, directory);
    if (issues.length) {
      console.error('File prerequisites unavailable: ' + issues.join(', '));
      process.exitCode = 1;
    } else console.log('Local prerequisites found. Access, backup and restore still require separate verification.');
  }
}
