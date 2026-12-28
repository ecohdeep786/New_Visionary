import {test} from 'node:test';
import assert from 'node:assert/strict';
import {developmentInspectionSchedule} from '../upload-worker/dev-schedule.mjs';
import settings from '../upload-worker/environment.cjs';
import {developmentJob} from '../upload-worker/dev-job.mjs';
import {developmentInspector} from '../upload-inspection/dev-service.mjs';

test('only the private isolated service receives verified bytes', () => {
  const base='asia-south1-docker.pkg.dev/visionary-product-dev-174851/visionary-staging/';
  const digest='@sha256:'+ 'a'.repeat(64);
  const host='https://visionary-dev-inspection-911732943361.asia-south1.run.app';
  const spec=developmentJob(base+'upload-worker'+digest,host).spec.template;
  assert.equal(spec.metadata.annotations['run.googleapis.com/vpc-access-egress'], 'all-traffic');
  assert.ok(spec.spec.template.spec.containers[1].args.includes('--auto-iam-authn'));
  assert.throws(()=>developmentJob(base+'upload-worker'+digest,'https://visionary-dev-inspection-other-project.run.app'));
  assert.throws(()=>developmentJob(base+'upload-worker:latest',host));
  assert.equal(settings.workerEnvironment(host).SCANNER_ORIGIN, host);
  assert.throws(() => settings.workerEnvironment('https://unapproved-service.run.app'));
  assert.ok(spec.spec.template.spec.timeoutSeconds > 270);
  const scanner=developmentInspector(base+'upload-inspection'+digest);
  assert.equal(scanner.metadata.annotations['run.googleapis.com/ingress'],'internal');
  assert.notEqual(scanner.spec.template.spec.serviceAccountName,spec.spec.template.spec.serviceAccountName);
});

test('recovery invokes the isolated worker with a dedicated identity and no file or job overrides', () => {
  const {httpTarget, name, schedule, retryConfig} = developmentInspectionSchedule();
  assert.equal(httpTarget.uri, 'https://run.googleapis.com/v2/projects/visionary-product-dev-174851/locations/asia-south1/jobs/visionary-dev-upload-worker:run');
  assert.equal(httpTarget.httpMethod, 'POST');
  assert.deepEqual(JSON.parse(Buffer.from(httpTarget.body, 'base64')), {});
  assert.equal(httpTarget.oauthToken.serviceAccountEmail,'visionary-dev-upload-trigger@visionary-product-dev-174851.iam.gserviceaccount.com');
  assert.match(name, /jobs\/visionary-dev-upload-recovery$/);
  assert.equal(schedule, '*/5 * * * *');
  assert.equal(retryConfig.retryCount, 0);
});
