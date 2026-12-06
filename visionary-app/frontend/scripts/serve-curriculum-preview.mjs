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
const apiPort = Number(process.env.CURRICULUM_API_PORT || 3010);
const config = {
  base,
  apiPort,
  authHost: process.env.CURRICULUM_AUTH_HOST || '127.0.0.1:59142',
  firestoreHost: process.env.CURRICULUM_FIRESTORE_HOST || '127.0.0.1:58142',
  hubPort: Number(process.env.CURRICULUM_HUB_PORT || 44142),
  projectId: process.env.CURRICULUM_PROJECT_ID || 'demo-visionary-kan42',
};
process.env.DATA_TEST_DATABASE_URL ||= 'postgresql://postgres:visionlocal@127.0.0.1:5433/visionary_data_test_kan42?schema=public';
const workDir = process.env.CURRICULUM_PREVIEW_WORK_DIR || path.join(root, 'frontend', 'artifacts', 'curriculum-preview');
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

realm = await startCurriculumRealm({ root, workDir, config, databaseUrl: process.env.DATA_TEST_DATABASE_URL,
  note: (name, detail) => console.log(`READY ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`) });
for (const account of accounts) await realm.admin.createUser({ email: account.email, password, emailVerified: true, displayName: account.name });
console.log(`Preview: ${base}`);
console.log(`Schema: ${realm.f.schema} (disposable; removed when this process stops)`);
console.log(`Sign in (local emulator only) — password: ${password}`);
for (const account of accounts) console.log(`  ${account.email}`);
