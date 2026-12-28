import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const backend = join(root, 'backend/upstream/backend');
const config = 'tsconfig.offline-contracts.json';
const { include } = JSON.parse(readFileSync(join(backend, config), 'utf8'));
const guard = new URL('./test-without-listeners.mjs', import.meta.url).href;
const suites = include.flatMap(pattern => {
  const component = /^(?:contracts|src)\/([a-z]+)\/\*\*\/\*\.ts$/.exec(pattern)?.[1];
  if (!component) throw new Error(`Unexpected contract source pattern ${pattern}`);
  const directory = join(root, 'backend/tests/contracts', component);
  const suffix = pattern === 'contracts/classroom/**/*.ts' ? '-model.test.mjs' : '.test.mjs';
  const tests = readdirSync(directory).filter(file => file.endsWith(suffix));
  if (!tests.length) throw new Error(`Missing tests for ${component}`);
  return tests.map(file => join(directory, file));
});

execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', config],
  { cwd: backend, stdio: 'inherit', windowsHide: true });
execFileSync(process.execPath, ['--import', guard, '--test', '--test-concurrency=2',
  ...suites, 'backend/tests/contracts/authority/deny-matrix.test.mjs',
  'frontend/tests/sync-coordinator.test.mjs', 'ml/vats/research-gate/research-gate.test.mjs',
  'scripts/tests/launch-coverage.test.mjs'],
  { cwd: root, stdio: 'inherit', windowsHide: true });
