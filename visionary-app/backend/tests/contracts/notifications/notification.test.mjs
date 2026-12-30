/**
 * PRIV-04 (KAN-113) — durable in-app notification/read/preference state and
 * approved email delivery, with idempotency, quiet/retry handling and no
 * private data in public links/logs.
 *
 * Proven here:
 *   1. durable in-app state: notifications are server-owned per owner; read
 *      transitions persist (idempotent markRead),
 *   2. idempotency: a retried delivery (same notificationId) converges to ONE
 *      notification — no duplicates,
 *   3. preferences: an opted-out channel suppresses honestly (recorded, never
 *      delivered, never silently dropped),
 *   4. quiet hours: in-window deliveries DEFER (not dropped); post-window
 *      retry delivers,
 *   5. retry handling: bounded attempts; beyond the bound refuses honestly,
 *   6. no private data in public links: the link carries the opaque token only,
 *   7. the email recipient is the SERVER-DERIVED verified address; owner-only
 *      access throughout.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../upstream/backend');
const req = createRequire(resolve(backendRoot, 'package.json'));

const { NotificationService } = req('./dist/contracts/notifications/notification-service.js');
const { InMemoryNotificationStore } = req('./dist/contracts/notifications/notification-lookups.js');

const OWNER = { uid: 'uid_learner_1', workspaceId: 'ws_personal' };
const STRANGER = { uid: 'uid_stranger', workspaceId: 'ws_personal' };
const NO_QUIET = { quietHoursStart: 0, quietHoursEnd: 0 };

async function makeService(prefs = {}) {
  const store = new InMemoryNotificationStore();
  const svc = new NotificationService(store);
  store.seedPreference(OWNER, { channel: 'in_app', enabled: true, ...NO_QUIET, ...(prefs.in_app ?? {}) });
  store.seedPreference(OWNER, { channel: 'email', enabled: true, ...NO_QUIET, ...(prefs.email ?? {}) });
  store.seedVerifiedEmail(OWNER.uid, 'learner@verified.example');
  return { store, svc };
}

function deliver(svc, overrides = {}) {
  return svc.deliver({
    notificationId: 'n1',
    owner: OWNER,
    channel: 'in_app',
    subject: 'Weekly progress ready',
    currentHour: 12,
    ...overrides,
  });
}

// ---------------------------------------------------------------------------

test('durable in-app state: notifications are server-owned per owner; read transitions persist (idempotent markRead)', async () => {
  const { store, svc } = await makeService();
  await deliver(svc);
  const marked = await svc.markRead('n1', OWNER);
  assert.equal(marked.read, true);
  const again = await svc.markRead('n1', OWNER);
  assert.equal(again.read, true, 'markRead idempotent');
  const list = await store.notificationsFor(OWNER);
  assert.equal(list.length, 1);
  assert.equal(list[0].read, true, 'read state durable');
});

test('idempotency: a retried delivery (same notificationId) converges to ONE notification', async () => {
  const { store, svc } = await makeService();
  const first = await deliver(svc);
  const replay = await deliver(svc);
  assert.deepEqual(replay, first, 'replay returns the same notification');
  assert.equal((await store.notificationsFor(OWNER)).length, 1, 'no duplicate notification');
});

test('preferences: an opted-out channel suppresses honestly (recorded, never delivered)', async () => {
  const { svc } = await makeService({ email: { enabled: false } });
  const suppressed = await deliver(svc, { channel: 'email', notificationId: 'n2' });
  assert.equal(suppressed.state, 'suppressed', 'opt-out recorded honestly');
  assert.equal(suppressed.read, false);
});

test('quiet hours: in-window deliveries DEFER (not dropped); post-window retry delivers', async () => {
  const { svc } = await makeService({ in_app: { quietHoursStart: 22, quietHoursEnd: 7 } });
  // 23:00 is inside the quiet window (wraps midnight).
  const deferred = await deliver(svc, { currentHour: 23 });
  assert.equal(deferred.state, 'deferred', 'deferred, not dropped, not sent');

  // Retry after the window (10:00): delivers.
  const delivered = await svc.retry('n1', OWNER, { currentHour: 10, maxAttempts: 3 });
  assert.equal(delivered.state, 'delivered');
  assert.equal(delivered.attempts, 2, 'attempt counted');
});

test('retry handling: bounded attempts; beyond the bound refuses honestly', async () => {
  const { svc } = await makeService();
  await deliver(svc, { providerFails: true }); // attempt 1 failed
  await svc.retry('n1', OWNER, { currentHour: 12, maxAttempts: 3, providerFails: true }); // attempt 2
  const third = await svc.retry('n1', OWNER, { currentHour: 12, maxAttempts: 3, providerFails: true }); // attempt 3
  assert.equal(third.state, 'failed', 'honest failed state, never silently lost');
  await assert.rejects(
    () => svc.retry('n1', OWNER, { currentHour: 12, maxAttempts: 3 }),
    (e) => e.code === 'retry_bound_exceeded',
    'beyond the bound refuses',
  );
});

test('no private data in public links: the link carries the opaque token only', async () => {
  const { svc } = await makeService();
  const notification = await deliver(svc, { subject: 'Progress report for Ananya — internal detail' });
  const link = svc.publicLink(notification, 'https://visionary.example');
  assert.equal(link, 'https://visionary.example/n/' + notification.publicToken, 'opaque token only');
  assert.equal(link.includes('Ananya'), false, 'no subject text');
  assert.equal(link.includes(OWNER.uid), false, 'no uid');
});

test('the email recipient is the SERVER-DERIVED verified address; owner-only access', async () => {
  const { svc } = await makeService();
  assert.equal(await svc.emailRecipient(OWNER.uid), 'learner@verified.example', 'server-derived address');

  await deliver(svc);
  await assert.rejects(() => svc.markRead('n1', STRANGER), (e) => e.code === 'not_owner');
  await assert.rejects(() => svc.retry('n1', STRANGER, { currentHour: 12, maxAttempts: 3 }), (e) => e.code === 'not_owner');
  await assert.rejects(() => svc.markRead('n_ghost', OWNER), (e) => e.code === 'unknown_notification');
});

const RETRY = { currentHour: 12, maxAttempts: 3 };
const OTHER_WORKSPACE = { ...OWNER, workspaceId: 'ws_other' };

test('concurrent delivery claims one owner, workspace and payload per ID', async () => {
  const { store, svc } = await makeService();
  const second = new NotificationService(store);
  const results = await Promise.allSettled([deliver(svc), deliver(second, { owner: STRANGER })]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].reason?.code, 'not_owner');
  for (const owner of [STRANGER, OTHER_WORKSPACE]) {
    await assert.rejects(deliver(second, { owner }), { code: 'not_owner' });
    assert.deepEqual(await store.notificationsFor(owner), []);
  }
  for (const changes of [{ subject: 'different' }, { channel: 'email' }]) {
    await assert.rejects(deliver(svc, changes), { code: 'notification_conflict' });
  }
  assert.deepEqual(await store.notificationsFor(OWNER), [results[0].value]);
});

test('concurrent reads, retries and duplicate deliveries retain read state and a single successful retry', async () => {
  const { store, svc } = await makeService();
  const second = new NotificationService(store);
  const first = await deliver(svc, { providerFails: true });
  await Promise.all([svc.markRead('n1', OWNER), second.retry('n1', OWNER, RETRY),
    deliver(second), svc.retry('n1', OWNER, RETRY)]);
  const expected = { ...first, read: true, state: 'delivered', attempts: 2 };
  assert.deepEqual(await second.retry('n1', OWNER, { ...RETRY, providerFails: true }), expected);
  assert.deepEqual(await store.notificationsFor(OWNER), [expected]);
});

test('preference scope includes the workspace and suppression is terminal', async () => {
  const { store, svc } = await makeService({ email: { enabled: false } });
  store.seedPreference(OTHER_WORKSPACE, { channel: 'email', enabled: true, ...NO_QUIET });
  const denied = await deliver(svc, { channel: 'email' });
  assert.equal(denied.state, 'suppressed');
  store.seedPreference(OWNER, { channel: 'email', enabled: true, ...NO_QUIET });
  assert.deepEqual(await svc.retry('n1', OWNER, RETRY), denied);
  assert.equal((await deliver(svc, { owner: OTHER_WORKSPACE, notificationId: 'n2', channel: 'email' })).state, 'delivered');
});

for (const change of ['revoked', 'replaced', 'reverified', 'opted out']) {
  test('deferred email remains private after the verified address or preference changes (' + change + ')', async () => {
    const { store, svc } = await makeService({ email: { quietHoursStart: 22, quietHoursEnd: 7 } });
    const first = await deliver(svc, { channel: 'email', currentHour: 23 });
    assert.equal(first.state, 'deferred');
    if (change === 'opted out') store.seedPreference(OWNER, { channel: 'email', enabled: false, ...NO_QUIET });
    else {
      store.seedVerifiedEmail(OWNER.uid, change === 'replaced' ? 'new@verified.example' : undefined);
      if (change === 'reverified') store.seedVerifiedEmail(OWNER.uid, 'learner@verified.example');
    }
    const retried = await svc.retry('n1', OWNER, RETRY);
    assert.equal(retried.state, 'suppressed');
    assert.doesNotMatch(JSON.stringify(retried), /@/);
  });
}

test('no email delivery without both an enabled preference and a verified address', async () => {
  const { store, svc } = await makeService();
  const noPreference = await deliver(svc, { channel: 'email', owner: OTHER_WORKSPACE });
  assert.equal(noPreference.state, 'suppressed');
  store.seedVerifiedEmail(OWNER.uid, undefined);
  const noAddress = await deliver(svc, { notificationId: 'n2', channel: 'email', email: 'payload@example.test' });
  assert.equal(noAddress.state, 'suppressed');
});

test('verified email retry checks its bound and preserves the address and delivery state privately', async () => {
  const { svc, store } = await makeService();
  const failed = await deliver(svc, { channel: 'email', providerFails: true });
  assert.equal(failed.state, 'failed');
  for (const maxAttempts of [NaN, Infinity, 1.5]) {
    await assert.rejects(svc.retry('n1', OWNER, { ...RETRY, maxAttempts }), { code: 'retry_bound_exceeded' });
  }
  await assert.rejects(svc.retry('n1', OTHER_WORKSPACE, RETRY), { code: 'not_owner' });
  const verified = await svc.retry('n1', OWNER, RETRY);
  assert.deepEqual(verified, { ...failed, attempts: 2, state: 'delivered' });
  verified.owner.uid = STRANGER.uid;
  verified.read = true;
  assert.deepEqual(await store.notificationsFor(OWNER), [{ ...failed, attempts: 2, state: 'delivered' }]);
});

test('public links never use a supplied private token, URL suffix or credentials', async () => {
  const { svc } = await makeService();
  const origin = 'https://visionary.example';
  const first = await deliver(svc, { publicToken: 'private@example.test?uid=learner' });
  assert.match(svc.publicLink(first, origin), /^https:\/\/visionary\.example\/n\/[a-zA-Z0-9_-]{32,}$/);
  for (const publicToken of [OWNER.uid, '../secret', 'private@example.test', 'x?email=private', 'x#private']) {
    assert.throws(() => svc.publicLink({ ...first, publicToken }, origin), { code: 'invalid_notification_link' });
  }
  for (const base of ['javascript:alert(1)', 'https://private@visionary.example', origin + '/user', origin + '?uid=private', origin + '#private']) {
    assert.throws(() => svc.publicLink(first, base), { code: 'invalid_notification_link' });
  }
});
