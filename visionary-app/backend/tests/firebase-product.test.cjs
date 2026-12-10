const test = require('node:test'), assert = require('node:assert/strict'), { createHash, randomUUID } = require('node:crypto');
const path = require('node:path'), { createRequire } = require('node:module');
const req = createRequire(path.resolve(__dirname, '../upstream/backend/package.json'));
const { ConfigService } = req('@nestjs/config');
const { FirebaseProductService } = req('./dist/src/auth/firebase-product/firebase-product.service.js');
const { onboardingProfile } = req('./dist/src/auth/firebase-product/profile.js');
const hash = v => createHash('sha256').update(v).digest('hex');

test('hosted Firestore calls share the workload identity check and recover after credential discovery fails', async () => {
  let attempts = 0;
  const first = Promise.withResolvers();
  const credential = { getAccessToken() {
    attempts += 1;
    return attempts === 1 ? first.promise : Promise.resolve({ access_token: 'synthetic', expires_in: 1800 });
  } };
  const admin = { getAuth: () => ({ app: { options: { credential } } }) };
  const service = new FirebaseProductService(admin, new ConfigService({ NODE_ENV: 'production',
    FIREBASE_PROJECT_KIND: 'production', AUTH_RATE_LIMIT_KEY: 'test-only-account-identity-check-key' }));
  let databaseCalls = 0;
  service.db = () => { databaseCalls += 1; throw Error('The database must stay cold'); };
  const requests = [service.confirmDatabaseIdentity(), service.rateLimit('test', 'learner', 1)];
  assert.equal(attempts, 1);
  first.reject(Error('credential details must stay private'));
  for (const request of requests) await assert.rejects(request, error => error.getStatus() === 503 && !error.message.includes('credential details'));
  assert.equal(databaseCalls, 0);
  await Promise.all([service.confirmDatabaseIdentity(), service.confirmDatabaseIdentity()]);
  await service.confirmDatabaseIdentity();
  assert.equal(attempts, 2);
});

function fixture() {
  const rows = new Map(); let queue = Promise.resolve();
  const doc = id => ({ id, get: async () => ({ exists: rows.has(id), data: () => rows.get(id) }), delete: async () => rows.delete(id) });
  let sequence = 0;
  const db = { collection: name => ({ doc: id => doc(`${name}/${id || ++sequence}`) }), runTransaction: action => {
    const result = queue.then(async () => { const writes = []; const tx = { get: ref => ref.get(), set: (ref, value) => writes.push(() => rows.set(ref.id, structuredClone(value))), create: (ref, value) => writes.push(() => { if (rows.has(ref.id)) throw Error('Already exists'); rows.set(ref.id, structuredClone(value)); }), update: (ref, value) => writes.push(() => rows.set(ref.id, { ...rows.get(ref.id), ...value })) };
      const result = await action(tx); for (const write of writes) write(); return result; });
    queue = result.catch(() => {}); return result;
  } };
  const identity = { uid: 'fixture-adult', email: 'adult@example.test', email_verified: true, auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: 'password' } };
  let revoked = false;
  const auth = { verifyIdToken: async () => identity, createSessionCookie: async () => 'fictional-cookie', verifySessionCookie: async () => { if (revoked) throw { code: 'auth/session-cookie-revoked' }; return identity; } };
  const service = new FirebaseProductService({ getAuth: () => auth }, new ConfigService({ AUTH_GLOBAL_LOGOUT_ENABLED: 'true', AUTH_RATE_LIMIT_KEY: 'fixture-only-rate-key-that-is-long-enough' }));
  service.db = () => db;
  return { service, rows, identity, auth, revoke: () => { revoked = true; }, db };
}
const setup = { full_name: 'Fixture Adult', identity: 'student', education_stage: 'higher_ed', age_band: 'adult', subjects: ['Mathematics'], institution_type: 'college', degree_program: 'B.Sc', department: 'Mathematics', semester: 'Semester 1', career_goal: 'research' };
const metadata = { ip: '127.0.0.1', userAgent: 'Fixture browser' };

test('verified phone identities create one UID profile without email or stored credentials, and return to saved setup', async t => {
  const f = fixture(), get = f.service.config.get.bind(f.service.config);
  t.mock.method(f.service.config, 'get', key => key === 'AUTH_PHONE_SIGNIN_ENABLED' ? 'true' : get(key));
  delete f.identity.email; delete f.identity.email_verified;
  f.identity.phone_number = '+919000000001';
  f.identity.firebase = { sign_in_provider: 'phone', identities: { phone: [f.identity.phone_number] } };
  const first = await f.service.signIn('verified-phone-token', metadata);
  assert.equal(first.profile.email, ''); assert.equal(first.profile.phone_number, f.identity.phone_number);
  assert.equal(first.profile.onboarding_complete, false);
  await f.service.completeOnboarding(f.identity.uid, { full_name: 'Phone fixture', identity: 'professional', age_band: 'adult', preferred_language: 'English' });
  const returning = await f.service.signIn('verified-phone-token', metadata);
  assert.equal(returning.profile.id, first.profile.id); assert.equal(returning.profile.onboarding_complete, true);
  const account = f.rows.get(`visionary_accounts/${f.identity.uid}`);
  assert.equal(account.identity.emailVerified, false);
  assert.equal(account.identity.phoneNumber, f.identity.phone_number);
  assert.equal(account.identity.provider, 'phone');
  assert.deepEqual(Object.keys(account).filter(key => /password|salt|verificationCode|idToken|refreshToken/i.test(key)), []);
  assert.equal([...f.rows.keys()].filter(key => /^visionary_accounts\/[^/]+$/.test(key)).length, 1);
  assert.equal((await f.service.authenticate(returning.cookie, returning.device, false)).uid, f.identity.uid);
});

test('phone admission fails closed before account writes for disabled, unverified or mismatched provider claims', async t => {
  const f = fixture(), get = f.service.config.get.bind(f.service.config); let enabled = false;
  t.mock.method(f.service.config, 'get', key => key === 'AUTH_PHONE_SIGNIN_ENABLED' ? (enabled ? 'true' : 'false') : get(key));
  delete f.identity.email; delete f.identity.email_verified;
  f.identity.phone_number = '+919000000001';
  f.identity.firebase = { sign_in_provider: 'phone', identities: { phone: [f.identity.phone_number] } };
  await assert.rejects(f.service.signIn('phone-disabled', metadata), e => e.getStatus() === 503);
  enabled = true;
  for (const malformed of [undefined, [], ['+919000000002']]) {
    f.identity.firebase.identities.phone = malformed;
    await assert.rejects(f.service.signIn('unverified-phone', metadata), e => e.getStatus() === 401);
  }
  f.identity.firebase = { sign_in_provider: 'password', identities: { phone: [f.identity.phone_number] } };
  await assert.rejects(f.service.signIn('unverified-email-with-phone', metadata), e => e.getStatus() === 401);
  assert.equal(f.rows.size, 0);
});

