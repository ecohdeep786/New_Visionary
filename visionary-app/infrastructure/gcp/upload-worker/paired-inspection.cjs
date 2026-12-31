'use strict';
// Static entrypoint for the pinned development worker image. The only execution
// parameters are a random upload reference, pinned generation and MIME type.
// File contents, database credentials and student identifiers never enter job configuration.
const { CloudRunUploadInspection, DEFAULT_FILE_POLICY, sha256Hex } = require('./dist/src/file');
const project = 'visionary-product-dev-174851';
const origin = 'https://visionary-dev-inspection-911732943361.asia-south1.run.app';

async function run() {
  const { INPUT_ID: id, INPUT_GENERATION: generation, INPUT_TYPE: type } = process.env;
  if (!/^[a-f0-9]{48}$/.test(id) || !/^[1-9][0-9]{0,19}$/.test(generation) ||
      !DEFAULT_FILE_POLICY.allowedTypes.includes(type) || process.env.DATABASE_URL) throw Error();
  const key = encodeURIComponent('paired-scan-v1/' + id);
  const identity = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: { 'Metadata-Flavor':'Google' }, signal:AbortSignal.timeout(4000), redirect:'error'
  });
  if (!identity.ok || identity.headers.get('metadata-flavor') !== 'Google') throw Error();
  const credentials = await identity.json();
  if (credentials.token_type !== 'Bearer' || !credentials.access_token) throw Error();
  const storage = (path, method, body) => fetch('https://storage.googleapis.com' + path, {
    method, body, redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer ' + credentials.access_token, ...(body && {'content-type':'application/json'})}
  });
  const path = '/storage/v1/b/' + project + '-file-quarantine/o/' + key;
  const result = await storage(path + '?generation=' + generation + '&ifGenerationMatch=' + generation + '&alt=media','GET');
  const size = Number(result.headers.get('content-length'));
  if (!result.ok || !Number.isSafeInteger(size) || size < 1 || size > DEFAULT_FILE_POLICY.maxFileBytes) throw Error();
  const file = Buffer.from(await result.arrayBuffer());
  if (file.length !== size) throw Error();
  const scanner = new CloudRunUploadInspection(origin);
  await scanner.waitUntilReady(AbortSignal.timeout(116000));
  const receipt = await scanner.inspect(file, type, AbortSignal.timeout(30000));
  const saved = await storage('/upload/storage/v1/b/' + project +
    '-file-originals/o?uploadType=media&ifGenerationMatch=0&name=' + key,'POST',
    JSON.stringify({id,generation,type,size,digest:sha256Hex(file),receipt}));
  if (!saved.ok) throw Error();
  await saved.body?.cancel();
}

run().catch(()=>{ console.error('Cloud inspection did not complete.'); process.exitCode=1; });
