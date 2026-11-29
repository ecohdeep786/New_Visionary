import assert from 'node:assert/strict';
import test from 'node:test';
import { productionRuntimeSettings } from '../../../backend/upstream/backend/src/platform/production-runtime.ts';

const dev = 'visionary-product-dev-174851';
const prod = 'visionary-research';
const web = id => ({ projectId: id, authDomain: id + '.firebaseapp.com' });
const settings = (id, changes = {}) => {
  const staging = id === dev;
  const values = {
    NODE_ENV: 'production', PORT: '8080', AUTH_RATE_LIMIT_KEY: 'x'.repeat(32),
    FIREBASE_PROJECT_KIND: staging ? 'staging' : 'production', FIREBASE_PROJECT_ID: id,
    FIREBASE_AUTH_DOMAIN: web(id).authDomain, FIRESTORE_DATABASE_ID: 'default',
    AUTH_PUBLIC_ORIGIN: staging ? 'https://visionary-staging-911732943361.asia-south1.run.app' : 'https://visionary.org.in',
    AUTH_TRUST_PROXY_HOPS: staging ? '1' : '2', ...changes,
  };
  return { get: key => values[key] };
};

test('hosted images admit their own project and keep the existing production configuration valid', () => {
  assert.equal(productionRuntimeSettings(settings(dev), web(dev)).port, 8080);
  assert.equal(productionRuntimeSettings(settings(prod), web(prod)).port, 8080);
  assert.equal(productionRuntimeSettings(settings(prod)).port, 8080);
});

test('staging requires its compiled web realm and never accepts production bindings', () => {
  assert.throws(() => productionRuntimeSettings(settings(dev)));
  assert.throws(() => productionRuntimeSettings(settings(dev), web(prod)));
  assert.throws(() => productionRuntimeSettings(settings(prod), web(dev)));
  for (const change of [
    { FIREBASE_PROJECT_ID: prod }, { FIREBASE_PROJECT_KIND: 'production' },
    { FIREBASE_AUTH_DOMAIN: web(prod).authDomain }, { AUTH_PUBLIC_ORIGIN: 'https://visionary.org.in' },
    { AUTH_TRUST_PROXY_HOPS: '2' }, { GOOGLE_APPLICATION_CREDENTIALS: '/tmp/key.json' },
    { FIRESTORE_EMULATOR_HOST: 'localhost:8080' }, { DATA_OVERVIEW_TEST_ENABLED: 'true' },
  ]) assert.throws(() => productionRuntimeSettings(settings(dev, change), web(dev)));
});
