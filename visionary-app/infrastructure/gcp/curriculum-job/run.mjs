import { spawn } from 'node:child_process';

const command = process.argv[2];
if (!['status', 'inspect', 'baseline', 'migrate', 'apply', 'publish'].includes(command)) {
  console.error('Curriculum job requires an explicit status, inspect, baseline, migrate, apply, or publish command.');
  process.exit(2);
}

function run(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'inherit', env: process.env });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Curriculum ${command} failed (${signal ?? code}).`));
    });
  });
}

let succeeded = false;
try {
  if (command === 'status') {
    await run('./node_modules/.bin/prisma', ['migrate', 'status', '--schema', 'prisma/schema.prisma']);
  } else if (command === 'inspect') {
    await run(process.execPath, ['curriculum-inspect.mjs']);
  } else if (command === 'baseline') {
    await run(process.execPath, ['curriculum-baseline.mjs']);
    await run(process.execPath, ['curriculum-inspect.mjs']);
  } else if (command === 'migrate') {
    await run(process.execPath, ['curriculum-migration-ledger.mjs', 'before']);
    await run('./node_modules/.bin/prisma', ['migrate', 'deploy', '--schema', 'prisma/schema.prisma']);
    await run(process.execPath, ['curriculum-migration-ledger.mjs', 'after']);
  } else if (command === 'publish') {
    if (!process.env.CURRICULUM_REVIEWED_BUNDLE_PATH || process.env.CURRICULUM_IMPORT_APPLY !== 'true') {
      throw new Error('Publishing requires an approved curriculum bundle and an explicit apply target.');
    }
    await run(process.execPath, ['dist/prisma/seed.js']);
    await run(process.execPath, ['curriculum-inspect.mjs']);
  } else {
    await run('./node_modules/.bin/prisma', ['migrate', 'deploy', '--schema', 'prisma/schema.prisma']);
    await run(process.execPath, ['dist/prisma/seed.js']);
    await run(process.execPath, ['curriculum-inspect.mjs']);
  }
  succeeded = true;
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Curriculum job failed.');
} finally {
  try {
    const response = await fetch('http://127.0.0.1:9091/quitquitquit', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('SQL proxy shutdown was rejected.');
  } catch {
    console.error('The Cloud SQL proxy did not acknowledge shutdown.');
    succeeded = false;
  }
}

process.exitCode = succeeded ? 0 : 1;