test('phone verification cannot claim an email-addressed Family invitation without verified email', async t => {
  const f = fixture(), get = f.service.config.get.bind(f.service.config);
  t.mock.method(f.service.config, 'get', key => key === 'AUTH_PHONE_SIGNIN_ENABLED' ? 'true' : get(key));
  Object.assign(f.identity, { email: 'recipient@example.test', email_verified: false, phone_number: '+919000000001',
    firebase: { sign_in_provider: 'phone', identities: { phone: ['+919000000001'] } } });
  const signed = await f.service.signIn('phone-with-unverified-email', metadata);
  assert.equal(signed.profile.email, '');
  assert.equal(f.rows.get(`visionary_accounts/${f.identity.uid}`).email, '');
  await f.service.completeOnboarding(f.identity.uid, { full_name: 'Phone fixture', identity: 'professional', age_band: 'adult', preferred_language: 'English' });
  const { BillingService } = req('./dist/src/billing/billing.service.js');
  const { BillingRepository } = req('./dist/src/billing/billing.repository.js');
  // Billing record access is mode-scoped through the repository (BILL-07 /
  // KAN-108), so bind a real repository over this fixture's database rather than
  // a hand-written stub: the invitation row below is read through the same
  // test-namespace path the product uses.
  const billing = new BillingService(new BillingRepository({ getDatabase: () => f.db }), {}, f.service);
  const token = randomUUID(), key = `visionary_billing_test_invitations/${token}`;
  f.rows.set(key, { email: f.identity.email, status: 'pending', expiresAt: Date.now() + 60000, ownerName: 'Fixture payer' });
  await assert.rejects(billing.familyInvitation(f.identity.uid, token), e => e.getStatus() === 404);
  await assert.rejects(billing.acceptFamily(f.identity.uid, { invitationId: token }), e => e.getStatus() === 404);
  assert.equal(f.rows.get(key).status, 'pending');
  f.identity.email_verified = true;
  await f.service.signIn('phone-with-verified-email', metadata);
  assert.equal((await billing.familyInvitation(f.identity.uid, token)).ownerName, 'Fixture payer');
  f.identity.email_verified = false;
  await f.service.signIn('phone-email-no-longer-verified', metadata);
  assert.equal(f.rows.get(`visionary_accounts/${f.identity.uid}`).email, '');
  await assert.rejects(billing.familyInvitation(f.identity.uid, token), e => e.getStatus() === 404);
});

test('compatibility rollout disables new revocations while continuing to reject revoked sessions and tokens', async t => {
  let now = Date.now(); t.mock.method(Date, 'now', () => now);
  const f = fixture(), a = await f.service.signIn('fixture-token', metadata), b = await f.service.signIn('fixture-token', metadata);
  assert.equal(a.profile.auth_features.global_sign_out, true);
  await f.service.logoutAll(a.cookie, a.device, f.identity.uid, metadata);
  let currentFlag;
  const get = f.service.config.get.bind(f.service.config);
  t.mock.method(f.service.config, 'get', key => key === 'AUTH_GLOBAL_LOGOUT_ENABLED' ? currentFlag : get(key));
  for (const flag of [undefined, null, false, 'false', 'TRUE']) {
    currentFlag = flag;
    const before = JSON.stringify([...f.rows]);
    await assert.rejects(f.service.logoutAll(b.cookie, b.device, f.identity.uid, metadata), e => e.getStatus() === 503);
    assert.equal(JSON.stringify([...f.rows]), before);
    assert.equal((await f.service.me(f.identity.uid)).auth_features.global_sign_out, false);
    await assert.rejects(f.service.authenticate(b.cookie, b.device, false), e => e.getStatus() === 401);
    await assert.rejects(f.service.signIn('stale-token', metadata), e => e.getStatus() === 401);
  }
  now += 2000; f.identity.auth_time = Math.floor(now / 1000);
  const fresh = await f.service.signIn('fresh-token', metadata);
  assert.equal(fresh.profile.auth_features.global_sign_out, false);
  assert.equal((await f.service.authenticate(fresh.cookie, fresh.device, false)).authSessionVersion, 1);
});

test('global sign-out revokes every device, rejects token replay, and preserves the shared completed profile', async t => {
  let now = Date.now(); t.mock.method(Date, 'now', () => now);
  const f = fixture(), a = await f.service.signIn('fixture-token', metadata), b = await f.service.signIn('fixture-token', metadata);
  await f.service.completeOnboarding(f.identity.uid, setup);
  await f.service.logoutAll(a.cookie, a.device, f.identity.uid, metadata);
  for (const session of [a, b]) await assert.rejects(f.service.authenticate(session.cookie, session.device, false), e => e.getStatus() === 401);
  await assert.rejects(f.service.updateProfile(f.identity.uid, { full_name: 'Late old-device edit' }, 0), e => e.getStatus() === 401);
  await assert.rejects(f.service.completeOnboarding(f.identity.uid, setup, 0), e => e.getStatus() === 401);
  await assert.rejects(f.service.completeIntroduction(f.identity.uid, {}, 0), e => e.getStatus() === 401);
  await assert.rejects(f.service.signIn('stale-token', metadata), e => e.getStatus() === 401);
  const root = `visionary_accounts/${f.identity.uid}`, cutoff = f.rows.get(root).lastGlobalSignOutSecond;
  now += 2000;
  f.identity.auth_time = cutoff + 1;
  const fresh = await f.service.signIn('new-login-token', metadata);
  assert.equal(fresh.profile.onboarding_complete, true);
  assert.equal(fresh.profile.full_name, setup.full_name);
  assert.equal((await f.service.authenticate(fresh.cookie, fresh.device)).authSessionVersion, 1);
  // A lost-response retry cannot revoke a subsequently created session.
  await f.service.logoutAll(a.cookie, a.device, f.identity.uid, metadata);
  assert.equal(f.rows.get(root).authSessionVersion, 1);
  assert.equal((await f.service.authenticate(fresh.cookie, fresh.device, false)).uid, f.identity.uid);
  assert.equal([...f.rows].filter(([key, row]) => key.startsWith('visionary_auth_events/') && row.type === 'sign_out_all').length, 1);
});

test('a future-dated preexisting token cannot cross the global sign-out cutoff', async () => {
  const f = fixture(), a = await f.service.signIn('fixture-token', metadata);
  f.identity.auth_time = Math.floor(Date.now() / 1000) + 30;
  await assert.rejects(f.service.signIn('future-token', metadata), e => e.getStatus() === 401);
  await f.service.logoutAll(a.cookie, a.device, f.identity.uid, metadata);
  await assert.rejects(f.service.signIn('future-token', metadata), e => e.getStatus() === 401);
});

test('retired-device retries cannot throttle a fresh device global sign-out or sign-in', async t => {
  let now = Date.now(); t.mock.method(Date, 'now', () => now);
  const f = fixture(), old = await f.service.signIn('fixture-token', metadata);
  await f.service.logoutAll(old.cookie, old.device, f.identity.uid, metadata);
  for (let attempt = 0; attempt < 12; attempt++) {
    await assert.rejects(f.service.signIn('old-token', metadata), e => e.getStatus() === 401);
    try { await f.service.logoutAll(old.cookie, old.device, f.identity.uid, metadata); }
    catch (error) { assert.equal(error.getStatus(), 429); }
  }
  now += 2000; f.identity.auth_time = Math.floor(now / 1000);
  const fresh = await f.service.signIn('fresh-token', metadata);
  await f.service.logoutAll(fresh.cookie, fresh.device, f.identity.uid, metadata);
  assert.equal(f.rows.get(`visionary_accounts/${f.identity.uid}`).authSessionVersion, 2);
});

