import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requireBackend, initializeLocalFiles, connectLocalFiles } from '../../scripts/local-files.database.mjs';

const { PrismaClient } = requireBackend('@prisma/client');

export async function localFileFixture() {
  const adminUrl = new URL(process.env.DATA_TEST_DATABASE_URL);
  assert.ok(['postgresql:', 'postgres:'].includes(adminUrl.protocol) && adminUrl.hostname === '127.0.0.1'
    && adminUrl.pathname === '/visionary_data_test_kan42' && adminUrl.port && !adminUrl.search && !adminUrl.hash,
  'Use the loopback disposable test cluster.');
  const database = 'visionary_data_test_file_local_' + randomBytes(4).toString('hex');
  const url = new URL(adminUrl);
  url.pathname = '/' + database;
  const storageRoot = await mkdtemp(join(await realpath(tmpdir()), 'qa-visionary-local-files-'));
  const admin = new PrismaClient({ datasources: { db: { url: String(adminUrl) } } });
  const temporary = new PrismaClient({ datasources: { db: { url: String(url) } } });
  let created = false;
  async function close() {
    try {
      if (created && /^visionary_data_test_file_local_[a-f0-9]{8}$/.test(database)) {
        const schemas = await temporary.$queryRaw`SELECT nspname FROM pg_namespace WHERE left(nspname, 8) = 'filedev_'`;
        await temporary.$disconnect();
        await admin.$executeRawUnsafe(`DROP DATABASE "${database}"`);
        for (const { nspname } of schemas) {
          assert.match(nspname, /^filedev_[a-f0-9]{32}$/);
          for (const suffix of ['_runtime', '_migration']) {
            await admin.$executeRawUnsafe(`DROP ROLE "${nspname}${suffix}"`);
          }
        }
      }
    } finally {
      await Promise.all([temporary.$disconnect(), admin.$disconnect()]);
      await rm(storageRoot, { recursive: true, force: true });
    }
  }
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
    created = true;
    const setup = { databaseUrl: String(url), storageRoot };
    const runtime = await initializeLocalFiles(setup);
    const config = { ...runtime, storageRoot };
    const verified = await connectLocalFiles(config);
    await verified.client.$disconnect();
    return { setup, config, close };
  } catch (error) {
    await close();
    throw error;
  }
}
