import { pathToFileURL } from 'node:url';
import { relatedMove } from '../../frontend/src/lib/lessonIntelligence.js';
import { adapterVersion } from './contract.mjs';
import { identity, devClient } from './benchmark.mjs';
import { dialogueBenchmark } from './dialogue-benchmark.mjs';
import { catalog } from './stage.mjs';

// KAN-83. Expectations selected from the authored catalog before scoring.
// They never enter the prompt. This is a development set, not a release rubric.
// Each row gives the prior explanation and acceptable alternatives by role.
const cases = [
  ['frog', 1, [3, 4], [4, 3]], // breathing through moist skin
  ['frog', 2, [0], [0]], // folded leg powering a leap
  ['current', 2, [0, 1, 3], [4, 1, 0]], // doubled voltage
  ['plates', 2, [0, 1, 3], [4, 1, 0]], // doubled plate spacing
];

export async function continuity(plans, prepare) {
  const results = [];
  for (const role of ['student', 'teacher']) {
    const sources = catalog(role);
    for (const model of new Set(cases.map(row => row[0]))) {
      const plan = plans.find(p => p.role === role && p.model === model);
      const input = { version: 1, model, role };
      const reply = await prepare(input);
      const source = sources[model];
      if (!plan || plan.digest !== source.digest || reply.digest !== source.digest ||
          reply.role !== role || reply.model !== model || reply.version !== 1 || reply.adapterVersion !== adapterVersion ||
          !Array.isArray(reply.vectors) || reply.vectors.length !== source.rows.length ||
          !reply.vectors.every(v => Array.isArray(v) && v.length === 384 && v.every(Number.isFinite) &&
            Math.abs(Math.hypot(...v) - 1) < .001)) throw Error('Preparation mismatch');
      const order = plan.moves.map(move => move.index);
      for (const [key, previous, student, teacher] of cases) {
        if (key !== model) continue;
        const expected = role === 'teacher' ? teacher : student;
        const next = relatedMove(previous, order, reply.vectors, undefined, role === 'teacher' ? source.rows : undefined);
        if (next !== null && (next === previous || !['idea', 'explain', 'hint'].includes(source.rows[next]?.kind))) {
          throw Error('Invalid continuation');
        }
        results.push({ model, role, previous, expected, next, hit: expected.includes(next), digest: source.digest });
      }
    }
  }
  return { version: 1, adapterVersion, matched: results.filter(r => r.hit).length, total: results.length, results };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--dev') throw Error();
    const token = await identity();
    const plans = await dialogueBenchmark(token, fetch);
    const report = await continuity(plans.cases, devClient(token, fetch));
    console.log(JSON.stringify({ dialogue: plans.adapterVersion, ...report }));
    if (report.matched !== report.total) process.exitCode = 1;
  } catch {
    console.error('Unable to verify development lesson continuity.');
    process.exitCode = 1;
  }
}