test('global sign-out requires cookie, device and account ownership and leaves another UID intact', async () => {
  const f = fixture(), a = await f.service.signIn('fixture-token', metadata), uid = f.identity.uid;
  await assert.rejects(f.service.logoutAll('wrong-cookie', a.device, uid, metadata), e => e.getStatus() === 401);
  await assert.rejects(f.service.logoutAll(a.cookie, a.device, 'foreign-account', metadata), e => e.getStatus() === 409);
  f.identity.uid = 'separate-user';
  const other = await f.service.signIn('other-token', metadata);
  f.identity.uid = uid;
  await f.service.logoutAll(a.cookie, a.device, uid, metadata);
  f.identity.uid = 'separate-user';
  assert.equal((await f.service.authenticate(other.cookie, other.device)).uid, f.identity.uid);
  assert.equal(f.rows.get(`visionary_accounts/${f.identity.uid}`).authSessionVersion, undefined);
});

test('legacy sessions work before revocation but missing or malformed epochs cannot bypass it', async () => {
  const f = fixture(), a = await f.service.signIn('fixture-token', metadata), key = `visionary_auth_sessions/${hash(a.device)}`;
  delete f.rows.get(key).authSessionVersion;
  assert.equal((await f.service.authenticate(a.cookie, a.device, false)).authSessionVersion, 0);
  await f.service.logoutAll(a.cookie, a.device, f.identity.uid, metadata);
  const account = f.rows.get(`visionary_accounts/${f.identity.uid}`);
  delete f.rows.get(key).revokedAt;
  await assert.rejects(f.service.authenticate(a.cookie, a.device), e => e.getStatus() === 401);
  for (const value of [undefined, null, NaN, '1', -1, Infinity]) {
    account.authSessionVersion = value;
    await assert.rejects(f.service.authenticate(a.cookie, a.device), e => e.getStatus() === 401);
    await assert.rejects(f.service.signIn('token', metadata), e => e.getStatus() === 401);
  }
});

test('passive device checks perform no writes and never extend inactivity', async () => {
  const f = fixture(), a = await f.service.signIn('fixture-token', metadata);
  const before = structuredClone([...f.rows]);
  await f.service.authenticate(a.cookie, a.device, false);
  assert.deepEqual([...f.rows], before);
});

test('same-named users keep separate UIDs while independent device sessions and onboarding share one account', async () => {
  const f = fixture(); f.identity.name = 'Same name';
  const first = await f.service.signIn('fixture-token', metadata), second = await f.service.signIn('fixture-token', { ip: '127.0.0.2', userAgent: 'Other fixture browser' });
  assert.equal(first.profile.id, second.profile.id); assert.notEqual(first.device, second.device);
  const root = `visionary_accounts/${first.profile.id}`;
  assert.equal(f.rows.get(root).storageVersion, 2); assert.equal(f.rows.get(root).identity.uid, first.profile.id);
  assert.equal(f.rows.get(`${root}/structure/account`).uid, first.profile.id);
  assert.equal(f.rows.get(`${root}/structure/account`).sections.learning.availability, 'not-connected');
  const device = f.rows.get(`${root}/devices/${hash(first.device)}`);
  assert.equal(device.uid, first.profile.id); assert.equal(device.observedIp, metadata.ip); assert.equal(device.userAgent, metadata.userAgent);
  assert.equal(device.cookieHash, undefined); assert.equal(JSON.stringify(device).includes(first.cookie), false);
  await f.service.completeOnboarding(first.profile.id, setup);
  assert.equal((await f.service.me(second.profile.id)).onboarding_complete, true);
  await f.service.logout(first.device, first.profile.id);
  assert.ok(f.rows.get(`${root}/devices/${hash(first.device)}`).revokedAt);
  assert.equal(f.rows.get(`${root}/devices/${hash(second.device)}`).revokedAt, null);
  f.identity.uid = 'second-person'; f.identity.email = 'other@example.test';
  const other = await f.service.signIn('other-token', metadata);
  assert.notEqual(other.profile.id, first.profile.id); assert.equal(other.profile.full_name, 'Same name');
  assert.equal(other.profile.onboarding_complete, false); assert.equal(f.rows.get(root).profile.full_name, setup.full_name);
  assert.equal(f.rows.get(`visionary_accounts/${other.profile.id}/structure/account`).uid, other.profile.id);
});

test('foreign directory ownership prevents sign-in account writes rather than replacing another account structure', async () => {
  const f = fixture(), root = `visionary_accounts/${f.identity.uid}`;
  f.rows.set(`${root}/structure/account`, { uid: 'other', schemaVersion: 1 });
  await assert.rejects(f.service.signIn('fixture-token', metadata), error => error.getStatus() === 409);
  assert.equal(f.rows.has(root), false);
  assert.equal(f.rows.has(`${root}/billing/test`), false);
  assert.equal(f.rows.get(`${root}/structure/account`).uid, 'other');
});

test('legacy billing and an unfinished migration fail closed without replacing paid state with Free', async () => {
  const f = fixture(), paid = { uid: f.identity.uid, revision: 8, subscription: { id: 'sub_keep' } };
  f.rows.set(`visionary_billing_test_accounts/${f.identity.uid}`, paid);
  await assert.rejects(f.service.signIn('fixture-token', metadata), error => error.getStatus() === 503);
  assert.deepEqual(f.rows.get(`visionary_billing_test_accounts/${f.identity.uid}`), paid);
  assert.equal(f.rows.has(`visionary_accounts/${f.identity.uid}/billing/test`), false);
  f.rows.delete(`visionary_billing_test_accounts/${f.identity.uid}`);
  const session = await f.service.signIn('fixture-token', metadata);
  f.rows.get(`visionary_accounts/${f.identity.uid}`).storageMigration = { status: 'copying' };
  await assert.rejects(f.service.authenticate(session.cookie, session.device), error => error.getStatus() === 503);
  await assert.rejects(f.service.signIn('fixture-token', metadata), error => error.getStatus() === 503);
});

test('activity and logout preserve recovered metadata when a legacy session lacks browser fields', async () => {
  const f = fixture(), session = await f.service.signIn('fixture-token', metadata);
  const sessionKey = `visionary_auth_sessions/${hash(session.device)}`, deviceKey = `visionary_accounts/${f.identity.uid}/devices/${hash(session.device)}`;
  const saved = f.rows.get(sessionKey), firstSeen = f.rows.get(deviceKey).firstSeenAt;
  for (const key of ['provider', 'ip', 'userAgent', 'createdAt']) delete saved[key];
  await f.service.authenticate(session.cookie, session.device);
  assert.deepEqual(f.rows.get(deviceKey).firstSeenAt, firstSeen);
  assert.equal(f.rows.get(deviceKey).provider, 'password'); assert.equal(f.rows.get(deviceKey).observedIp, metadata.ip);
  await f.service.logout(session.device, f.identity.uid);
  assert.equal(f.rows.get(deviceKey).userAgent, metadata.userAgent); assert.ok(f.rows.get(deviceKey).revokedAt);
});

