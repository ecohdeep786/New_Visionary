/** Recovery for a missed wake or interrupted worker in the isolated development project. */
export function developmentInspectionSchedule() {
  const project = 'visionary-product-dev-174851';
  const location = 'projects/' + project + '/locations/asia-south1';
  return {
    name: location + '/jobs/visionary-dev-upload-recovery',
    schedule: '*/5 * * * *',
    timeZone: 'Etc/UTC',
    attemptDeadline: '30s',
    retryConfig: { retryCount: 0 },
    httpTarget: {
      uri: 'https://run.googleapis.com/v2/' + location + '/jobs/visionary-dev-upload-worker:run',
      httpMethod: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: Buffer.from('{}').toString('base64'),
      oauthToken: {
        serviceAccountEmail: 'visionary-dev-upload-trigger@' + project + '.iam.gserviceaccount.com',
        scope: 'https://www.googleapis.com/auth/cloud-platform',
      },
    },
  };
}
