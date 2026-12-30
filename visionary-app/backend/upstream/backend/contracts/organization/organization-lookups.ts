// ROLE-06 (KAN-98) — the organization domain's typed state seams.
import type { AuditEntry, CurriculumItem, OrgInvite, OrgMembership, OrgRole } from './organization-types';

/** SQL implementations must serialize role checks, the mutation and its audit in one transaction. */
export interface OrganizationStore {
  transaction<T>(work: (tx: OrganizationTransaction) => Promise<T>): Promise<T>;
}

export interface OrganizationTransaction {
  settings(orgId: string): Promise<Record<string, string>>;
  saveSettings(orgId: string, settings: Record<string, string>): Promise<void>;
  saveMembership(m: OrgMembership): Promise<void>;
  membership(orgId: string, uid: string): Promise<OrgMembership | undefined>;
  saveInvite(invite: OrgInvite): Promise<void>;
  invite(inviteId: string): Promise<OrgInvite | undefined>;
  invitesByCode(code: string): Promise<OrgInvite[]>;
  saveCurriculum(item: CurriculumItem): Promise<void>;
  curriculum(curriculumId: string, version: number): Promise<CurriculumItem | undefined>;
  latestCurriculumVersion(orgId: string, curriculumId: string): Promise<number>;
  appendAudit(entry: AuditEntry): Promise<void>;
  auditLog(orgId: string): Promise<AuditEntry[]>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Contract-true in-memory store; every seam fails closed. */
export class InMemoryOrganizationStore implements OrganizationStore, OrganizationTransaction {
  private tail = Promise.resolve();
  private preferences = new Map<string, Record<string, string>>();

  async transaction<T>(work: (tx: OrganizationTransaction) => Promise<T>): Promise<T> {
    const prior = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await prior;
    try {
      // Each method replaces whole rows. An aborted operation discards the entire staged write set.
      const tx = new InMemoryOrganizationStore();
      tx.memberships = new Map(this.memberships);
      tx.inviteList = new Map(this.inviteList);
      tx.preferences = new Map(this.preferences);
      tx.curricula = new Map(this.curricula);
      tx.audit = new Map(this.audit);
      const result = await work(tx);
      this.memberships = tx.memberships;
      this.inviteList = tx.inviteList;
      this.preferences = tx.preferences;
      this.curricula = tx.curricula;
      this.audit = tx.audit;
      return result;
    } finally {
      release();
    }
  }

  async settings(orgId: string) {
    return clone(this.preferences.get(orgId) ?? {});
  }
  async saveSettings(orgId: string, settings: Record<string, string>) {
    this.preferences.set(orgId, clone(settings));
  }

  private memberships = new Map<string, OrgMembership>();
  private inviteList = new Map<string, OrgInvite>();
  private curricula = new Map<string, CurriculumItem>();
  private audit = new Map<string, AuditEntry[]>();

  async saveMembership(m: OrgMembership): Promise<void> {
    this.memberships.set(JSON.stringify([m.orgId, m.uid]), clone(m));
  }

  async membership(orgId: string, uid: string): Promise<OrgMembership | undefined> {
    const found = this.memberships.get(JSON.stringify([orgId, uid]));
    return found ? clone(found) : undefined;
  }

  async saveInvite(invite: OrgInvite): Promise<void> {
    this.inviteList.set(invite.inviteId, clone(invite));
  }

  async invite(inviteId: string): Promise<OrgInvite | undefined> {
    const found = this.inviteList.get(inviteId);
    return found ? clone(found) : undefined;
  }

  async invitesByCode(code: string): Promise<OrgInvite[]> {
    return [...this.inviteList.values()].filter((i) => i.code === code).map(clone);
  }

  async saveCurriculum(item: CurriculumItem): Promise<void> {
    this.curricula.set(`${item.orgId}@${item.curriculumId}@${item.version}`, clone(item));
  }

  async curriculum(curriculumId: string, version: number): Promise<CurriculumItem | undefined> {
    const found = [...this.curricula.values()].find((c) => c.curriculumId === curriculumId && c.version === version);
    return found ? clone(found) : undefined;
  }

  async latestCurriculumVersion(orgId: string, curriculumId: string): Promise<number> {
    let latest = 0;
    for (const c of this.curricula.values()) {
      if (c.orgId === orgId && c.curriculumId === curriculumId && c.version > latest) latest = c.version;
    }
    return latest;
  }

  async appendAudit(entry: AuditEntry): Promise<void> {
    const list = this.audit.get(entry.orgId) ?? [];
    this.audit.set(entry.orgId, [...list, clone(entry)]);
  }

  async auditLog(orgId: string): Promise<AuditEntry[]> {
    return (this.audit.get(orgId) ?? []).map(clone);
  }
}

export type { OrgRole };
