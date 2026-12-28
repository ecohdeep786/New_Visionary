// KAN-119 checks the structure of the denial checklist only. A source
// marker is insufficient evidence of route enforcement or a hosted result.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..'); // visionary-app root

const DENY_CASES = [
  'wrong-user', 'wrong-workspace', 'wrong-role', 'wrong-object',
  'consent-expiry', 'source-withdrawal', 'stale-revision-or-concurrent-write', 'changed-account',
];

export function buildDenyMatrix(surfacePath) {
  const surface = JSON.parse(readFileSync(surfacePath, 'utf8'));
  const endpoints = Array.isArray(surface.endpoints) ? surface.endpoints : Object.values(surface.endpoints || {});
  if (!endpoints.length) throw new Error('No registered endpoints in the surface manifest');
  const rows = [];
  const structural = [];
  for (const ep of endpoints) {
    const file = resolve(root, ep.file);
    const fileExists = existsSync(file);
    let guarded = false;
    if (fileExists) {
      const src = readFileSync(file, 'utf8');
      // The product's server-authority surface: controllers extend the
      // ProductRequestAuthority base (per-handler verified-UID commands) or
      // carry explicit Nest guards. Anything else fails closed.
      guarded = /extends\s+ProductRequestAuthority/.test(src) || /@UseGuards\(/.test(src);
    }
    structural.push({ endpoint: `${ep.method} ${ep.path}`, controller: ep.controller, sourceFile: ep.file, fileExists, guarded });
    for (const denyCase of DENY_CASES) {
      rows.push({ endpoint: `${ep.method} ${ep.path}`, denyCase, controller: ep.controller, sourceFile: ep.file, live: 'pending-hosted' });
    }
  }
  return { contract: 'accept03-deny-matrix.v1', denyCases: [...DENY_CASES], endpointCount: endpoints.length, rows, structural };
}

export function assertMatrixComplete(matrix) {
  const problems = [];
  if (!matrix.structural.length || matrix.structural.length !== matrix.endpointCount)
    problems.push('endpoint count mismatch');
  if (matrix.denyCases.length !== DENY_CASES.length || !DENY_CASES.every(name => matrix.denyCases.includes(name)))
    problems.push('required denial cases changed');
  if (matrix.endpointCount * DENY_CASES.length !== matrix.rows.length) problems.push('row count mismatch');
  const expected = new Map();
  for (const s of matrix.structural) {
    if (!s.endpoint || expected.has(s.endpoint)) problems.push('missing or duplicate endpoint');
    expected.set(s.endpoint, { source: s, cases: new Set(DENY_CASES) });
    if (s.fileExists !== true || !s.sourceFile) problems.push(`missing controller source: ${s.endpoint}`);
    if (s.guarded !== true) problems.push(`no server-authority guard in source: ${s.endpoint}`);
  }
  for (const row of matrix.rows) {
    const item = expected.get(row.endpoint);
    if (!item || !item.cases.delete(row.denyCase)) problems.push('unexpected or duplicate matrix row');
    else if (row.controller !== item.source.controller || row.sourceFile !== item.source.sourceFile)
      problems.push(`controller mismatch: ${row.endpoint}`);
  }
  for (const [endpoint, item] of expected) if (item.cases.size) problems.push(`missing cases: ${endpoint}`);
  return { complete: problems.length === 0, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const matrix = buildDenyMatrix(resolve(root, 'docs/architecture/tracking/product-surface.json'));
  const verdict = assertMatrixComplete(matrix);
  if (process.argv.length > 2) throw new Error('This check is offline and takes no arguments.');
  console.log(JSON.stringify({ endpointCount: matrix.endpointCount, rows: matrix.rows.length, ...verdict }));
  if (!verdict.complete) process.exitCode = 1;
}
