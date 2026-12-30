// BUILD-06 (KAN-80) — the sharing domain's typed state seams. The owning stores
// (shares, revisions, consents, class workspaces) implement these at integration;
// the in-memory implementation is contract-true and fails closed.
import type { ParentSummaryRequest, RevisionShare, ShareOwner } from './sharing-types';
import { SharingError } from './sharing-types';

export interface SharingStore {
  saveShare(share: RevisionShare): Promise<void>;
  acceptShare(shareId: string, recipientUid: string): Promise<void>;
  revokeShare(shareId: string, owner: ShareOwner): Promise<void>;
  readAccepted(shareId: string, viewerUid: string): Promise<{ projectId: string; revisionNo: number; payload: unknown }>;
  /** Check current acceptance and class ownership in the transaction creating the private copy. */
  copyAccepted(shareId: string, teacher: ShareOwner, title: string): Promise<string>;
  byShareId(shareId: string): Promise<RevisionShare | undefined>;
  /** The exact payload at a project revision, or undefined. */
  payloadAt(projectId: string, revisionNo: number): Promise<unknown | undefined>;
  currentRevision(projectId: string): Promise<number>;
  appendRevision(projectId: string, payload: unknown): Promise<number>;
  createProject(owner: ShareOwner, title: string): Promise<string>;
  /** Private state that must NEVER cross a share/classroom boundary. */
  privateStateExists(projectId: string): Promise<boolean>;
  /** SERVER-DERIVED ownership of a project (the enforcement source for
   * shareRevision; the sharing domain never trusts a caller's claim). */
  projectOwnerOf(projectId: string): Promise<ShareOwner | undefined>;
  recordProjectOwner(projectId: string, owner: ShareOwner): Promise<void>;
  /** SERVER-DERIVED guardian consent (client flags are never authoritative). */
  consentFor(guardianUid: string, studentUid: string, projectId: string): Promise<'active' | 'revoked' | 'expired' | undefined>;
  setConsent(guardianUid: string, studentUid: string, projectId: string, state: 'active' | 'revoked' | 'expired'): Promise<void>;
  saveSummary(request: ParentSummaryRequest, summary: { sections: string[] }): Promise<void>;
}

/** Contract-true in-memory store; append-only revisions, private state quarantined. */
export class InMemorySharingStore implements SharingStore {
  private shares = new Map<string, RevisionShare>();
  private accepted = new Map<string, Set<string>>();
  private classrooms = new Map<string, string>();
  private revisions = new Map<string, unknown[]>();
  private projects = new Map<string, ShareOwner>();
  private consents = new Map<string, 'active' | 'revoked' | 'expired'>();
  private privateState = new Set<string>();
  private nextProjectId = 0;
  summaries: { request: ParentSummaryRequest; sections: string[] }[] = [];

  async saveShare(share: RevisionShare): Promise<void> {
    if (this.shares.has(share.shareId)) throw new SharingError('unknown_share');
    this.shares.set(share.shareId, { ...share, owner: { ...share.owner }, recipients: [...share.recipients] });
    this.accepted.set(share.shareId, new Set());
  }

  async acceptShare(shareId: string, recipientUid: string): Promise<void> {
    const invitation = this.shares.get(shareId);
    if (!invitation) throw new SharingError('unknown_share');
    if (!invitation.recipients.includes(recipientUid)) throw new SharingError('recipient_not_accepted');
    this.accepted.get(shareId)!.add(recipientUid);
  }

  async revokeShare(shareId: string, owner: ShareOwner): Promise<void> {
    const share = this.shares.get(shareId);
    if (!share) throw new SharingError('unknown_share');
    if (share.owner.uid !== owner.uid || share.owner.workspaceId !== owner.workspaceId) throw new SharingError('not_owner');
    this.shares.delete(shareId);
    this.accepted.delete(shareId);
  }