test('short product setup accepts essential role data without optional interview questions', () => {
  const basics = {full_name:'Adult',age_band:'adult',preferred_language:'English'};
  for (const fields of [{identity:'student',education_stage:'higher_ed'}, {identity:'professional'}, {identity:'teacher',teacher_category:'coaching',medium:'English'}, {identity:'parent',medium:'English'}, {identity:'organization',org_type:'training',org_name:'Example'}]) {
    const profile = onboardingProfile({...basics,...fields}); assert.equal(profile.identity, fields.identity);
    for (const optional of ['experience','teacher_role','semester','department','parent_relation','child_stage','career_goal']) assert.equal(profile[optional], undefined);
  }
  assert.throws(() => onboardingProfile({...basics,identity:'student',education_stage:'competitive'}), error => error.getStatus() === 400);
  assert.throws(() => onboardingProfile({...basics,identity:'teacher',teacher_category:'unknown',medium:'English'}), error => error.getStatus() === 400);
});

test('introduction acknowledgement stays on the authenticated account and cannot rewrite setup', async () => {
  const { service, rows } = fixture();
  await service.signIn('fixture-token', metadata);
  await assert.rejects(service.completeIntroduction('fixture-adult', {}), error => error.getStatus() === 409);
  const profile = await service.completeOnboarding('fixture-adult', setup);
  assert.equal(profile.getting_started_complete, false);
  await assert.rejects(service.completeIntroduction('fixture-adult', { uid: 'other' }), error => error.getStatus() === 400);
  const completed = await service.completeIntroduction('fixture-adult', {});
  assert.equal(completed.getting_started_complete, true);
  assert.equal(completed.id, profile.id); assert.equal(completed.full_name, setup.full_name);
  assert.deepEqual(await service.completeIntroduction('fixture-adult', {}), completed);
  assert.equal((await service.signIn('fixture-token', metadata)).profile.getting_started_complete, true);
  assert.equal(rows.get('visionary_accounts/fixture-adult').onboarding.introduction.status, 'complete');
});

test('onboarding checkpoints are revisioned, private, and recover before completing a workspace', async () => {
  const { identity, service } = fixture();
  const { uid } = identity;
  await service.signIn('fixture-token', metadata);
  const details = { identity: 'student', age_band: 'adult', full_name: 'Continuity learner',
    education_stage: 'competitive', target_exam: 'NEET-UG', preferred_language: 'Hindi' };
  const first = { commandId: 'review-one', expectedRevision: 0, value: { step: 'review', data: details } };
  assert.deepEqual(await service.saveOnboardingDraft(uid, first, 0), { revision: 1 });
  assert.deepEqual(await service.saveOnboardingDraft(uid, first, 0), { revision: 1 });
  const restored = await service.signIn('new-device', metadata);
  assert.deepEqual(restored.profile.onboarding_draft, { revision: 1, value: first.value });
  await assert.rejects(service.saveOnboardingDraft(uid, { ...first, commandId: 'stale-editor' }, 0), e => e.getStatus() === 409);
  await assert.rejects(service.saveOnboardingDraft(uid, { ...first, expectedRevision: 1 }, 0), e => e.getStatus() === 409);
  await assert.rejects(service.completeOnboarding(uid, details, 0), e => e.getStatus() === 409);
  const finish = { expectedDraftRevision: 1 };
  await assert.rejects(service.completeOnboarding(uid, finish, 0, async () => { throw Error('SQL unavailable'); }), e => e.getStatus() === 503);
  assert.equal((await service.me(uid)).onboarding_draft.revision, 1);
  await assert.rejects(service.completeOnboarding(uid, finish, 0, async () => {
    await service.saveOnboardingDraft(uid, { commandId: 'review-two', expectedRevision: 1,
      value: { step: 'review', data: { ...details, preferred_language: 'Bengali' } } }, 0);
  }), e => e.getStatus() === 409);
  const profile = await service.completeOnboarding(uid, { expectedDraftRevision: 2 }, 0, async () => 'confirmed-workspace');
  assert.equal(profile.onboarding_complete, true);
  assert.equal(profile.preferred_language, 'Bengali');
  assert.equal(profile.onboarding_draft, undefined);
  const replay = await service.completeOnboarding(uid, { expectedDraftRevision: 2 }, 0, () => assert.fail('Completed profile re-provisioned'));
  assert.deepEqual(replay, profile);
});

test('guardian consent reveals the saved Student setup before any workspace authority exists', async () => {
  const { service, identity } = fixture();
  const { uid } = identity;
  let status = 'pending_guardian';
  service.admission = {
    enabled: () => true,
    isReviewer: () => false,
    register: async () => {},
    inspect: async () => ({ status, classification: 'minor', linkState: status === 'admitted' ? 'linked' : 'requested' }),
  };
  const session = await service.signIn('fixture-token', metadata);
  const value = { step: 'about', data: { identity: 'student', age_band: 'minor' } };
  await service.saveOnboardingDraft(uid, { commandId: 'guardian-hold', expectedRevision: 0, value }, 0);
  await service.requestAdmission(uid, 'learner', 0);
  assert.equal((await service.me(uid)).onboarding_draft, undefined);
  status = 'admitted';
  const restored = (await service.signIn('fresh-session', metadata)).profile;
  assert.equal(restored.onboarding_complete, false);
  assert.deepEqual(restored.onboarding_draft, { revision: 1, value });
  await assert.rejects(service.authenticate(session.cookie, session.device, false), error => error.getStatus() === 403);
});

test('under-18 setup checkpoints store only age and role and cannot be completed', async () => {
  const { service, identity } = fixture();
  await service.signIn('fixture-token', metadata);
  const data = { age_band: 'minor', identity: 'student' };
  const draft = { commandId: 'waiting', expectedRevision: 0, value: { step: 'about', data } };
  await assert.rejects(service.saveOnboardingDraft(identity.uid, { ...draft, value: { ...draft.value, data: {
    ...data, full_name: 'Private details',
  } } }, 0), e => e.getStatus() === 400);
  await service.saveOnboardingDraft(identity.uid, draft, 0);
  assert.deepEqual((await service.me(identity.uid)).onboarding_draft.value, draft.value);
  await assert.rejects(service.completeOnboarding(identity.uid, { expectedDraftRevision: 1 }, 0,
    () => assert.fail('Under-18 setup called provision')), e => e.getStatus() === 409);
  assert.equal((await service.me(identity.uid)).onboarding_complete, false);
});

test('onboarding rejects malformed preference shapes and incomplete role details', () => {
  for (const changes of [{ full_name: {} }, { subjects: 'Maths' }, { learning_goals: [5] }, { study_routine: [] }, { education_stage: 'unsupported' }]) assert.throws(() => onboardingProfile({ ...setup, ...changes }), error => error.getStatus() === 400);
  assert.throws(() => onboardingProfile({ full_name: 'Adult', age_band: 'adult', identity: 'student', education_stage: 'school', board: 'State', medium: 'English', grade_level: 'Class 12' }), error => error.getStatus() === 400);
  const cleaned = onboardingProfile({ ...setup, identity: 'professional', preferred_language: 'English', career_goal: 'Build an app', org_name: 'Stale org', child_stage: 'school', teacher_classes: ['Class 1'] });
  assert.equal(cleaned.org_name, undefined); assert.equal(cleaned.child_stage, undefined); assert.equal(cleaned.teacher_classes, undefined); assert.equal(cleaned.degree_program, undefined);
});

