import { Injectable, OnModuleDestroy, UnauthorizedException, ServiceUnavailableException, BadRequestException, HttpException, ConflictException, Optional } from '@nestjs/common';
import { nextReply, replyWindow } from '../../guide/agent-budget';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { getFirestore, Firestore, Timestamp } from 'firebase-admin/firestore';
import { pairedIdentity } from '../firebase/paired-identity';
import { FirebaseAdminService } from '../firebase/firebase-admin.service';
import { accountPhoto, accountPhotoLimit, accountPhotoPattern, onboardingProfile, publicProfile } from './profile';
import { displayNameChanged, displayNameCommand, displayNameDraftView, type DisplayNameDraft } from './display-name-draft';
import { draftProjection, onboardingChanged, onboardingDraftCommand, onboardingFinishRevision, StoredOnboardingDraft } from './onboarding-draft';
import { freeBillingAccount } from '../../billing/billing-account';
import { ACCOUNT_STORAGE_VERSION, LEGACY_BILLING_ACCOUNTS, billingDocument, deviceDocument, deviceRecord, eventDocument, identitySnapshot } from './account-storage';
import { accountDirectory, directoryDocument, directoryNeedsUpdate } from './account-directory';
import { admitProductIdentity } from './identity-admission';
import { connectedInstitutionInvitations } from '../../invitations/institution-approval';
import { organizationExportsEnabled } from '../../organization/organization-export.contract';
import { guardianReviewers } from '../../guardian/guardian.contract';
import { admissionCaseOf, admissionRequired, admissionUnavailable, caseUnavailable, type AdmissionPurpose } from '../../admission/admission.contract';
import { StudentAdmissionService } from '../../admission/student-admission.service';
import type { VerifiedStudentDraft } from '../../workspaces/provision-types';
import { SESSION_ABSOLUTE_MS as ABSOLUTE_MS, accountSessionPolicy, sessionVersion, sessionIsLive, globalLogoutEnabled } from './session-policy';

