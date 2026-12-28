import { fileURLToPath } from 'node:url';
import { runMigrationCommand } from './dist/src/data/migration-command.js';

// The Cloud Run job finishes when both containers exit. Keep the proxy alive
// until the migration runner has checked the ledger and closed its SQL pools.
try {
  const command = process.argv[2];
  if (process.env.DATA_DATABASE_MODE !== 'staging' || process.env.DATA_GCP_PROJECT !== 'visionary-product-dev-174851' ||
      !['plan', 'apply', 'verify'].includes(command)) throw Error();
  const receipt = await runMigrationCommand(command, process.env, fileURLToPath(new URL('.', import.meta.url)));
  console.log(JSON.stringify(receipt));
} catch {
  console.error('Private workspace migration failed. Check the target, roles and migration ledger.');
  process.exitCode = 1;
} finally {
  try {
    const response = await fetch('http://127.0.0.1:9091/quitquitquit', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Error();
  } catch {
    console.error('The Cloud SQL proxy did not acknowledge shutdown.');
    process.exitCode = 1;
  }
}