test('verified UID creates one pending account; repeated login preserves completed setup', async () => {
  const { service, rows } = fixture(); const session = await service.signIn('fixture-token', metadata);
  assert.equal(session.profile.onboarding_complete, false); assert.equal(session.profile.id, 'fixture-adult');
  const finished = await service.completeOnboarding(session.profile.id, setup); assert.equal(finished.onboarding_complete, true);
  const again = await service.signIn('fixture-token', metadata); assert.equal(again.profile.onboarding_complete, true); assert.equal(again.profile.full_name, setup.full_name);
  assert.equal([...rows.keys()].filter(k => /^visionary_accounts\/[^/]+$/.test(k)).length, 1);
  const event = [...rows].find(([k]) => k.startsWith('visionary_auth_events/'))[1];
  assert.equal(event.ip, metadata.ip); assert.equal(event.provider, 'password'); assert.ok(event.createdAt); assert.equal(event.expiresAt, undefined); assert.equal(JSON.stringify(event).includes('fixture-token'), false);
});

test('verified first sign-in atomically creates Free billing under the Auth UID without resetting a paid account', async () => {
  const f = fixture(), first = await f.service.signIn('fixture-token', metadata);
  const key = `visionary_accounts/${first.profile.id}/billing/test`, billing = f.rows.get(key);
  assert.equal(billing.uid, f.identity.uid); assert.equal(billing.basePlan, 'start');
  assert.equal(billing.subscription, null); assert.equal(billing.attempt, null); assert.deepEqual(billing.invoices, []);
  const paid = { ...billing, revision: 7, subscription: { id: 'sub_saved', paidThrough: 9999999999 }, invoices: [{ id: 'inv_saved' }] };
  f.rows.set(key, paid);
  await f.service.signIn('fixture-token', metadata);
  assert.deepEqual(f.rows.get(key), paid);
  assert.equal([...f.rows.keys()].filter(key => /^visionary_accounts\/[^/]+\/billing\/test$/.test(key)).length, 1);
});
test('unverified or stale sign-in cannot write an account or start a session', async () => {
  const { service, identity, rows } = fixture(); identity.email_verified = false;
  await assert.rejects(service.signIn('fixture-token', metadata), e => e.getStatus() === 401); assert.equal(rows.size, 0);
  identity.email_verified = true; identity.auth_time -= 301;
  await assert.rejects(service.signIn('fixture-token', metadata), e => e.getStatus() === 401); assert.equal(rows.size, 0);
});
test('verified identity cannot introduce a Firestore path as its account identifier', async () => {
  const { service, identity, rows } = fixture(); identity.uid = 'account/another/path';
  await assert.rejects(service.signIn('fixture-token', metadata), e => e.getStatus() === 401); assert.equal(rows.size, 0);
});
test('cookie/device binding, idle timeout, revoked identity and logout reject sessions', async () => {
  const f = fixture(), session = await f.service.signIn('fixture-token', metadata);
  assert.equal((await f.service.authenticate(session.cookie, session.device)).uid, 'fixture-adult');
  await assert.rejects(f.service.authenticate('another-cookie', session.device), e => e.getStatus() === 401);
  const ref = `visionary_auth_sessions/${hash(session.device)}`, record = f.rows.get(ref); record.lastSeen = Date.now() - 7 * 86400000 - 1;
  await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
  record.lastSeen = Date.now(); f.revoke(); await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
  await assert.rejects(f.service.logout(session.device, 'another-account'), e => e.getStatus() === 409);
  assert.equal(f.rows.get(ref).revokedAt, undefined);
  await f.service.logout(session.device, 'fixture-adult'); assert.equal(f.rows.has(ref), true); assert.ok(f.rows.get(ref).revokedAt);
  f.auth.verifySessionCookie = async () => f.identity;
  await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
  assert.ok(f.rows.has('visionary_accounts/fixture-adult'));
});
test('absolute expiry and mismatched UID reject a retained session record', async () => {
  const f = fixture(), session = await f.service.signIn('fixture-token', metadata);
  const record = f.rows.get(`visionary_auth_sessions/${hash(session.device)}`);
  record.expires = Date.now() - 1;
  await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
  record.expires = Date.now() + 10000; f.identity.uid = 'another-account';
  await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
});

test('returning devices remain signed in across days with bounded cookies and no sliding absolute expiry', async () => {
  const f = fixture(); let requestedLifetime;
  f.auth.createSessionCookie = async (_token, options) => { requestedLifetime = options.expiresIn; return 'fictional-cookie'; };
  const session = await f.service.signIn('fixture-token', metadata);
  assert.equal(requestedLifetime, 14 * 86400000);
  assert.equal(session.expiresIn, requestedLifetime);
  const key = `visionary_auth_sessions/${hash(session.device)}`;
  const record = f.rows.get(key), originalExpiry = record.expires;
  record.lastSeen = Date.now() - 6 * 86400000;
  assert.equal((await f.service.authenticate(session.cookie, session.device)).uid, f.identity.uid);
  assert.equal(f.rows.get(key).expires, originalExpiry, 'Visits must not extend absolute expiry');
  assert.ok(Date.now() - f.rows.get(key).lastSeen < 1000);
  const second = await f.service.signIn('fixture-token', metadata);
  await f.service.logout(session.device, f.identity.uid);
  await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
  assert.equal((await f.service.authenticate(second.cookie, second.device)).uid, f.identity.uid);
});

test('malformed expiry and future activity cannot create a cached authentication bypass', async () => {
  const f = fixture(), session = await f.service.signIn('fixture-token', metadata);
  const key = `visionary_auth_sessions/${hash(session.device)}`, saved = { ...f.rows.get(key) };
  for (const expires of [undefined, null, NaN, Infinity, '9999999999999']) {
    f.rows.set(key, { ...saved, expires });
    await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
  }
  f.rows.set(key, { ...saved, lastSeen: Date.now() + 120000 });
  await assert.rejects(f.service.authenticate(session.cookie, session.device), e => e.getStatus() === 401);
});

