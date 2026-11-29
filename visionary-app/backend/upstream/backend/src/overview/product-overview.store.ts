import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { BillingService } from '../billing/billing.service';
import { workspaceRuntimeTarget } from './workspace-runtime-target';
import type { OverviewStore } from './overview-store';
import { PostgresOverviewStore } from './postgres-overview.store';

/** Lazy opt-in: disabled overview opens no SQL pool. The published runtime
 * never substitutes an in-memory store for unavailable authoritative records. */
@Injectable()
export class ProductOverviewStore implements OverviewStore, OnModuleDestroy {
  private client?: PrismaClient;
  private adapter?: PostgresOverviewStore;
  private binding?: string;
  constructor(private readonly accounts: FirebaseProductService, private readonly billing: BillingService, private readonly config: ConfigService) {}
  private store() {
    try {
      const { binding, url, identity } = workspaceRuntimeTarget(this.config);
      if (this.adapter) {
        if (this.binding !== binding) throw Error();
        return this.adapter;
      }
      this.client = new PrismaClient({ datasources: { db: { url: String(url) } } });
      this.binding = binding;
      return this.adapter = new PostgresOverviewStore(this.client, identity, async uid => {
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
  workspaceRole(uid: string, id: string) { return this.store().workspaceRole(uid, id); }
  async onModuleDestroy() { await this.client?.$disconnect(); }
}