// Durable device sign-in, bounded by Firebase's maximum session-cookie lifetime.
// Passwords/SDK refresh tokens are never used as a browser-side login cache.
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const invalidAuth = new Set(['auth/argument-error', 'auth/invalid-argument', 'auth/invalid-id-token', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-session-cookie', 'auth/session-cookie-expired', 'auth/session-cookie-revoked', 'auth/user-disabled', 'auth/user-not-found']);
const requiresAdmission = (data: Record<string, any>) =>
  data.admissionCase?.purpose === 'learner' || data.profile?.age_band === 'minor';
type AdmissionState = Awaited<ReturnType<StudentAdmissionService['inspect']>>;
function admittedProfile(data: Record<string, any>, state?: { status: string; classification: string | null }) {
  const identity = data.onboarding?.status === 'complete' ? data.profile?.identity : data.onboarding?.draft?.value?.data?.identity;
  return state?.status === 'admitted' && (state.classification === 'adult' || identity === 'student');
}
function displayNameFields(account: Record<string, any>, name: string) {
  const full_name = name.trim();
  return { full_name, profile: { ...account.profile, full_name },
    displayNameRevision: (account.displayNameRevision ?? 0) + (full_name === (account.full_name || '') ? 0 : 1) };
}
const assertAccountUid = (uid: unknown) => {
  if (typeof uid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || /^__.*__$/.test(uid)) throw new UnauthorizedException('This identity needs a supported account identifier.');
};

@Injectable()
export class FirebaseProductService implements OnModuleDestroy {
  private firestore?: Firestore;
  private databaseIdentity?: Promise<void>;
  private identityValidUntil = 0;
  constructor(private readonly admin: FirebaseAdminService, private readonly config: ConfigService,
    @Optional() private readonly admission?: StudentAdmissionService) {}
  signInMethods() {
    return { email: true, google: true, phone: this.config.get('AUTH_PHONE_SIGNIN_ENABLED') === 'true' };
  }
  private profile(uid: string, data: Record<string, any>) {
    let reviewer = false;
    try { reviewer = this.admission?.isReviewer(uid) === true; }
    catch { /* An unavailable review configuration grants no reviewer controls. */ }
    const draft = data.onboarding?.status !== 'complete' && data.onboarding?.draft;
    return { ...publicProfile(uid, data), ...(draft ? { onboarding_draft: draftProjection(draft) } : {}),
      ...(data.onboarding?.status === 'complete' ? { display_name_revision: data.displayNameRevision ?? 0,
        display_name_draft: displayNameDraftView(data.displayNameDraft) } : {}),
      auth_features: { global_sign_out: globalLogoutEnabled(this.config.get('AUTH_GLOBAL_LOGOUT_ENABLED')) },
      account_features: {
        admission: this.admission?.enabled() === true,
        admission_review: reviewer,
        institution_invitations: connectedInstitutionInvitations(this.config),
        guardian: this.config.get('DATA_GUARDIAN_ENABLED') === 'true',
        guardian_review: this.config.get('DATA_GUARDIAN_ENABLED') === 'true' && guardianReviewers(this.config).has(uid),
        classroom_study_transfer: this.config.get('DATA_CLASSROOM_ENABLED') === 'true' &&
          this.config.get('DATA_LOCAL_MIGRATION_ENABLED') === 'true',
        stage_profile_transfer: this.config.get('DATA_LOCAL_MIGRATION_ENABLED') === 'true',
        mentor_history_transfer: this.config.get('DATA_LOCAL_MIGRATION_ENABLED') === 'true',
        curriculum_draft_transfer: this.config.get('DATA_LOCAL_MIGRATION_ENABLED') === 'true',
        workspace_settings: this.config.get('DATA_WORKSPACE_SETTINGS_ENABLED') === 'true',
        notifications: this.config.get('DATA_NOTIFICATIONS_ENABLED') === 'true',
        support_cases: this.config.get('DATA_SUPPORT_CASES_ENABLED') === 'true',
        organization: this.config.get('DATA_ORGANIZATION_ENABLED') === 'true',
        organization_notifications: this.config.get('DATA_ORGANIZATION_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_NOTIFICATIONS_ENABLED') === 'true',
        organization_cohorts: this.config.get('DATA_ORGANIZATION_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') === 'true',
        organization_curriculum: this.config.get('DATA_ORGANIZATION_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') === 'true',
        organization_analytics: this.config.get('DATA_ORGANIZATION_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_COHORTS_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_ANALYTICS_ENABLED') === 'true',
        organization_report_exports: organizationExportsEnabled(this.config),
        organization_seat_requests: this.config.get('DATA_ORGANIZATION_ENABLED') === 'true' &&
          this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') === 'true',
        privacy_exports: this.config.get('DATA_PRIVACY_EXPORTS_ENABLED') === 'true',
        privacy_deletions: this.config.get('DATA_PRIVACY_DELETION_REQUESTS_ENABLED') === 'true',
      } };
  }
  private async admittedSession(uid: string, data: Record<string, any>) {
    const declaredMinor = data.onboarding?.draft?.value?.data?.age_band === 'minor';
    if (!requiresAdmission(data) && !declaredMinor) return;
    if (!this.admission || data.onboarding?.status !== 'complete' || !admissionCaseOf(data.admissionCase)) throw admissionRequired();
    if (!admittedProfile(data, await this.admission.require(uid))) throw admissionRequired();
  }

  private async accountProfile(uid: string, data: Record<string, any>) {
    const profile = this.profile(uid, data);
    const record = admissionCaseOf(data.admissionCase);
    const required = requiresAdmission(data);
    if (!required && !record) return profile;
    let state: AdmissionState | undefined;
    if (this.admission?.enabled() && record) {
      try { state = await this.admission.inspect(uid); }
      catch { /* Keep account verification reachable during outages. */ }
    }
    const allowed = required && admittedProfile(data, state);
    return { ...profile, onboarding_complete: profile.onboarding_complete && (!required || allowed),
      ...(required && !allowed && { onboarding_draft: undefined }),
      ...(allowed && { age_band: state.classification }), admission: {
        reference: record?.reference ?? null, purpose: record?.purpose ?? 'learner',
        status: state?.status ?? 'unavailable', classification: state?.classification ?? null,
        linkState: state?.linkState ?? null, completedSetup: profile.onboarding_complete,
      },
    };
  }

  private db() {
    const kind = this.config.get('FIREBASE_PROJECT_KIND') || 'production';
    const emulator = process.env.FIRESTORE_EMULATOR_HOST;
    if (emulator && kind !== 'emulator') throw new ServiceUnavailableException('Live authentication cannot use a Firestore emulator.');
    if (kind === 'emulator') {
      const match = /^(?:localhost|127\.0\.0\.1|\[::1\]):(\d{1,5})$/.exec(emulator || '');
      if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) throw new ServiceUnavailableException('Firestore emulator mode requires an explicit loopback host; live fallback is prohibited.');
    }
    return this.firestore ||= pairedIdentity(this.config)?.firestore ??
      getFirestore(this.admin.getAuth().app, this.config.get<string>('FIRESTORE_DATABASE_ID') || '(default)');
  }
  private async database<T>(operation: () => Promise<T>): Promise<T> {
    try { await this.confirmDatabaseIdentity(); return await operation(); }
    catch (error) { if (error instanceof HttpException) throw error; throw new ServiceUnavailableException('Account storage is unavailable. Retry without changing your setup.'); }
  }
  // A cold Firestore channel starts credential discovery in the background.
  // Verify the workload identity first so a missing credential is returned as
  // an unavailable dependency and the HTTP process can continue serving.
  async confirmDatabaseIdentity() {
    if (this.config.get('NODE_ENV') !== 'production' && !['staging', 'production'].includes(this.config.get('FIREBASE_PROJECT_KIND'))) return;
    if (Date.now() < this.identityValidUntil) return;
    if (!this.databaseIdentity) {
      const credential = this.admin.getAuth().app.options.credential;
      if (!credential) throw new ServiceUnavailableException('Account storage is unavailable.');
      this.databaseIdentity = credential.getAccessToken().then(token => {
        if (!token.access_token || !Number.isFinite(token.expires_in) || token.expires_in <= 0) throw Error();
        this.identityValidUntil = Date.now() + Math.max(0, Math.min(300, token.expires_in - 30)) * 1000;
      }).catch(() => { throw new ServiceUnavailableException('Account storage is unavailable.'); })
        .finally(() => { this.databaseIdentity = undefined; });
    }
    await this.databaseIdentity;
  }
  getDatabase() { return this.db(); }
  private async verified(operation: () => Promise<any>) {
    try { return await operation(); }
    catch (error) { if (invalidAuth.has(error?.code)) throw new UnauthorizedException('Sign in again.'); throw new ServiceUnavailableException('Identity verification is unavailable. Please retry.'); }
  }
  async rateLimit(scope: string, subject: string, limit: number) {
    const secret = this.config.get<string>('AUTH_RATE_LIMIT_KEY');
    if (!secret || secret.length < 32) throw new ServiceUnavailableException('Authentication rate limiting is not configured.');
    const now = Date.now(), minute = Math.floor(now / 60000);
    const key = createHmac('sha256', secret).update(`${scope}:${subject}:${minute}`).digest('hex');
    await this.database(async () => {
      const ref = this.db().collection('visionary_auth_limits').doc(key);
      await this.db().runTransaction(async tx => {
        const current = await tx.get(ref), count = current.data()?.count || 0;
        if (count >= limit) throw new HttpException('Too many authentication requests. Wait a minute and retry.', 429);
        tx.set(ref, { count: count + 1, expiresAt: Timestamp.fromMillis((minute + 2) * 60000) });
      });
    });
  }
  // One atomic counter per account and UTC day, shared across workspaces,
  // devices and input modes. Never store prompts, credentials or raw UIDs.
  async reserveAgentReply(uid: string, tier: 'free' | 'paid') {
    const secret = this.config.get<string>('AUTH_RATE_LIMIT_KEY');
    if (!secret || secret.length < 32) throw new ServiceUnavailableException('Reply limits are unavailable.');
    return this.database(async () => {
      const db = this.db();
      return db.runTransaction(async tx => {
        const now = Date.now();
        const { day, expiresAt } = replyWindow(now);
        const key = createHmac('sha256', secret).update(['student-replies', uid, day].join(':')).digest('hex');
        const ref = db.collection('visionary_auth_limits').doc(key);
        const current = await tx.get(ref);
        const result = nextReply(now, tier, current.data());
        if (result.allowed) tx.set(ref, { ...result.counter, expiresAt: Timestamp.fromMillis(expiresAt) });
        return result;
      });
    });
  }
  async signIn(idToken: unknown, metadata: { ip: string; userAgent: string }, previous?: { cookie: string; device: string }) {
    if (typeof idToken !== 'string' || idToken.length > 12000) throw new BadRequestException('An identity token is required.');
    const identity = await this.verified(() => this.admin.getAuth().verifyIdToken(idToken, true));
    assertAccountUid(identity.uid);
    const now = Date.now();
    if (!Number.isSafeInteger(identity.auth_time) || identity.auth_time < 1 || now / 1000 - identity.auth_time > 300 || identity.auth_time > Math.floor(now / 1000)) throw new UnauthorizedException('Wait a moment, then sign in again before starting a session.');
    // Unverified identities cannot create a product profile or a product session.
    admitProductIdentity(identity, this.signInMethods().phone);
    // Phone verification does not establish ownership of a linked email.
    // Email-addressed grants consume only this verified canonical authority.
    const trustedEmail = identity.email_verified === true && typeof identity.email === 'string' ? identity.email : '';
    // Old signed tokens must not consume a newly authenticated device's budget.
    // The commit transaction repeats this check to close concurrent sign-out.
    const admissionPolicy = await this.database(async () => accountSessionPolicy((await this.db().collection('visionary_accounts').doc(identity.uid).get()).data()));
    if (admissionPolicy.cutoff && identity.auth_time <= admissionPolicy.cutoff) throw new UnauthorizedException('Your devices were signed out. Wait a moment, then sign in again.');
    await this.rateLimit('session-uid', identity.uid, 10);
    const cookie = await this.verified(() => this.admin.getAuth().createSessionCookie(idToken, { expiresIn: ABSOLUTE_MS }));
    const device = randomBytes(32).toString('hex'), sessionId = digest(device);
    const accountData = await this.database(async () => {
      const db = this.db(), account = db.collection('visionary_accounts').doc(identity.uid), session = db.collection('visionary_auth_sessions').doc(sessionId);
      return db.runTransaction(async tx => {
        const snapshot = await tx.get(account);
        const directoryRef = directoryDocument(db, identity.uid), directory = await tx.get(directoryRef);
        let updateDirectory: boolean;
        try { updateDirectory = directoryNeedsUpdate(identity.uid, directory.data()); }
        catch { throw new ConflictException('Your account structure needs recovery. Your saved records are retained.'); }
        if (snapshot.data()?.uid && snapshot.data().uid !== identity.uid) throw new ConflictException('Your account identity needs recovery.');
        const billingRef = billingDocument(db, identity.uid), billing = await tx.get(billingRef);
        const legacy = !billing.exists ? await tx.get(db.collection(LEGACY_BILLING_ACCOUNTS).doc(identity.uid)) : null;
        const oldRef = previous && /^[a-f0-9]{64}$/.test(previous.device || '') ? db.collection('visionary_auth_sessions').doc(digest(previous.device)) : null;
        const old = oldRef ? (await tx.get(oldRef)).data() : null;
        const oldDevice = old?.uid === identity.uid ? (await tx.get(deviceDocument(db, identity.uid, digest(previous.device)))).data() : null;
        if (legacy?.exists || snapshot.data()?.storageMigration?.status === 'copying') throw new ServiceUnavailableException('Your account storage upgrade must finish before sign-in. Your saved details are retained.');
        const data = snapshot.exists ? snapshot.data() : { email: trustedEmail, full_name: identity.name || '', onboarding: { status: 'pending' }, version: 0, createdAt: Timestamp.fromMillis(now) };
        const policy = accountSessionPolicy(data);
        // Firebase auth_time has second precision. A sign-in in the same second
        // must be repeated after that second; refreshing an old token is not login.
        if (policy.cutoff && identity.auth_time <= policy.cutoff) throw new UnauthorizedException('Your devices were signed out. Wait a moment, then sign in again.');
        const refreshed = { ...data, uid: identity.uid, storageVersion: ACCOUNT_STORAGE_VERSION, identity: { ...data.identity, ...identitySnapshot(identity.uid, identity, now) }, email: trustedEmail, lastSignInAt: Timestamp.fromMillis(now) };
        if (billing.data()?.uid && billing.data().uid !== identity.uid) throw new ConflictException('Your billing identity needs recovery. No account changes were saved.');
        if (!billing.exists) tx.create(billingRef, freeBillingAccount(identity.uid, now));
        else if (!billing.data().uid || !billing.data().basePlan) tx.set(billingRef, { ...billing.data(), uid: identity.uid, basePlan: 'start', schemaVersion: 1 });
        tx.set(account, refreshed);
        if (updateDirectory) tx.set(directoryRef, accountDirectory(identity.uid));
        if (old && old.uid === identity.uid && old.cookieHash === digest(previous.cookie || '') && !old.revokedAt) {
          const revoked = { ...old, revokedAt: Timestamp.fromMillis(now) };
          tx.update(oldRef, { revokedAt: revoked.revokedAt });
          tx.set(deviceDocument(db, identity.uid, digest(previous.device)), deviceRecord(identity.uid, digest(previous.device), revoked, oldDevice));
        }
        const sessionData = { uid: identity.uid, authSessionVersion: policy.version, cookieHash: digest(cookie), lastSeen: now, createdAt: Timestamp.fromMillis(now), expires: now + ABSOLUTE_MS, expiresAt: Timestamp.fromMillis(now + ABSOLUTE_MS), provider: identity.firebase?.sign_in_provider || 'unknown', ip: metadata.ip.slice(0, 64), userAgent: metadata.userAgent.slice(0, 512) };
        tx.create(session, sessionData);
        tx.create(deviceDocument(db, identity.uid, sessionId), deviceRecord(identity.uid, sessionId, sessionData));
        const event = db.collection('visionary_auth_events').doc();
        const eventData = { uid: identity.uid, sessionId, type: 'sign_in', firstAccountSignIn: !snapshot.exists, provider: identity.firebase?.sign_in_provider || 'unknown',
          ip: metadata.ip.slice(0, 64), userAgent: metadata.userAgent.slice(0, 512), createdAt: Timestamp.fromMillis(now) };
        tx.create(event, eventData);
        tx.create(eventDocument(db, identity.uid, event.id.split('/').at(-1)), eventData);
        return refreshed;
      });
    });
    const profile = await this.accountProfile(identity.uid, accountData);
    return { cookie, device, profile, expiresIn: ABSOLUTE_MS };
  }
  async authenticate(cookie: string, device: string, touch = true, access: 'workspace' | 'account' = 'workspace') {
    if (!cookie || !/^[a-f0-9]{64}$/.test(device || '')) throw new UnauthorizedException('Sign in to continue.');
    const identity = await this.verified(() => this.admin.getAuth().verifySessionCookie(cookie, true));
    assertAccountUid(identity.uid);
    const sessionId = digest(device), now = Date.now();
    const session = await this.database(async () => {
      const ref = this.db().collection('visionary_auth_sessions').doc(sessionId);
      return this.db().runTransaction(async tx => {
        const snapshot = await tx.get(ref), data = snapshot.data();
        const account = await tx.get(this.db().collection('visionary_accounts').doc(identity.uid));
        const deviceRef = deviceDocument(this.db(), identity.uid, sessionId), savedDevice = touch ? (await tx.get(deviceRef)).data() : null;
        if (account.data()?.storageMigration?.status === 'copying') throw new ServiceUnavailableException('Your account storage upgrade is in progress.');
        const policy = accountSessionPolicy(account.data());
        if (!account.exists || !sessionIsLive(data, now) || data.uid !== identity.uid || data.cookieHash !== digest(cookie) || sessionVersion(data) !== policy.version) throw new UnauthorizedException('Your session ended. Sign in again.');
        if (touch) {
          tx.update(ref, { lastSeen: now });
          tx.set(deviceRef, deviceRecord(identity.uid, sessionId, { ...data, lastSeen: now }, savedDevice));
        }
        return { authSessionVersion: policy.version, account: account.data() };
      });
    });
    if (access === 'workspace') await this.admittedSession(identity.uid, session.account);
    return { uid: identity.uid, sessionId, authSessionVersion: session.authSessionVersion, authenticatedAt: identity.auth_time as number };
  }
  currentVerifiedInvitationRecipient(uid: string) {
    return this.currentVerifiedAccountEmail(uid, 'Verify your current email before accepting an invitation.');
  }

  async currentVerifiedAccountEmail(uid: string, message = 'Verify your current email to continue.') {
    assertAccountUid(uid);
    // Session email claims are snapshots. Resolve the current address for the
    // same UID before reconciling email-addressed records.
    const identity = await this.verified(() => this.admin.getAuth().getUser(uid));
    if (identity?.uid !== uid || identity.disabled || identity.emailVerified !== true ||
        typeof identity.email !== 'string' || !identity.email) {
      throw new UnauthorizedException(message);
    }
    return { uid, verifiedEmail: identity.email };
  }

  async me(uid: string) {
    return this.database(async () => {
      const account = await this.db().collection('visionary_accounts').doc(uid).get();
      if (!account.exists) throw new ConflictException('Your account profile is missing. Sign in again to recover it.');
      return this.accountProfile(uid, account.data());
    });
  }
  async requestAdmission(uid: string, purpose: AdmissionPurpose, expectedSessionVersion: number) {
    if (!this.admission?.enabled()) throw admissionUnavailable();
    assertAccountUid(uid);
    const admission = this.admission;
    return this.database(async () => {
      const ref = this.db().collection('visionary_accounts').doc(uid);
      const allowed = (current: Record<string, any>) => {
        const record = admissionCaseOf(current.admissionCase);
        if (purpose === 'adult') {
          if (!connectedInstitutionInvitations(this.config) || current.onboarding?.status !== 'complete' ||
              current.profile?.age_band !== 'adult') throw admissionRequired();
          // The same independently verified age can be used for both journeys.
          return record;
        }
        if (record && record.purpose !== purpose && !(purpose === 'guardian' && record.purpose === 'adult')) {
          throw new ConflictException('This account already has a verification case.');
        }
        const draft = current.onboarding?.draft?.value?.data;
        if (purpose === 'learner' && !record && !(draft?.identity === 'student' && draft.age_band === 'minor')) throw admissionRequired();
        if (purpose === 'guardian' && (requiresAdmission(current) || draft?.age_band === 'minor')) throw admissionRequired();
        return record;
      };
      allowed(this.onboardingAccount((await ref.get()).data(), expectedSessionVersion));
      await admission.register(uid);
      const reference = 'admission_' + randomBytes(18).toString('base64url');
      return this.db().runTransaction(async tx => {
        const current = this.onboardingAccount((await tx.get(ref)).data(), expectedSessionVersion);
        const existing = allowed(current);
        if (existing) return existing;
        const record = { reference, purpose };
        tx.update(ref, { admissionCase: record });
        return record;
      });
    });
  }

  async admissionReferences(uids: readonly string[]) {
    if (!uids.length) return [];
    return this.database(async () => {
      const collection = this.db().collection('visionary_accounts');
      const documents = await this.db().getAll(...uids.map(uid => collection.doc(uid)));
      return documents.map(snapshot => {
        const data = snapshot.data(), record = admissionCaseOf(data?.admissionCase);
        return record?.purpose === 'learner' && data?.uid === snapshot.id ? record.reference : null;
      });
    });
  }

  async admissionSubject(reference: string) {
    return this.database(async () => {
      const matches = await this.db().collection('visionary_accounts').where('admissionCase.reference', '==', reference).limit(2).get();
      if (matches.size !== 1) throw caseUnavailable();
      const match = matches.docs[0], data = match.data();
      const record = admissionCaseOf(data.admissionCase);
      if (!record || record.reference !== reference || data.uid !== match.id || data.storageMigration?.status === 'copying') throw caseUnavailable();
      return { uid: match.id, purpose: record.purpose };
    });
  }

  async accountDetails(uid: string) {
    return this.database(async () => {
      const snapshot = await this.db().collection('visionary_accounts').doc(uid).get();
      if (!snapshot.exists) throw new ConflictException('Your account profile is missing.');
      const data = snapshot.data(), identity = data.identity || {}, onboarding = data.onboarding || {};
      if (data.uid && data.uid !== uid) throw new ConflictException('Your account identity needs recovery.');
      const iso = (value: any) => value?.toDate?.().toISOString() || null;
      return { profile: await this.accountProfile(uid, data),
        identity: { uid, email: data.email || '', emailVerified: typeof identity.emailVerified === 'boolean' ? identity.emailVerified : null,
          displayName: identity.displayName || null, phoneNumber: identity.phoneNumber || null, photoURL: identity.photoURL || null,
          provider: identity.provider || null, providerIds: identity.providerIds || [], createdAt: iso(data.createdAt), lastSignInAt: iso(data.lastSignInAt), lastVerifiedAt: iso(identity.lastVerifiedAt) },
        onboarding: { status: onboarding.status || 'pending', version: onboarding.version || null, completedAt: iso(onboarding.completedAt),
          introduction: { status: onboarding.introduction?.status || 'pending', completedAt: iso(onboarding.introduction?.completedAt) } } };
    });
  }
  private onboardingAccount(current: Record<string, any> | undefined, expectedSessionVersion?: number) {
    if (expectedSessionVersion !== undefined && accountSessionPolicy(current).version !== expectedSessionVersion) {
      throw new UnauthorizedException('Your session ended. Sign in again.');
    }
    if (!current) throw new ConflictException('Your account profile is missing. Sign in again.');
    if (current.storageMigration?.status === 'copying') throw new ServiceUnavailableException('Your account storage upgrade is in progress.');
    return current;
  }

  async saveOnboardingDraft(uid: string, input: unknown, expectedSessionVersion: number) {
    const command = onboardingDraftCommand(input);
    const { data, step } = command.value;
    const hold = data.age_band === 'minor' && ['about', 'identity'].includes(step) &&
      Object.keys(data).every(key => key === 'age_band' || key === 'identity');
    return this.database(async () => {
      const ref = this.db().collection('visionary_accounts').doc(uid);
      const before = this.onboardingAccount((await ref.get()).data(), expectedSessionVersion);
      const review = requiresAdmission(before);
      if (!hold && (review || data.age_band === 'minor')) {
        if (!review && data.age_band === 'minor') throw new BadRequestException('Save the age range while guardian verification is pending.');
        if (!this.admission || !data.age_band || data.identity !== 'student') throw admissionRequired();
        await this.admission.require(uid, String(data.age_band));
      }
      if (step === 'review') onboardingProfile(data, data.age_band === 'minor' ? 'minor' : 'adult');
      return this.db().runTransaction(async tx => {
        const current = this.onboardingAccount((await tx.get(ref)).data(), expectedSessionVersion);
        if (current.onboarding?.status === 'complete' || requiresAdmission(current) !== review) throw onboardingChanged();
        const saved: StoredOnboardingDraft | undefined = current.onboarding?.draft;
        if (saved?.lastCommand === command.commandId) {
          if (saved.fingerprint !== command.fingerprint) throw onboardingChanged();
          return { revision: saved.revision };
        }
        if ((saved?.revision ?? 0) !== command.expectedRevision) throw onboardingChanged();
        const draft = { revision: command.expectedRevision + 1, value: command.value,
          lastCommand: command.commandId, fingerprint: command.fingerprint };
        tx.set(ref, { ...current, onboarding: { ...current.onboarding, draft } });
        return { revision: draft.revision };
      });
    });
  }

  async completeOnboarding(uid: string, input: unknown, expectedSessionVersion?: number, provision?: (student?: VerifiedStudentDraft) => Promise<unknown>) {
    const revision = onboardingFinishRevision(input);
    const direct = revision === undefined ? onboardingProfile(input) : null;
    const reviewedProfile = (current: Record<string, any>, verifiedAge?: 'adult' | 'minor') => {
      const draft: StoredOnboardingDraft | undefined = current.onboarding?.draft;
      if (direct && !draft && !requiresAdmission(current)) return direct;
      if (!draft || draft.revision !== revision || draft.value.step !== 'review') throw onboardingChanged();
      if (requiresAdmission(current) && (verifiedAge !== draft.value.data.age_band || draft.value.data.identity !== 'student')) throw admissionRequired();
      return onboardingProfile(draft.value.data, verifiedAge ?? 'adult');
    };
    return this.database(async () => {
      const ref = this.db().collection('visionary_accounts').doc(uid);
      let verifiedAge: 'adult' | 'minor' | undefined;
      if (revision !== undefined) {
        const current = this.onboardingAccount((await ref.get()).data(), expectedSessionVersion);
        if (current.onboarding?.status === 'complete') return this.accountProfile(uid, current);
        const record = admissionCaseOf(current.admissionCase);
        if (requiresAdmission(current)) {
          if (!this.admission || !record) throw admissionRequired();
          verifiedAge = (await this.admission.require(uid)).classification;
        }
        reviewedProfile(current, verifiedAge);
        if (!provision) throw new ServiceUnavailableException('Workspace setup is temporarily unavailable.');
        await provision(verifiedAge === 'minor' && record ? { reference: record.reference, revision } : undefined);
        // SQL consent and Firestore onboarding use separate transactions. Check
        // consent again after the handoff and on every later product access.
        if (verifiedAge) await this.admission.require(uid, verifiedAge);
      }
      const account = await this.db().runTransaction(async tx => {
        const current = this.onboardingAccount((await tx.get(ref)).data(), expectedSessionVersion);
        if (current.onboarding?.status === 'complete') return current;
        const profile = reviewedProfile(current, verifiedAge);
        const updated = { ...current, profile, full_name: profile.full_name, version: (current.version || 0) + 1,
          onboarding: { status: 'complete', completedAt: Timestamp.now(), version: 2, introduction: { status: 'pending' } } };
        tx.set(ref, updated);
        return updated;
      });
      return this.accountProfile(uid, account);
    });
  }
  async saveDisplayNameEdit(uid: string, input: unknown, expectedSessionVersion: number) {
    const { commandId, expectedRevision, fingerprint, payload } = displayNameCommand(input);
    return this.database(async () => {
      const ref = this.db().collection('visionary_accounts').doc(uid);
      return this.db().runTransaction(async tx => {
        const current = (await tx.get(ref)).data();
        if (accountSessionPolicy(current).version !== expectedSessionVersion) throw new UnauthorizedException('Your session ended. Sign in again.');
        if (current?.onboarding?.status !== 'complete') throw new ConflictException('Complete setup before editing your profile.');
        const saved: DisplayNameDraft | undefined = current.displayNameDraft;
        if (saved?.lastCommand === commandId) {
          if (saved.fingerprint !== fingerprint) throw displayNameChanged();
          return this.profile(uid, current);
        }
        if ((saved?.revision ?? 0) !== expectedRevision) throw displayNameChanged();
        const nameRevision = current.displayNameRevision ?? 0;
        const updated: Record<string, any> = { ...current, version: (current.version || 0) + 1 };
        let value: DisplayNameDraft['value'] = null;
        if ('apply' in payload) {
          const selected = saved?.value;
          if (!selected || selected.baseRevision !== nameRevision || selected.name.trim().length === 0) throw displayNameChanged();
          Object.assign(updated, displayNameFields(current, selected.name));
        } else {
          value = payload.draft;
          if (value && value.baseRevision > nameRevision) throw displayNameChanged();
        }
        updated.displayNameDraft = { revision: expectedRevision + 1, value, lastCommand: commandId, fingerprint };
        tx.set(ref, updated);
        return this.profile(uid, updated);
      });
    });
  }
  async updateProfile(uid: string, input: any, expectedSessionVersion?: number) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['full_name', 'preferences', 'photo_url', 'expectedProfileName', 'expectedThemeColor'].includes(k))) throw new BadRequestException('Only the display name, profile photo and account accent may be edited here.');
    if (input.full_name !== undefined && (typeof input.full_name !== 'string' || !input.full_name.trim() || input.full_name.trim().length > 80)) throw new BadRequestException('Enter a name of 1 to 80 characters.');
    if (input.photo_url !== undefined && input.photo_url !== '' && (typeof input.photo_url !== 'string' ||
      input.photo_url.length > accountPhotoLimit || !accountPhotoPattern.test(input.photo_url))) {
      throw new BadRequestException('Choose a smaller JPG, PNG or WebP photo.');
    }
    const theme = input.preferences?.theme_color;
    if (input.preferences !== undefined && (!input.preferences || Object.keys(input.preferences).some(k => k !== 'theme_color') || !['blue', 'green', 'amber', 'red', 'purple', 'teal'].includes(theme))) throw new BadRequestException('Choose a supported account accent.');
    return this.database(async () => {
      const ref = this.db().collection('visionary_accounts').doc(uid);
      return this.db().runTransaction(async tx => {
        const snapshot = await tx.get(ref), current = snapshot.data();
        if (expectedSessionVersion !== undefined && accountSessionPolicy(current).version !== expectedSessionVersion) throw new UnauthorizedException('Your session ended. Sign in again.');
        if (!current) throw new ConflictException('Your account profile is missing.');
        if (input.expectedProfileName !== undefined && (current.full_name || '') !== input.expectedProfileName) throw new ConflictException('Your display name changed. Load the saved name and retry.');
        if (input.expectedThemeColor !== undefined && (current.preferences?.theme_color || 'blue') !== input.expectedThemeColor) throw new ConflictException('Your account accent changed. Load the saved color and retry.');
        const updated: Record<string, any> = { ...current, version: (current.version || 0) + 1 };
        if (input.full_name !== undefined) Object.assign(updated, displayNameFields(current, input.full_name));
        if (theme) updated.preferences = { ...current.preferences, theme_color: theme };
        if (input.photo_url !== undefined) updated.photo_url = accountPhoto(input.photo_url);
        tx.set(ref, updated); return this.profile(uid, updated);
      });
    });
  }
  async completeIntroduction(uid: string, input: unknown, expectedSessionVersion?: number) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) throw new BadRequestException('Send an empty introduction acknowledgement.');
    return this.database(async () => {
      const ref = this.db().collection('visionary_accounts').doc(uid);
      return this.db().runTransaction(async tx => {
        const snapshot = await tx.get(ref), current = snapshot.data();
        if (expectedSessionVersion !== undefined && accountSessionPolicy(current).version !== expectedSessionVersion) throw new UnauthorizedException('Your session ended. Sign in again.');
        if (!current || current.onboarding?.status !== 'complete') throw new ConflictException('Finish account setup before acknowledging the introduction.');
        if (current.onboarding?.introduction?.status !== 'pending') return this.profile(uid, current);
        const updated = { ...current, version: (current.version || 0) + 1,
          onboarding: { ...current.onboarding, introduction: { status: 'complete', completedAt: Timestamp.now() } } };
        tx.set(ref, updated); return this.profile(uid, updated);
      });
    });
  }
  async logoutAll(cookie: string, device: string, expectedUid: string, metadata: { ip: string; userAgent: string }) {
    // Roll out admission compatibility before permitting durable revocations.
    // Disabling the action never disables epoch/cutoff enforcement.
    if (!globalLogoutEnabled(this.config.get('AUTH_GLOBAL_LOGOUT_ENABLED'))) throw new ServiceUnavailableException('Sign out on all devices is temporarily unavailable. Please try again later.');
    if (!cookie || !/^[a-f0-9]{64}$/.test(device || '')) throw new UnauthorizedException('Sign in to continue.');
    const identity = await this.verified(() => this.admin.getAuth().verifySessionCookie(cookie, true));
    assertAccountUid(identity.uid);
    if (expectedUid !== identity.uid) throw new ConflictException('The signed-in account changed. Reload before signing out.');
    await this.database(async () => {
      const saved = (await this.db().collection('visionary_auth_sessions').doc(digest(device)).get()).data();
      if (!saved || saved.uid !== identity.uid || saved.cookieHash !== digest(cookie)) throw new UnauthorizedException('Sign in again.');
    });
    // Retired devices cannot exhaust a fresh device's sign-out budget.
    await this.rateLimit('logout-all-session', `${identity.uid}:${digest(device)}`, 5);
    await this.database(async () => {
      const db = this.db(), id = digest(device), accountRef = db.collection('visionary_accounts').doc(identity.uid);
      const sessionRef = db.collection('visionary_auth_sessions').doc(id), deviceRef = deviceDocument(db, identity.uid, id);
      await db.runTransaction(async tx => {
        const account = await tx.get(accountRef), session = (await tx.get(sessionRef)).data(), savedDevice = (await tx.get(deviceRef)).data();
        const policy = accountSessionPolicy(account.data()), now = Date.now();
        if (!account.exists || !session || session.uid !== identity.uid || session.cookieHash !== digest(cookie)) throw new UnauthorizedException('Sign in again.');
        // Lost-response retries only acknowledge this session's prior operation.
        // They must never revoke a later sign-in with a newer epoch.
        if (session.revokedAt && Number.isSafeInteger(session.globalSignOutVersion) && session.globalSignOutVersion > 0 && session.globalSignOutVersion <= policy.version) return;
        if (!sessionIsLive(session, now) || sessionVersion(session) !== policy.version || policy.version >= Number.MAX_SAFE_INTEGER) throw new UnauthorizedException('Your session ended. Sign in again.');
        const nextVersion = policy.version + 1, revokedAt = Timestamp.fromMillis(now);
        tx.update(accountRef, { authSessionVersion: nextVersion, lastGlobalSignOutSecond: Math.max(policy.cutoff, Math.floor(now / 1000)) });
        const revoked = { ...session, revokedAt, globalSignOutVersion: nextVersion };
        tx.update(sessionRef, { revokedAt, globalSignOutVersion: nextVersion });
        tx.set(deviceRef, deviceRecord(identity.uid, id, revoked, savedDevice));
        const event = db.collection('visionary_auth_events').doc();
        const data = { uid: identity.uid, sessionId: id, type: 'sign_out_all', ip: metadata.ip.slice(0, 64), userAgent: metadata.userAgent.slice(0, 512), createdAt: revokedAt };
        tx.create(event, data); tx.create(eventDocument(db, identity.uid, event.id.split('/').at(-1)), data);
      });
    });
  }
  async logout(device: string, expectedUid?: string, cookie?: string, metadata?: { ip: string; userAgent: string }) {
    if (!/^[a-f0-9]{64}$/.test(device || '')) return;
    await this.database(async () => {
      const ref = this.db().collection('visionary_auth_sessions').doc(digest(device));
      await this.db().runTransaction(async tx => {
        const snapshot = await tx.get(ref);
        if (snapshot.exists && (expectedUid ? snapshot.data().uid !== expectedUid : !cookie || snapshot.data().cookieHash !== digest(cookie))) throw new ConflictException('The signed-in account changed. Reload before signing out.');
        if (snapshot.exists && !snapshot.data().revokedAt) {
          const savedDevice = (await tx.get(deviceDocument(this.db(), snapshot.data().uid, digest(device)))).data();
          const revoked: any = { ...snapshot.data(), revokedAt: Timestamp.now() };
          tx.update(ref, { revokedAt: revoked.revokedAt });
          tx.set(deviceDocument(this.db(), revoked.uid, digest(device)), deviceRecord(revoked.uid, digest(device), revoked, savedDevice));
          if (metadata) {
            const event = this.db().collection('visionary_auth_events').doc();
            const data = { uid: revoked.uid, sessionId: digest(device), type: 'sign_out', ip: metadata.ip.slice(0, 64), userAgent: metadata.userAgent.slice(0, 512), createdAt: revoked.revokedAt };
            tx.create(event, data); tx.create(eventDocument(this.db(), revoked.uid, event.id.split('/').at(-1)), data);
          }
        }
      });
    });
  }
  async onModuleDestroy() { if (this.firestore) await this.firestore.terminate(); }
}