test('billing observation validates expiry without extending the device idle window', async () => {
  const f = fixture(), session = await f.service.signIn('fixture-token', metadata);
  const record = f.rows.get(`visionary_auth_sessions/${hash(session.device)}`); record.lastSeen = Date.now() - 10000;
  const previous = record.lastSeen;
  await f.service.authenticate(session.cookie, session.device, false);
  assert.equal(f.rows.get(`visionary_auth_sessions/${hash(session.device)}`).lastSeen, previous);
  record.lastSeen = Date.now() - 7 * 86400000 - 1;
  await assert.rejects(f.service.authenticate(session.cookie, session.device, false), error => error.getStatus() === 401);
});
test('repeated sign-in rotates only the proven current device and retains account/history', async () => {
  const f = fixture(), old = await f.service.signIn('fixture-token', metadata);
  await f.service.completeOnboarding('fixture-adult', setup);
  const next = await f.service.signIn('fixture-token', metadata, { cookie: old.cookie, device: old.device });
  assert.equal(next.profile.onboarding_complete, true); assert.notEqual(next.device, old.device);
  assert.ok(f.rows.get(`visionary_auth_sessions/${hash(old.device)}`).revokedAt);
  await assert.rejects(f.service.authenticate(old.cookie, old.device), e => e.getStatus() === 401);
  assert.equal((await f.service.authenticate(next.cookie, next.device)).uid, 'fixture-adult');
});
test('expired-cookie cleanup requires both cookies when the browser has no cached UID', async () => {
  const f = fixture(), session = await f.service.signIn('fixture-token', metadata);
  await assert.rejects(f.service.logout(session.device, undefined, 'wrong-cookie'), e => e.getStatus() === 409);
  await f.service.logout(session.device, undefined, session.cookie, metadata);
  assert.ok(f.rows.get(`visionary_auth_sessions/${hash(session.device)}`).revokedAt);
  assert.ok([...f.rows].some(([key, value]) => key.startsWith('visionary_auth_events/') && value.type === 'sign_out' && value.ip === metadata.ip));
});
test('Firestore emulator configuration fails before any live credential/client access', () => {
  const previous = process.env.FIRESTORE_EMULATOR_HOST;
  try {
    delete process.env.FIRESTORE_EMULATOR_HOST;
    const admin = { getAuth: () => { throw Error('Live credential must not be loaded'); } };
    const emulator = new FirebaseProductService(admin, new ConfigService({ FIREBASE_PROJECT_KIND: 'emulator' }));
    assert.throws(() => emulator.db(), e => e.getStatus() === 503);
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    const production = new FirebaseProductService(admin, new ConfigService({ FIREBASE_PROJECT_KIND: 'production' }));
    assert.throws(() => production.db(), e => e.getStatus() === 503);
  } finally { if (previous === undefined) delete process.env.FIRESTORE_EMULATOR_HOST; else process.env.FIRESTORE_EMULATOR_HOST = previous; }
});
test('simultaneous onboarding completion has one durable first result', async () => {
  const { service } = fixture(); await service.signIn('fixture-token', metadata);
  const [a, b] = await Promise.all([service.completeOnboarding('fixture-adult', setup), service.completeOnboarding('fixture-adult', { ...setup, full_name: 'Different device' })]);
  assert.deepEqual(a, b); assert.equal((await service.me('fixture-adult')).profile_version, 1);
});
test('server rejects claimed completion, extra identities, unsafe nested values and minor admission', () => {
  assert.throws(() => onboardingProfile({ ...setup, onboarding_complete: true }), e => e.getStatus() === 400);
  assert.throws(() => onboardingProfile({ ...setup, id: 'another-account' }), e => e.getStatus() === 400);
  assert.throws(() => onboardingProfile({ ...setup, age_band: 'minor' }), e => e.getStatus() === 403);
  assert.throws(() => onboardingProfile({ ...setup, subjects: new Array(51).fill('Subject') }), e => e.getStatus() === 400);
  assert.equal(onboardingProfile({ ...setup, child_name: 'Not retained' }).child_name, undefined);
});
test('account storage outage remains 503, rather than resetting onboarding', async () => {
  const { service, db } = fixture(); db.collection = () => { throw Error('Unavailable'); };
  await assert.rejects(service.me('fixture-adult'), e => e.getStatus() === 503);
});
test('atomic rate budget and profile optimistic conflicts reject repeat abuse/overwrites', async () => {
  const { service } = fixture(); await service.signIn('fixture-token', metadata);
  await Promise.all([service.rateLimit('fixture', 'same-subject', 2), service.rateLimit('fixture', 'same-subject', 2)]);
  await assert.rejects(service.rateLimit('fixture', 'same-subject', 2), e => e.getStatus() === 429);
  await service.completeOnboarding('fixture-adult', setup);
  await assert.rejects(service.updateProfile('fixture-adult', { full_name: 'Overwrite', expectedProfileName: 'Old name' }), e => e.getStatus() === 409);
  await assert.rejects(service.updateProfile('fixture-adult', { onboarding_complete: true }), e => e.getStatus() === 400);
});

test('display-name drafts are private, versioned and applied once with the reviewed name revision', async () => {
  const { service, rows, identity } = fixture();
  const { uid } = identity;
  const edit = (expectedRevision, payload) => ({
    display_name_edit: { version: 1, commandId: randomUUID(), expectedRevision, payload },
  });
  const conflict = error => error.getStatus() === 409;
  await service.signIn('fixture-token', metadata);
  const initial = edit(0, { draft: { name: '  A changed name  ', baseRevision: 0 } });
  await assert.rejects(service.saveDisplayNameEdit(uid, initial, 0), conflict);
  await service.completeOnboarding(uid, setup);

  const staged = await service.saveDisplayNameEdit(uid, initial, 0);
  assert.equal(staged.full_name, setup.full_name);
  assert.deepEqual(staged.display_name_draft, { revision: 1, value: initial.display_name_edit.payload.draft });
  assert.deepEqual((await service.me(uid)).display_name_draft, staged.display_name_draft);
  assert.deepEqual(await service.saveDisplayNameEdit(uid, initial, 0), staged);
  const tampered = structuredClone(initial);
  tampered.display_name_edit.payload.draft.name = 'Different payload';
  await assert.rejects(service.saveDisplayNameEdit(uid, tampered, 0), conflict);
  await assert.rejects(service.saveDisplayNameEdit(uid, edit(0, { draft: null }), 0), conflict);
  await assert.rejects(service.saveDisplayNameEdit(uid, edit(1, { apply: true }), 1), error => error.getStatus() === 401);
  await assert.rejects(service.saveDisplayNameEdit(uid, { ...edit(1, { apply: true }), full_name: 'Bypass' }, 0), error => error.getStatus() === 400);

  // Earlier clients can still save the name. A draft against the earlier
  // revision remains reviewable, including when the approved name returns.
  await service.updateProfile(uid, { full_name: 'Updated elsewhere' }, 0);
  await service.updateProfile(uid, { full_name: setup.full_name }, 0);
  await assert.rejects(service.saveDisplayNameEdit(uid, edit(1, { apply: true }), 0), conflict);
  const rebased = await service.saveDisplayNameEdit(uid, edit(1, { draft: { name: '  A changed name  ', baseRevision: 2 } }), 0);
  assert.equal(rebased.display_name_draft.revision, 2);
  const apply = edit(2, { apply: true });
  const [saved, replay] = await Promise.all([service.saveDisplayNameEdit(uid, apply, 0), service.saveDisplayNameEdit(uid, apply, 0)]);
  assert.deepEqual(saved, replay);
  assert.equal(saved.full_name, 'A changed name');
  assert.equal(saved.display_name_revision, 3);
  assert.deepEqual(saved.display_name_draft, { revision: 3, value: null });
  assert.equal(rows.get('visionary_accounts/' + uid).profile.full_name, saved.full_name);
});