  private acceptedRevision(shareId: string, viewerUid: string) {
    const share = this.shares.get(shareId);
    if (!share) throw new SharingError('unknown_share');
    if (!this.accepted.get(shareId)?.has(viewerUid)) throw new SharingError('recipient_not_accepted');
    const { projectId, revisionNo } = share;
    const payload = this.revisions.get(projectId)?.[revisionNo - 1];
    if (payload === undefined) throw new SharingError('unknown_revision');
    return { projectId, revisionNo, payload: structuredClone(payload) };
  }

  async readAccepted(shareId: string, viewerUid: string) {
    return this.acceptedRevision(shareId, viewerUid);
  }

  /** Test fixture for the classroom store's verified teacher assignment. */
  setClassroomOwner(teacher: ShareOwner): void {
    this.classrooms.set(teacher.workspaceId, teacher.uid);
  }

  async copyAccepted(shareId: string, teacher: ShareOwner, _title: string): Promise<string> {
    const { payload } = this.acceptedRevision(shareId, teacher.uid);
    if (this.classrooms.get(teacher.workspaceId) !== teacher.uid) throw new SharingError('not_owner');
    const projectId = this.nextCopyId();
    this.projects.set(projectId, { ...teacher });
    this.revisions.set(projectId, [payload]);
    return projectId;
  }

  private nextCopyId(): string {
    let id: string;
    do { id = `prj_copy_${++this.nextProjectId}`; }
    while (this.projects.has(id) || this.revisions.has(id) || this.privateState.has(id));
    return id;
  }

  async byShareId(shareId: string): Promise<RevisionShare | undefined> {
    const found = this.shares.get(shareId);
    return found ? { ...found, owner: { ...found.owner }, recipients: [...found.recipients] } : undefined;
  }

  async payloadAt(projectId: string, revisionNo: number): Promise<unknown | undefined> {
    const list = this.revisions.get(projectId) ?? [];
    return structuredClone(list[revisionNo - 1]);
  }

  async currentRevision(projectId: string): Promise<number> {
    return (this.revisions.get(projectId) ?? []).length;
  }
  async projectOwnerOf(projectId: string): Promise<ShareOwner | undefined> {
    const owner = this.projects.get(projectId);
    return owner ? { ...owner } : undefined;
  }
  async recordProjectOwner(projectId: string, owner: ShareOwner): Promise<void> {
    if (!this.projects.has(projectId)) this.projects.set(projectId, { ...owner });
  }
  consentKey(guardianUid: string, studentUid: string, projectId: string): string {
    return JSON.stringify([guardianUid, studentUid, projectId]);
  }
  async consentFor(guardianUid: string, studentUid: string, projectId: string): Promise<'active' | 'revoked' | 'expired' | undefined> {
    return this.consents.get(this.consentKey(guardianUid, studentUid, projectId));
  }
  async setConsent(guardianUid: string, studentUid: string, projectId: string, state: 'active' | 'revoked' | 'expired'): Promise<void> {
    this.consents.set(this.consentKey(guardianUid, studentUid, projectId), state);
  }

  async appendRevision(projectId: string, payload: unknown): Promise<number> {
    const list = this.revisions.get(projectId) ?? [];
    list.push(structuredClone(payload));
    this.revisions.set(projectId, list);
    return list.length;
  }

  async createProject(owner: ShareOwner, title: string): Promise<string> {
    const projectId = this.nextCopyId();
    this.projects.set(projectId, { ...owner });
    this.revisions.set(projectId, []);
    return projectId;
  }

  /** Test hook: mark private drafts/conversations/history on a project. */
  markPrivateState(projectId: string): void {
    this.privateState.add(projectId);
  }

  async privateStateExists(projectId: string): Promise<boolean> {
    return this.privateState.has(projectId);
  }

  async saveSummary(request: ParentSummaryRequest, summary: { sections: string[] }): Promise<void> {
    if (this.projects.get(request.projectId)?.uid !== request.studentUid ||
        this.consents.get(this.consentKey(request.guardianUid, request.studentUid, request.projectId)) !== 'active') {
      throw new SharingError('consent_not_active');
    }
    this.summaries = [...this.summaries, { request: { ...request }, sections: [...summary.sections] }];
  }
}
