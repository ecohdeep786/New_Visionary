import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { startCurriculumRealm } from './curriculum-realm.mjs';

/* Durable local integration preview for manual review in a browser: the
 * qa:curriculum realm (real production build, registered backend module,
 * isolated Firebase emulators, disposable PostgreSQL schema with the reviewed
 * bundles) kept alive instead of torn down. Sign-in identities are synthetic
 * and exist only while this process runs; nothing here is cloud acceptance. */
const root = fileURLToPath(new URL('../../', import.meta.url));
const base = process.env.CURRICULUM_PREVIEW_URL || 'http://localhost:4210';
process.env.DATA_TEST_DATABASE_URL ||= 'postgresql://postgres:visionlocal@127.0.0.1:5433/visionary_data_test_kan42?schema=public';
const workDir = path.join(root, 'frontend', 'artifacts', 'curriculum-preview');
await mkdir(workDir, { recursive: true });
// Local emulator identity only; generated per run and never written to disk.
const password = `Preview#${randomBytes(9).toString('base64url')}`;
const accounts = [
  { email: 'try.cbse@example.test', name: 'Try CBSE Learner' },
  { email: 'try.cisce@example.test', name: 'Try CISCE Learner' },
  { email: 'try.fresh@example.test', name: 'Try New Learner' },
];
let realm;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await realm?.close(); process.exit(0); });

realm = await startCurriculumRealm({ root, workDir, config: { base }, databaseUrl: process.env.DATA_TEST_DATABASE_URL,
  note: (name, detail) => console.log(`READY ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`) });
for (const account of accounts) await realm.admin.createUser({ email: account.email, password, emailVerified: true, displayName: account.name });
console.log(`Preview: ${base}`);
console.log(`Schema: ${realm.f.schema} (disposable; removed when this process stops)`);
console.log(`Sign in (local emulator only) — password: ${password}`);
for (const account of accounts) console.log(`  ${account.email}`);