test('HTTP boundary requires exact origin and CSRF, and issues HttpOnly bound cookies', async () => {
  const { Module } = req('@nestjs/common'), { NestFactory } = req('@nestjs/core');
  const cookieParser = req('cookie-parser');
  const { FirebaseProductController } = req('./dist/src/auth/firebase-product/firebase-product.controller.js');
  const f = fixture(); class FixtureModule {}
  Module({ controllers: [FirebaseProductController], providers: [{ provide: FirebaseProductService, useValue: f.service }, { provide: ConfigService, useValue: new ConfigService({ AUTH_PUBLIC_ORIGIN: 'http://localhost:5173' }) }] })(FixtureModule);
  const app = await NestFactory.create(FixtureModule, { logger: false }); app.use(cookieParser()); app.setGlobalPrefix('api'); await app.listen(0, '127.0.0.1');
  try {
    const url = await app.getUrl(), csrfResponse = await fetch(`${url}/api/auth/csrf`), csrf = await csrfResponse.json();
    const cookies = csrfResponse.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const post = origin => fetch(`${url}/api/auth/session`, { method: 'POST', headers: { Origin: origin, Cookie: cookies, 'X-CSRF-Token': csrf.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 'fixture-token' }) });
    assert.equal((await post('https://attacker.test')).status, 403); assert.equal(f.rows.size, 0);
    const login = await post('http://localhost:5173'); assert.equal(login.status, 201);
    const issued = login.headers.getSetCookie(); assert.equal(issued.length, 2); assert.ok(issued.every(c => c.includes('HttpOnly') && c.includes('SameSite=Strict')));
    assert.equal((await login.json()).onboarding_complete, false);
    const cookie = issued.map(c => c.split(';')[0]).join('; ');
    const me = await fetch(`${url}/api/auth/me`, { headers: { Cookie: cookie } }); assert.equal(me.status, 200); assert.equal((await me.json()).id, 'fixture-adult');
    const beforePassive = structuredClone([...f.rows]);
    const passive = await fetch(`${url}/api/auth/me?passive=1`, { headers: { Cookie: cookie } });
    assert.equal(passive.status, 200); assert.equal(passive.headers.getSetCookie().length, 0); assert.deepEqual([...f.rows], beforePassive);
    assert.equal((await fetch(`${url}/api/auth/me?passive=invalid`, { headers: { Cookie: cookie } })).status, 400);
    const update = await fetch(`${url}/api/auth/onboarding`, { method: 'POST', headers: { Origin: 'http://localhost:5173', Cookie: `${cookie}; ${cookies}`, 'X-CSRF-Token': csrf.token, 'X-Visionary-Account': 'another-account', 'Content-Type': 'application/json' }, body: JSON.stringify(setup) });
    assert.equal(update.status, 409); assert.equal((await f.service.me('fixture-adult')).onboarding_complete, false);
    const commandHeaders = { Origin: 'http://localhost:5173', Cookie: `${cookie}; ${cookies}`, 'X-CSRF-Token': csrf.token, 'X-Visionary-Account': 'fixture-adult', 'Content-Type': 'application/json' };
    const complete = await fetch(`${url}/api/auth/onboarding`, { method: 'POST', headers: commandHeaders, body: JSON.stringify(setup) });
    assert.equal(complete.status, 201); assert.equal((await complete.json()).onboarding_complete, true);
    const introPath = `${url}/api/auth/onboarding/introduction`;
    assert.equal((await fetch(introPath, { method: 'POST', headers: { ...commandHeaders, Origin: 'https://attacker.test' }, body: '{}' })).status, 403);
    assert.equal((await fetch(introPath, { method: 'POST', headers: { ...commandHeaders, 'X-Visionary-Account': 'other' }, body: '{}' })).status, 409);
    const acknowledged = await fetch(introPath, { method: 'POST', headers: commandHeaders, body: '{}' });
    assert.equal(acknowledged.status, 201); assert.equal((await acknowledged.json()).getting_started_complete, true);
    const otherDevice = await f.service.signIn('fixture-token', metadata);
    assert.equal((await fetch(`${url}/api/auth/logout-all`, { method: 'POST', headers: { ...commandHeaders, Origin: 'https://attacker.test' } })).status, 403);
    assert.equal((await fetch(`${url}/api/auth/logout-all`, { method: 'POST', headers: { ...commandHeaders, 'X-Visionary-Account': 'other' } })).status, 409);
    const logout = await fetch(`${url}/api/auth/logout-all`, { method: 'POST', headers: commandHeaders });
    assert.equal(logout.status, 201);
    assert.equal((await fetch(`${url}/api/auth/me`, { headers: { Cookie: cookie } })).status, 401);
    await assert.rejects(f.service.authenticate(otherDevice.cookie, otherDevice.device), e => e.getStatus() === 401);
    assert.equal((await f.service.me('fixture-adult')).onboarding_complete, true);
  } finally { await app.close(); }
});

test('invitation authority resolves current verified provider email for the authenticated UID', async () => {
  const f = fixture();
  const { ProductRequestAuthority } = req('./dist/src/auth/firebase-product/request-authority.js');
  const boundary = new ProductRequestAuthority(f.service, f.service.config);
  const session = await f.service.signIn('verified-fixture-token', metadata);
  const csrf = 'a'.repeat(64);
  const headers = { Origin: 'http://localhost:5173', 'X-CSRF-Token': csrf, 'X-Visionary-Account': f.identity.uid };
  const request = { cookies: { 'visionary-session': session.cookie, 'visionary-device': session.device, 'visionary-csrf': csrf }, get: name => headers[name] };
  let provider = { uid: f.identity.uid, email: 'current@example.test', emailVerified: true };
  let calls = 0;
  f.auth.getUser = async uid => { assert.equal(uid, f.identity.uid); calls++; return provider; };
  headers['X-Visionary-Account'] = 'different-account';
  await assert.rejects(boundary.invitationRecipient(request), e => e.getStatus() === 409);
  headers['X-Visionary-Account'] = f.identity.uid;
  headers['X-CSRF-Token'] = 'wrong';
  await assert.rejects(boundary.invitationRecipient(request), e => e.getStatus() === 403);
  assert.equal(calls, 0);
  headers['X-CSRF-Token'] = csrf;
  assert.deepEqual(await boundary.invitationRecipient(request), { uid: f.identity.uid, verifiedEmail: 'current@example.test' });
  for (const changes of [{ emailVerified: false }, { disabled: true }, { uid: 'different-account' }]) {
    const current = provider;
    provider = { ...current, ...changes };
    await assert.rejects(boundary.invitationRecipient(request), e => e.getStatus() === 401);
    provider = current;
  }
  f.revoke();
  await assert.rejects(boundary.invitationRecipient(request), e => e.getStatus() === 401);
  assert.equal(calls, 4);
});

