import { randomUUID } from 'node:crypto';
// AI-03 (KAN-85) — private service identity: server-issued grants bound to
// audience/expiry/run; browser claims are never authority.
//
// Core responsibilities (server-owned; fail closed):
//   1. issueGrant: mint a private service grant server-side — subject, audience,
//      optional run binding, explicit scopes, absolute expiry. No HMAC is
//      handed to any client; the grant lives in the owning store.
//   2. authorizeWithGrant: validate the three bindings (audience, expiry, run)
//      plus the required scope; return an AuthorizedContext that carries NO
//      secret material.
//   3. authorizeClaim: a browser-supplied claim is REJECTED explicitly — the
//      browser is never the authority (imported HMAC/browser-claim trust is
//      replaced by server-issued identity).
//   4. revokeGrant: immediate revocation; the grant fails closed from that
//      moment; only the owning actor may revoke.
import type {
  AuthorizedContext,
  BrowserClaim,
  IdentityError as IdentityErrorType,
  IdentityOwner,
  ServiceGrant,
} from './service-identity-types';
import { IdentityError } from './service-identity-types';
import type { ServiceIdentityStore } from './service-identity-lookups';

function checkedOwner(owner: IdentityOwner): IdentityOwner {
  if (typeof owner?.uid !== 'string' || !owner.uid.trim() ||
      typeof owner.workspaceId !== 'string' || !owner.workspaceId.trim()) throw new IdentityError('not_owner');
  return { uid: owner.uid, workspaceId: owner.workspaceId };
}

export class ServiceIdentityService {
  constructor(
    private readonly store: ServiceIdentityStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Issue a private service grant (server-side; bound to audience/expiry/run). */
  async issueGrant(input: {
    owner: IdentityOwner;
    subject: string;
    audience: string;
    runId: string | null;
    scopes: readonly string[];
    ttlSeconds: number;
  }): Promise<ServiceGrant> {
    const issuedAt = this.now();
    const expiresAt = new Date(issuedAt.getTime() + input.ttlSeconds * 1000);
    if (!Number.isFinite(input.ttlSeconds) || !Number.isFinite(expiresAt.getTime()) ||
        expiresAt.getTime() <= issuedAt.getTime()) throw new IdentityError('grant_expired');
    const grant: ServiceGrant = {
      grantId: `gnt_${randomUUID()}`,
      owner: checkedOwner(input.owner),
      subject: input.subject,
      audience: input.audience,
      runId: input.runId,
      scopes: [...input.scopes],
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    await this.store.saveGrant(grant);
    return grant;
  }

  /** Authorize with a SERVER-ISSUED grant; validates audience/expiry/run/scope. */
  async authorizeWithGrant(input: {
    grantId: string;
    audience: string;
    runId?: string;
    requiredScope: string;
  }): Promise<AuthorizedContext> {
    // Both asynchronous lookups must refer to the same requested grant.
    const { grantId, audience, runId, requiredScope } = input;
    const grant = await this.store.byGrantId(grantId);
    if (!grant || grant.grantId !== grantId || !grantId) throw new IdentityError('unknown_grant');
    checkedOwner(grant.owner);
    if (await this.store.isGrantRevoked(grantId) !== false) {
      throw new IdentityError('grant_revoked');
    }
    const validatedAt = this.now();
    const expiresAt = Date.parse(grant.expiresAt);
    if (!(validatedAt.getTime() < expiresAt)) throw new IdentityError('grant_expired');
    if (!audience || grant.audience !== audience) throw new IdentityError('audience_mismatch');
    if (grant.runId !== null && (!runId || grant.runId !== runId)) {
      throw new IdentityError('run_mismatch');
    }
    if (!requiredScope || !Array.isArray(grant.scopes) || !grant.scopes.includes(requiredScope)) {
      throw new IdentityError('scope_missing');
    }

    return {
      grantId: grant.grantId,
      subject: grant.subject,
      audience: grant.audience,
      runId: grant.runId,
      scopes: [...grant.scopes],
      validatedAt: validatedAt.toISOString(),
    };
  }

  /** A browser-supplied claim is NEVER authority — always rejected. */
  async authorizeClaim(_claim: BrowserClaim): Promise<never> {
    throw new IdentityError('browser_claim_rejected');
  }

  /** Revoke immediately (owner-only); the grant fails closed from now on. */
  async revokeGrant(grantId: string, owner: IdentityOwner): Promise<void> {
    const { uid, workspaceId } = checkedOwner(owner);
    const grant = await this.store.byGrantId(grantId);
    if (!grant || grant.grantId !== grantId || !grantId) throw new IdentityError('unknown_grant');
    const issuer = checkedOwner(grant.owner);
    if (issuer.uid !== uid || issuer.workspaceId !== workspaceId) {
      throw new IdentityError('not_owner');
    }
    await this.store.revokeGrant(grantId);
  }
}

export type { IdentityErrorType };
