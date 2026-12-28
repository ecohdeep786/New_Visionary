import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..');
const require_ = createRequire(repoRoot + '/package.json');
const { buildDenyMatrix, assertMatrixComplete } = require_(resolve(repoRoot, 'scripts/deny-matrix.mjs'));

const SURFACE = resolve(repoRoot, 'docs/architecture/tracking/product-surface.json');

test('ACCEPT-03 deny matrix: counts alone cannot establish exact coverage', () => {
  const original = buildDenyMatrix(SURFACE);
  for (const mutate of [
    m => { m.rows[0].endpoint = 'unlisted'; },
    m => { m.rows[0].denyCase = 'unknown'; },
    m => { m.rows[0].sourceFile = 'other.ts'; },
    m => { m.rows[0].controller = 'Unrelated'; },
    m => { m.structural.pop(); },
    m => { m.structural[0] = m.structural[1]; },
    m => { m.denyCases.pop(); m.rows = m.rows.filter(row => m.denyCases.includes(row.denyCase)); },
    m => { m.rows = []; m.endpointCount = 0; m.structural = []; },
  ]) {
    const copy = structuredClone(original);
    mutate(copy);
    assert.equal(assertMatrixComplete(copy).complete, false, String(mutate));
  }
  assert.equal(assertMatrixComplete(original).complete, true);
});

test('ACCEPT-03 deny matrix: every registered endpoint is guarded in source and 8 deny cases are complete', () => {
  const matrix = buildDenyMatrix(SURFACE);
  assert.ok(matrix.endpointCount >= 26, 'the registered surface carries the audited endpoint set');
  const verdict = assertMatrixComplete(matrix);
  assert.deepEqual(verdict.problems, [], 'every endpoint must have its controller source WITH server-authority guards');
  assert.equal(matrix.rows.length, matrix.endpointCount * 8, '8 deny cases per endpoint, no duplicates');
  for (const row of matrix.rows) {
    assert.equal(row.live, 'pending-hosted', 'the live anonymous-probe half is founder-hosted, honestly pending');
  }
  const parsed = JSON.parse(JSON.stringify(matrix));
  assert.equal(parsed.contract, 'accept03-deny-matrix.v1');
});

test('ACCEPT-03 deny matrix: missing guard or missing file is caught, fail-closed', () => {
  const matrix = buildDenyMatrix(SURFACE);
  matrix.structural.push({ endpoint: 'GET /api/fake', controller: 'GhostController', fileExists: false, guarded: false });
  matrix.rows.push({ endpoint: 'GET /api/fake', denyCase: 'wrong-user', controller: 'GhostController', sourceFile: 'ghost.ts', live: 'pending-hosted' });
  const verdict = assertMatrixComplete(matrix);
  assert.equal(verdict.complete, false);
  assert.ok(verdict.problems.some((p) => p.includes('missing controller source')));
  assert.ok(verdict.problems.some((p) => p.includes('no server-authority guard')));
});
