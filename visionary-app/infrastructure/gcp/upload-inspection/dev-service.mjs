/** Private development service. Its identity requires no project or data roles. */
export function developmentInspector(image) {
  const project = 'visionary-product-dev-174851';
  const prefix = 'asia-south1-docker.pkg.dev/' + project + '/visionary-staging/upload-inspection@sha256:';
  if (!image.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(image.slice(prefix.length)))
    throw Error('A pinned inspector image is required.');
  const container = {
    image,
    resources: { limits: { cpu: '2', memory: '4Gi' } },
    ports: [{ containerPort: 8080 }],
    startupProbe: { httpGet: { path: '/ready' }, periodSeconds: 10, timeoutSeconds: 2, failureThreshold: 24 },
    livenessProbe: { httpGet: { path: '/ready' }, periodSeconds: 60, timeoutSeconds: 3, failureThreshold: 3 },
  };
  return {
    apiVersion: 'serving.knative.dev/v1',
    kind: 'Service',
    metadata: { name: 'visionary-dev-inspection', annotations: { 'run.googleapis.com/ingress': 'internal' } },
    spec: {
      template: {
        metadata: {
          annotations: {
            'autoscaling.knative.dev/minScale': '0',
            'autoscaling.knative.dev/maxScale': '1',
            'run.googleapis.com/execution-environment': 'gen2',
            'run.googleapis.com/startup-cpu-boost': 'true',
          },
        },
        spec: {
          serviceAccountName: 'visionary-dev-inspector@' + project + '.iam.gserviceaccount.com',
          containerConcurrency: 1,
          timeoutSeconds: 45,
          containers: [container],
        },
      },
    },
  };
}