test('product invitation HTTP acceptance rejects forged identity and passes only current verified recipient', async () => {
  const f = fixture();
  const { Module } = req('@nestjs/common');
  const { NestFactory } = req('@nestjs/core');
  const { ProductInvitationController } = req('./dist/src/invitations/product-invitation.controller.js');
  const { ProductInvitationService } = req('./dist/src/invitations/product-invitation.service.js');
  const cookieParser = req('cookie-parser');
  const session = await f.service.signIn('verified-fixture-token', metadata);
  let providerCalls = 0;
  f.auth.getUser = async uid => { providerCalls++; return { uid, email: 'verified-now@example.test', emailVerified: true }; };
  const accepted = [];
  const recovery = [];
  let enabled = false, adult = true;
  let environment = 'development', databaseMode = 'synthetic', firebaseKind = 'emulator';
  const config = { get: key => ({
    AUTH_PUBLIC_ORIGIN: 'http://localhost:5173',
    DATA_INSTITUTION_INVITATIONS_ENABLED: String(enabled),
    NODE_ENV: environment,
    FIREBASE_PROJECT_KIND: firebaseKind,
    DATA_WORKSPACE_DATABASE_MODE: databaseMode,
  })[key] };
  const product = new ProductInvitationService(f.service, config);
  product.runtime = {
    reviewers: new Set(),
    store: {
      acceptedMembership: async (...args) => { recovery.push(args); return { workspaceId: args[1], role: 'MEMBER' }; },
      pending: async (...args) => { recovery.push(args); return { invitationId: 'fixture-invitation' }; },
      revoke: async (...args) => {
        recovery.push(args);
        return { id: args[1], status: 'revoked', revokedAt: '2026-11-04T00:00:00.000Z', email: 'private@example.test' };
      },
      track: async (...args) => {
        recovery.push(args);
        return [{ id: 'audit-id', action: 'invitation.revoked', at: '2026-11-04T00:00:00.000Z', actorUid: 'private-actor' }];
      },
    },
    privacy: { admission: async () => ({ allowed: adult, state: adult ? 'adult_current_boundary' : 'review_required' }) },
    invitations: { accept: async (...args) => { accepted.push(args); return { id: 'fixture-invitation', workspaceId: 'fixture-workspace', membershipRole: 'MEMBER', replay: false }; } },
  };
  class TestModule {}
  const { FirebaseProductController } = req('./dist/src/auth/firebase-product/firebase-product.controller.js');
  Module({ controllers: [ProductInvitationController, FirebaseProductController], providers: [
    { provide: FirebaseProductService, useValue: f.service },
    { provide: ConfigService, useValue: config },
    { provide: ProductInvitationService, useValue: product },
  ] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.use(cookieParser());
  await app.listen(0, '127.0.0.1');
  try {
    const csrf = 'b'.repeat(64);
    const base = await app.getUrl();
    const url = base + '/account/invitations/';
    const headers = {
      Origin: 'http://localhost:5173', 'X-CSRF-Token': csrf, 'X-Visionary-Account': f.identity.uid,
      Cookie: 'visionary-session=' + session.cookie + '; visionary-device=' + session.device + '; visionary-csrf=' + csrf,
      'Content-Type': 'application/json',
    };
    const readFeatures = (extra = {}) => fetch(base + '/auth/me?passive=1&workspaceFeatures=1', { headers: { ...headers, ...extra } });
    assert.equal((await readFeatures({ 'X-Visionary-Account': 'different' })).status, 409);
    const disabledRead = await readFeatures();
    assert.equal(disabledRead.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await disabledRead.json()).workspace_features, { accept_invitation: false });
    const call = (body, extra, route = 'accept') => fetch(url + route, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) });
    const token = 'A'.repeat(43);
    assert.equal((await call({ token }, { 'X-CSRF-Token': 'wrong' })).status, 403);
    assert.equal((await call({ token }, { 'X-Visionary-Account': 'other' })).status, 409);
    assert.equal((await call({ token, verifiedEmail: 'fake@example.test' })).status, 400);
    assert.equal((await call({ token: 'short' })).status, 400);
    assert.equal((await call({ token })).status, 503);
    enabled = true;
    environment = 'production';
    assert.equal((await call({ token })).status, 503);
    environment = 'development';
    databaseMode = 'cloud-sql';
    assert.equal((await call({ token })).status, 503);
    databaseMode = 'synthetic';
    firebaseKind = 'production';
    assert.equal((await call({ token })).status, 503);
    firebaseKind = 'emulator';
    const rateLimit = f.service.rateLimit.bind(f.service);
    const { HttpException } = req('@nestjs/common');
    f.service.rateLimit = async () => { throw new HttpException('Rate limited', 429); };
    assert.equal((await call({ token })).status, 429);
    f.service.rateLimit = rateLimit;
    adult = false;
    assert.equal((await call({ token })).status, 403);
    assert.equal((await (await readFeatures()).json()).workspace_features.accept_invitation, false);
    adult = true;
    assert.equal(providerCalls, 0);
    assert.deepEqual(accepted, []);
    const response = await call({ token });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { invitationId: 'fixture-invitation', workspaceId: 'fixture-workspace', role: 'MEMBER', replay: false });
    assert.deepEqual(accepted, [[f.identity.uid, token, 'verified-now@example.test']]);
    assert.equal((await (await readFeatures()).json()).workspace_features.accept_invitation, true);
    const lookup = { workspaceId: 'fixture-workspace', email: ' Fixture@Example.test ' };
    assert.equal((await call({ ...lookup, uid: 'other' }, {}, 'pending')).status, 400);
    assert.equal((await call(lookup, { 'X-CSRF-Token': 'wrong' }, 'pending')).status, 403);
    const pending = await call(lookup, {}, 'pending');
    assert.equal(pending.status, 201);
    assert.equal(pending.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await pending.json(), { invitationId: 'fixture-invitation' });
    assert.deepEqual(recovery[0], [f.identity.uid, 'fixture-workspace', 'fixture@example.test']);
    const revoked = await call({ workspaceId: 'fixture-workspace', invitationId: 'fixture-invitation' }, {}, 'revoke');
    assert.equal(revoked.status, 201);
    assert.deepEqual(await revoked.json(), { invitationId: 'fixture-invitation', status: 'revoked', revokedAt: '2026-11-04T00:00:00.000Z' });
    assert.equal(recovery[1][0], f.identity.uid);
    assert.equal(recovery[1][3], 'fixture-workspace');
    const scope = { workspaceId: 'fixture-workspace', invitationId: 'fixture-invitation' };
    assert.equal((await call({ ...scope, actorUid: 'other' }, {}, 'history')).status, 400);
    adult = false;
    assert.equal((await call(scope, {}, 'history')).status, 403);
    assert.equal(recovery.length, 2);
    adult = true;
    const history = await call(scope, {}, 'history');
    assert.equal(history.status, 201);
    assert.equal(history.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await history.json(), {
      invitationId: 'fixture-invitation',
      events: [{ action: 'invitation.revoked', at: '2026-11-04T00:00:00.000Z' }],
    });
    assert.deepEqual(recovery[2], [f.identity.uid, 'fixture-workspace', 'fixture-invitation']);
    assert.equal((await call(scope, { 'X-Visionary-Account': 'other' }, 'membership')).status, 409);
    const membership = await call(scope, {}, 'membership');
    assert.equal(membership.status, 201);
    assert.equal(membership.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await membership.json(), { workspaceId: 'fixture-workspace', role: 'MEMBER' });
    assert.deepEqual(recovery[3], [f.identity.uid, 'fixture-workspace', 'fixture-invitation']);
    f.revoke();
    assert.equal((await call({ token })).status, 401);
    assert.equal(accepted.length, 1);
  } finally { await app.close(); }
});
