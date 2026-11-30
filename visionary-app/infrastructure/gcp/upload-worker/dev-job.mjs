/** Render the secretless Cloud Run Job for the isolated development project. */
export function developmentJob(image, scannerOrigin) {
  const project = 'visionary-product-dev-174851',
    region = 'asia-south1';
  const prefix = region + '-docker.pkg.dev/' + project + '/visionary-staging/upload-worker@sha256:';
  if (!image.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(image.slice(prefix.length)))
    throw Error('A pinned worker image is required.');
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
  const env = {
    DATABASE_URL: db.toString(),
    SCANNER_ORIGIN: scannerOrigin,
    FILE_QUARANTINE_BUCKET: project + '-file-quarantine',
    FILE_ORIGINALS_BUCKET: project + '-file-originals',
  };
  const volumeMounts = [{ name: 'sql-socket', mountPath: '/cloudsql' }];
  const worker = {
    name: 'worker',
    image,
    env: Object.entries(env).map(([name, value]) => ({ name, value })),
    volumeMounts,
    resources: { limits: { cpu: '1', memory: '1Gi' } },
  };
  const proxy = {
    name: 'sql-proxy',
    image:
      'gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:e0cbea7b63455c1635d354ef456696d019dd02a5db47bf1994e849823e71ae89',
    args: [
      '--private-ip',
      '--auto-iam-authn',
      '--unix-socket=/cloudsql',
      '--health-check',
      '--http-address=0.0.0.0',
      '--quitquitquit',
      instance,
    ],
    startupProbe: {
      httpGet: { path: '/readiness', port: 9090 },
      timeoutSeconds: 1,
      periodSeconds: 2,
      failureThreshold: 30,
    },
    resources: { limits: { cpu: '1', memory: '512Mi' } },
    volumeMounts,
  };
  const annotations = {
    'run.googleapis.com/execution-environment': 'gen2',
    'run.googleapis.com/container-dependencies': JSON.stringify({ worker: ['sql-proxy'] }),
    'run.googleapis.com/network-interfaces': JSON.stringify([
      { network: 'visionary-staging', subnetwork: 'visionary-staging-run' },
    ]),
    'run.googleapis.com/vpc-access-egress': 'all-traffic',
  };
  return {
    apiVersion: 'run.googleapis.com/v1',
    kind: 'Job',
    metadata: { name: 'visionary-dev-upload-worker' },
    spec: {
      template: {
        metadata: { annotations },
        spec: {
          taskCount: 1,
          parallelism: 1,
          template: {
            spec: {
              serviceAccountName: account + '.gserviceaccount.com',
              maxRetries: 1,
              timeoutSeconds: 180,
              volumes: [{ name: 'sql-socket', emptyDir: { medium: 'Memory', sizeLimit: '16Mi' } }],
              containers: [worker, proxy],
            },
          },
        },
      },
    },
  };
}
