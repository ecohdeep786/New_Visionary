'use strict';

function workerEnvironment(scannerOrigin) {
  const project = 'visionary-product-dev-174851';
  const region = 'asia-south1';
  const approvedOrigins = [
    'https://visionary-dev-inspection-911732943361.asia-south1.run.app',
    'https://visionary-dev-inspection-x37rmldtdq-el.a.run.app',
  ];
  if (!approvedOrigins.includes(scannerOrigin)) throw Error('Expected the private development inspector.');
  const account = 'visionary-dev-upload-worker@' + project + '.iam';
  const instance = project + ':' + region + ':visionary-staging-sql';
  const db = new URL('postgresql://localhost/visionary_data_staging_app');
  db.username = account;
  db.searchParams.set('host', '/cloudsql/' + instance);
  db.searchParams.set('schema', 'product');
  return {
    DATABASE_URL: db.toString(),
    SCANNER_ORIGIN: scannerOrigin,
    FILE_QUARANTINE_BUCKET: project + '-file-quarantine',
    FILE_ORIGINALS_BUCKET: project + '-file-originals',
  };
}

module.exports = { workerEnvironment };
