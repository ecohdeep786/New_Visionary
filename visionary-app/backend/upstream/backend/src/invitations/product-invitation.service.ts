import { ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { admissionReviewers } from '../admission/admission.contract';
import { StudentAdmissionService } from '../admission/student-admission.service';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { assertSyntheticUrl, quoteIdentifier } from '../data/migration-identities';
import { organizationAdministratorProfile } from '../organization/organization.contract';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { FirestorePrivacyStore } from '../privacycore/firestore-privacy-store';
import { PrivacyCoreService } from '../privacycore/privacy-core-service';
import { PostgresInvitationStore } from './invitation-store';
import { assertId, invitationEmail, InvitationPolicyError } from './invitation-types';
import { assertInstitutionReviewer, connectedInstitutionInvitations } from './institution-approval';
import { InvitationService } from './invitation.service';

function authorityList(config: ConfigService, key: string) {
  const list = config.get<string>(key)?.split(',') ?? [];
  if (list.length > 20 || list.some(uid => !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || /^__.*__$/.test(uid))) {
    throw new ServiceUnavailableException('Institution invitation authority is unavailable.');
  }
  return list;
}

export function institutionReviewers(config: ConfigService) {
  return new Set(authorityList(config, 'DATA_INSTITUTION_REVIEWER_UIDS'));
}

export function invitationPrivacy(config: ConfigService, accounts: FirebaseProductService) {
  return new PrivacyCoreService(new FirestorePrivacyStore(accounts.getDatabase(),
    config.get<string>('DATA_PRIVACY_CONTROL_NAMESPACE') || ''), {
    trustedApprovers: authorityList(config, 'DATA_PRIVACY_APPROVER_UIDS'),
  });
}

@Injectable()
export class ProductInvitationService implements OnModuleDestroy {
  private client?: PrismaClient;
  private runtime?: { store: PostgresInvitationStore; invitations: InvitationService; privacy: PrivacyCoreService; reviewers: ReadonlySet<string> };
  constructor(private readonly accounts: FirebaseProductService, private readonly config: ConfigService,
    private readonly workspace: WorkspaceRuntimeConnection, private readonly ageReview: StudentAdmissionService) {}

  private syntheticFixture() {
    return this.config.get('NODE_ENV') === 'development' &&
      this.config.get('FIREBASE_PROJECT_KIND') === 'emulator' &&
      this.config.get('DATA_WORKSPACE_DATABASE_MODE') === 'synthetic' &&
      this.config.get('DATA_INSTITUTION_INVITATIONS_ENABLED') === 'true';
  }

  private enabled() { return connectedInstitutionInvitations(this.config) || this.syntheticFixture(); }

  private syntheticConnection() {
    const role = this.config.get<string>('DATA_WORKSPACE_RUNTIME_ROLE') || '';
    const schema = this.config.get<string>('DATA_WORKSPACE_SCHEMA') || '';
    quoteIdentifier(role);
    quoteIdentifier(schema);
    const url = assertSyntheticUrl(this.config.get<string>('DATA_WORKSPACE_RUNTIME_URL') || '');
    for (const [key, max] of [['connection_limit', 3], ['pool_timeout', 15], ['connect_timeout', 15]] as const) {
      const value = Number(url.searchParams.get(key));
      if (!Number.isInteger(value) || value < 1 || value > max) throw Error('Unbounded SQL pool');
    }
    if (url.hash || decodeURIComponent(url.username) !== role || url.searchParams.get('schema') !== schema) throw Error('SQL target mismatch');
    this.client = new PrismaClient({ datasources: { db: { url: String(url) } } });
    return { client: this.client, identity: { role, schema, database: url.pathname.slice(1) } };
  }

  private settings() {
    if (!this.enabled()) {
      throw new ServiceUnavailableException('Institution invitations are unavailable.');
    }
    if (this.runtime) return this.runtime;
    try {
      const connected = connectedInstitutionInvitations(this.config);
      const reviewerSet = institutionReviewers(this.config);
      const privacy = invitationPrivacy(this.config, this.accounts);
      const ageReviewers = connected ? admissionReviewers(this.config) : undefined;
      const { client, identity } = connected ? this.workspace.connect() : this.syntheticConnection();
      const store = new PostgresInvitationStore(client, identity, reviewerSet, ageReviewers, async uid => {
        if (this.config.get('DATA_ORGANIZATION_ENABLED') !== 'true') return null;
        const profile = await this.accounts.me(uid).catch(() => null);
        if (profile?.id !== uid) return null;
        return organizationAdministratorProfile(profile.identity);
      });
      return this.runtime = { store, invitations: new InvitationService(store), privacy, reviewers: reviewerSet };
    } catch {
      throw new ServiceUnavailableException('Institution invitation configuration is unavailable.');
    }
  }

  private async admission(privacy: PrivacyCoreService, uid: string) {
    const record = await privacy.admission(uid).catch(() => {
      throw new ServiceUnavailableException('The invitation privacy policy is unavailable.');
    });
    if (!record.allowed || record.state !== 'adult_current_boundary') {
      throw new ForbiddenException('Current adult admission is required.');
    }
    if (connectedInstitutionInvitations(this.config)) {
      const age = await this.ageReview.inspect(uid);
      if (age.status !== 'admitted' || age.classification !== 'adult') {
        throw new ForbiddenException('Current adult age verification is required.');
      }
    }
  }

  async issue(uid: string, workspaceId: string, input: unknown) {
    const { invitations, privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-issue', uid, 10);
    await this.admission(privacy, uid);
    return invitations.invite(uid, workspaceId, input);
  }

  private async adultVerification(uid: string) {
    const age = await this.ageReview.inspect(uid).catch(error => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    return age?.status === 'admitted' && age.classification === 'adult' ? age : null;
  }

  async workspaceFeatures(uid: string) {
    const unavailable = { accept_invitation: false };
    if (!this.enabled()) return unavailable;
    const { privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-availability', uid, 30);
    if (!connectedInstitutionInvitations(this.config)) {
      try {
        await this.admission(privacy, uid);
        await this.accounts.currentVerifiedInvitationRecipient(uid);
        return { accept_invitation: true };
      } catch (error) {
        if (error instanceof ForbiddenException || error instanceof UnauthorizedException) return unavailable;
        throw error;
      }
    }
    const review = await privacy.invitationPolicyReview(uid).catch(() => {
      throw new ServiceUnavailableException('The invitation privacy policy is unavailable.');
    });
    if (review.state === 'unavailable') return unavailable;
    if (!await this.adultVerification(uid)) return { ...unavailable, invitation_review: { state: 'age_review_required' } as const };
    if (review.state === 'policy_review_required') return { ...unavailable, invitation_review: review };
    try { await this.accounts.currentVerifiedInvitationRecipient(uid); }
    catch (error) {
      if (error instanceof UnauthorizedException) return { ...unavailable, invitation_review: { ...review, state: 'verify_email' } as const };
      throw error;
    }
    return { accept_invitation: true, invitation_review: review };
  }

  async acknowledgePolicy(uid: string, sessionVersion: number, input: Parameters<PrivacyCoreService['acknowledgeInvitationPolicy']>[1]) {
    if (!connectedInstitutionInvitations(this.config)) throw new ServiceUnavailableException('Invitation policy review is unavailable.');
    const { privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-policy', uid, 10);
    const verification = await this.adultVerification(uid);
    if (!verification) throw new ForbiddenException('Current adult age verification is required.');
    const { payloadDigest: _payloadDigest, ...receipt } = await privacy.acknowledgeInvitationPolicy(uid, input, {
      sessionVersion, ageVerificationExpiresAt: verification.expiresAt,
    });
    return receipt;
  }

  async accept(uid: string, token: unknown) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new InvitationPolicyError('invalid_command');
    const { invitations, privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-accept', uid, 10);
    await this.admission(privacy, uid);
    const { verifiedEmail } = await this.accounts.currentVerifiedInvitationRecipient(uid);
    const result = await invitations.accept(uid, token, verifiedEmail);
    return { invitationId: result.id, workspaceId: result.workspaceId, role: result.membershipRole, replay: result.replay };
  }

  async activePage(uid: string, workspaceId: unknown, after: unknown) {
    assertId(workspaceId);
    let cursor: string | null = null;
    if (after !== undefined) {
      assertId(after);
      cursor = after;
    }
    const { store, privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-list', uid, 30);
    await this.admission(privacy, uid);
    return { version: 1, uid, workspaceId, after: cursor,
      ...await store.activePage(uid, workspaceId, cursor) };
  }

  async pending(uid: string, workspaceId: unknown, email: unknown) {
    assertId(workspaceId);
    const recipient = invitationEmail(email);
    const { store, privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-pending', uid, 10);
    await this.admission(privacy, uid);
    return store.pending(uid, workspaceId, recipient);
  }

  async revokeInvitation(uid: string, workspaceId: unknown, invitationId: unknown) {
    assertId(workspaceId);
    assertId(invitationId);
    const { store } = this.settings();
    await this.accounts.rateLimit('institution-invite-revoke', uid, 10);
    const result = await store.revoke(uid, invitationId, new Date(), workspaceId);
    return { invitationId: result.id, status: result.status, revokedAt: result.revokedAt };
  }

  async membership(uid: string, workspaceId: unknown, invitationId: unknown) {
    assertId(workspaceId);
    assertId(invitationId);
    const { store, privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-membership', uid, 10);
    await this.admission(privacy, uid);
    return store.acceptedMembership(uid, workspaceId, invitationId);
  }

  async history(uid: string, workspaceId: unknown, invitationId: unknown) {
    assertId(workspaceId);
    assertId(invitationId);
    const { store, privacy } = this.settings();
    await this.accounts.rateLimit('institution-invite-history', uid, 10);
    await this.admission(privacy, uid);
    const rows = await store.track(uid, workspaceId, invitationId);
    return { invitationId, events: rows.map(({ action, at }) => ({ action, at })) };
  }

  async approve(reviewerUid: string, input: { workspaceId: string; administratorUid: string; evidenceRef: string; expiresAt: Date }) {
    const { store, privacy, reviewers } = this.settings();
    assertInstitutionReviewer(reviewerUid, reviewers);
    await this.accounts.rateLimit('institution-approval', reviewerUid, 10);
    await this.admission(privacy, reviewerUid);
    await this.admission(privacy, input.administratorUid);
    return store.approveInstitution({ ...input, reviewerUid });
  }

  async revokeApproval(reviewerUid: string, workspaceId: string, approvalId: string) {
    const { store } = this.settings();
    await this.accounts.rateLimit('institution-approval-revoke', reviewerUid, 10);
    return store.revokeInstitution(reviewerUid, workspaceId, approvalId);
  }

  async onModuleDestroy() { await this.client?.$disconnect(); }
}
