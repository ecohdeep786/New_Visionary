import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { productionRuntimeSettings } from '../../../backend/upstream/backend/src/platform/production-runtime.ts';
import { webRealmDigest } from '../web-realm.mjs';

const dev = 'visionary-product-dev-174851';
const prod = 'visionary-research';
const config = JSON.parse(readFileSync(new URL('../firebase-web-config.json', import.meta.url), 'utf8'));
const prodWeb = Object.fromEntries(Object.entries(config).map(([name, value]) => ['VITE_FIREBASE_' + name, value]));
const prodDigest = webRealmDigest(prodWeb);
const devDigest = '8b6ae842e1ff8b1b2e17cd7e16cc088ca73581e13ba8e2652874c87e825bcd17';
const settings = (id, changes = {}) => {
  const staging = id === dev;
  const values = {
    NODE_ENV: 'production', PORT: '8080', AUTH_RATE_LIMIT_KEY: 'x'.repeat(32),
    FIREBASE_PROJECT_KIND: staging ? 'staging' : 'production', FIREBASE_PROJECT_ID: id,
    FIREBASE_AUTH_DOMAIN: id + '.firebaseapp.com', FIRESTORE_DATABASE_ID: 'default',
    AUTH_PUBLIC_ORIGIN: staging ? 'https://visionary-staging-911732943361.asia-south1.run.app' : 'https://visionary.org.in',
    AUTH_TRUST_PROXY_HOPS: staging ? '1' : '2', ...changes,
  };
  return { get: key => values[key] };
};

test('hosted images admit their own project and keep the existing production configuration valid', () => {
  assert.equal(productionRuntimeSettings(settings(dev), devDigest).port, 8080);
  assert.equal(productionRuntimeSettings(settings(prod), prodDigest).port, 8080);
  assert.equal(productionRuntimeSettings(settings(prod)).port, 8080);
});

test('staging requires its compiled web realm and never accepts production bindings', () => {
  assert.throws(() => productionRuntimeSettings(settings(dev)));
  assert.throws(() => productionRuntimeSettings(settings(dev), prodDigest));
  assert.throws(() => productionRuntimeSettings(settings(prod), devDigest));
  for (const change of [
    { FIREBASE_PROJECT_ID: prod }, { FIREBASE_PROJECT_KIND: 'production' },
    { FIREBASE_AUTH_DOMAIN: prod + '.firebaseapp.com' }, { AUTH_PUBLIC_ORIGIN: 'https://visionary.org.in' },
    { AUTH_TRUST_PROXY_HOPS: '2' }, { GOOGLE_APPLICATION_CREDENTIALS: '/tmp/key.json' },
    { FIRESTORE_EMULATOR_HOST: 'localhost:8080' }, { DATA_OVERVIEW_TEST_ENABLED: 'true' },
  ]) assert.throws(() => productionRuntimeSettings(settings(dev, change), devDigest));
});

test('the browser staging service has its own exact HTTPS origin and staging account realm', () => {
  const browser = {
    K_SERVICE: 'visionary-staging-browser',
    AUTH_PUBLIC_ORIGIN: 'https://visionary-staging-browser-911732943361.asia-south1.run.app',
  };
  assert.equal(productionRuntimeSettings(settings(dev, browser), devDigest).port, 8080);
  assert.throws(() => productionRuntimeSettings(settings(dev, browser), prodDigest));
  assert.throws(() => productionRuntimeSettings(settings(prod, { K_SERVICE: browser.K_SERVICE }), prodDigest));
  assert.throws(() => productionRuntimeSettings(settings(dev, { K_SERVICE: browser.K_SERVICE }), devDigest));
  assert.throws(() => productionRuntimeSettings(settings(dev, { ...browser, K_SERVICE: 'visionary-staging' }), devDigest));
  assert.throws(() => productionRuntimeSettings(settings(dev, { ...browser, AUTH_PUBLIC_ORIGIN: 'http://127.0.0.1:38148' }), devDigest));
});

test('incomplete or mixed browser settings cannot produce an admitted staging image', () => {
  const mixed = { ...prodWeb, VITE_FIREBASE_PROJECT_ID: dev, VITE_FIREBASE_AUTH_DOMAIN: dev + '.firebaseapp.com' };
  assert.throws(() => productionRuntimeSettings(settings(dev), webRealmDigest(mixed)));
  for (const field of Object.keys(prodWeb)) {
    assert.throws(() => webRealmDigest({ ...mixed, [field]: '' }));
    assert.notEqual(webRealmDigest({ ...prodWeb, [field]: 'other' }), prodDigest);
  }
});
