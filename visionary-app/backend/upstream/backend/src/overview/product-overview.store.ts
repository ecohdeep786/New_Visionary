import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { ProjectionRole } from './overview-types';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { BillingService } from '../billing/billing.service';
import { WorkspaceRuntimeConnection } from './workspace-runtime-connection';
import type { OverviewStore } from './overview-store';
import { PostgresOverviewStore } from './postgres-overview.store';

/** Lazy opt-in: disabled overview opens no SQL pool. The published runtime
 * never substitutes an in-memory store for unavailable authoritative records. */
@Injectable()
export class ProductOverviewStore implements OverviewStore {
  private adapter?: PostgresOverviewStore;
  constructor(private readonly accounts: FirebaseProductService, private readonly billing: BillingService, private readonly config: ConfigService,
    private readonly connection: WorkspaceRuntimeConnection) {}
  private store() {
    try {
      const { client, identity } = this.connection.connect();
      if (this.adapter) return this.adapter;
      return this.adapter = new PostgresOverviewStore(client, identity, async uid => {
        const [details, billing] = await Promise.all([this.accounts.accountDetails(uid), this.billing.account(uid)]);
        const name = details.identity.displayName ?? details.profile?.full_name ?? null;
        const email = details.identity.email;
        return { profile: { displayName: name, emailHint: email ? email.slice(0, 1) + '***@' + email.split('@')[1] : null },
          billing: { plan: billing.plan ?? null, currency: 'INR', status: billing.subscription?.status ?? null }, redacted: [] };
      }, undefined, () => this.config.get('DATA_WORKSPACE_SELF_LEAVE_ENABLED') === 'true');
    } catch { throw new ServiceUnavailableException('Account overview is unavailable. Your saved records are retained.'); }
  }
  accountOverview(uid: string) { return this.store().accountOverview(uid); }
  workspaceRows(uid: string, after: string | null, size: number) { return this.store().workspaceRows(uid, after, size); }
  membershipRows(uid: string, after: string | null, size: number) { return this.store().membershipRows(uid, after, size); }
  consentRows(uid: string, after: string | null, size: number) { return this.store().consentRows(uid, after, size); }
  commandHistory(uid: string, after: string | null, size: number) { return this.store().commandHistory(uid, after, size); }
  auditRows(uid: string, after: string | null, size: number) { return this.store().auditRows(uid, after, size); }
  withWorkspace<T>(uid: string, id: string, run: (tx: Prisma.TransactionClient, role: ProjectionRole | null) => Promise<T>) {
    return this.store().withWorkspace(uid, id, run);
  }
  workspaceRole(uid: string, id: string) { return this.store().workspaceRole(uid, id); }
}
