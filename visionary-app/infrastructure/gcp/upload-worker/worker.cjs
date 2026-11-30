'use strict';
const { workerEnvironment } = require('./environment.cjs');
const { PrismaClient } = require('@prisma/client');
const {
  UploadService,
  PostgresFileStore,
  GcsQuarantineStorage,
  CloudRunUploadInspection,
  ManifestService,
  PostgresManifestStore,
  OriginalStorage,
} = require('./dist/src/file');

async function accessToken() {
  const reply = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(4000),
      redirect: 'error',
      cache: 'no-store',
    },
  );
  if (!reply.ok || reply.headers.get('metadata-flavor') !== 'Google')
    throw Error('Storage identity unavailable.');
  const data = await reply.json();
  if (data.token_type !== 'Bearer' || typeof data.access_token !== 'string' || !data.access_token)
    throw Error('Storage identity unavailable.');
  return data.access_token;
}

async function main() {
  // Only the private dispatcher may execute a job with overrides. It supplies an existing upload, never bytes or a verdict.
  const {
    FILE_UPLOAD_ID: uploadId,
    FILE_OWNER_UID: uid,
    FILE_OBJECT_ID: objectId,
    SCANNER_ORIGIN: origin,
    FILE_QUARANTINE_BUCKET: quarantineBucket,
    FILE_ORIGINALS_BUCKET: originalsBucket,
    DATABASE_URL,
  } = process.env;
  if (
    !/^file_[a-f0-9-]{36}$/.test(uploadId || '') ||
    !uid ||
    uid.length > 128 ||
    !/^[a-zA-Z0-9_:~-][a-zA-Z0-9_.:~-]{0,159}$/.test(objectId || '') ||
    !quarantineBucket ||
    !originalsBucket ||
    quarantineBucket === originalsBucket ||
    !DATABASE_URL
  )
    throw Error('Invalid worker configuration.');
  const settings = workerEnvironment(origin);
  if (Object.entries(settings).some(([key, value]) => process.env[key] !== value))
    throw Error('Invalid worker deployment environment.');
  const db = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  try {
    const inspector = new CloudRunUploadInspection(origin);
    const upload = new UploadService(
      new PostgresFileStore(db),
      new GcsQuarantineStorage(quarantineBucket, accessToken),
      inspector,
    );
    // Readiness may cold-start the service. No learner bytes are sent in this phase.
    await inspector.waitUntilReady();
    const file = await upload.scan(uploadId, uid);
    if (file.state === 'REJECTED') {
      console.log(
        JSON.stringify({ event: 'upload_inspected', state: 'REJECTED', reason: file.rejectionReason }),
      );
      return;
    }
    const originals = new ManifestService(
      new PostgresManifestStore(db),
      upload,
      new OriginalStorage(originalsBucket, accessToken),
    );
    const result = await originals.promote(uid, uploadId, objectId);
    console.log(
      JSON.stringify({
        event: 'upload_inspected',
        state: 'READY',
        revision: result.generation,
        promotionScanner: result.scannerId,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}

main()
  .catch((error) => {
    // Prisma/HTTP diagnostics may contain private identifiers. Keep logs bounded.
    const known = [
      'not_found',
      'not_ready',
      'scope_denied',
      'inspection_unavailable',
      'state_conflict',
      'conflict',
    ];
    console.error(
      JSON.stringify({
        event: 'upload_inspection_failed',
        reason: known.includes(error.code) ? error.code : 'unavailable',
      }),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      const r = await fetch('http://127.0.0.1:9091/quitquitquit', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw Error();
    } catch {
      console.error('Cloud SQL proxy shutdown unavailable.');
      process.exitCode = 1;
    }
  });
