import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openTutor } from './tutor.mjs';
import { audience, runOnce, validReply } from './dialogue.mjs';

const root = process.argv[2] || '/srv';
const tutor = await openTutor(root);
const run = runOnce(tutor.run);
try {
  for (const role of ['student', 'teacher']) {
    const sources = JSON.parse(await readFile(join(root, role + '.json'), 'utf8'));
    for (const model of ['current', 'plates']) {
      const input = { version: 1, model, role, runId: randomUUID(), issuedAt: Date.now(), audience };
      const output = await run(input);
      assert.ok(validReply(output, input));
      const source = sources[model];
      assert.equal(output.digest, source.digest);
      const kinds = output.order.map(i => source.rows[i].kind);
      assert.ok(kinds.every(k => ['explain','idea','hint'].includes(k)));
      if (role === 'teacher') assert.equal(kinds[1], 'explain');
      else assert.equal(kinds[0], 'explain');
      await assert.rejects(run(input), { code: 'duplicate' });
      console.log(role, model, output.order, Date.now() - input.issuedAt, 'ms');
    }
  }
} finally { await tutor.close(); }
