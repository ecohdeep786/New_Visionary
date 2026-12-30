import { randomUUID } from 'node:crypto';
// BUILD-06 (KAN-80) — exact-revision sharing, consent-bound summaries,
// classroom-copy bridge.
//
// Core responsibilities (server-owned; privacy preserving):
//   1. shareRevision: the owner shares ONE exact revision with NAMED accepted
//      recipients; later private edits never leak into the share.
//   2. viewShared: only an ACCEPTED recipient may read the shared revision —
//      exactly that revision's payload, never newer private work.
//   3. parentSummary: produced ONLY while guardian consent is active; revoked
//      or expired consent blocks generation immediately.
//   4. classroomCopy: a teacher copies the shared revision into a NEW private
//      project owned by the class; the copy carries ONLY the shared revision
//      payload — private drafts/conversations/history never cross (asserted).
//   5. Wrong users denied; unknown shares/revisions fail closed.
import type {
  ParentSummaryRequest,
  RevisionShare,
  ShareOwner,
  SharingError as SharingErrorType,
} from './sharing-types';
import { SharingError } from './sharing-types';
import type { SharingStore } from './sharing-lookups';

export class SharingService {
  constructor(
    private readonly store: SharingStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Invite named recipients to ONE exact revision (owner-only).
   * Ownership is resolved SERVER-SIDE: the sharing domain never trusts a
   * caller's claim, and a project with no known owner fails closed. */
  async shareRevision(owner: ShareOwner, projectId: string, revisionNo: number, recipients: readonly string[]): Promise<RevisionShare> {
    if (!Number.isSafeInteger(revisionNo) || revisionNo < 1) throw new SharingError('unknown_revision');
    if (!Array.isArray(recipients) || !recipients.length) throw new SharingError('recipient_not_accepted');
    const invited = [...new Set(recipients)];
    if (invited.some(uid => typeof uid !== 'string' || !uid.trim())) throw new SharingError('recipient_not_accepted');
    const actor = { uid: owner.uid, workspaceId: owner.workspaceId };
    const projectOwner = await this.store.projectOwnerOf(projectId);
    if (!projectOwner) throw new SharingError('unknown_project');
    if (projectOwner.uid !== actor.uid || projectOwner.workspaceId !== actor.workspaceId) throw new SharingError('not_owner');
    const payload = await this.store.payloadAt(projectId, revisionNo);
    if (payload === undefined) throw new SharingError('unknown_revision');
    const share: RevisionShare = {
      shareId: `shr_${randomUUID()}`,
      owner: actor,
      projectId,
      revisionNo,
      recipients: invited,
      sharedAt: this.now().toISOString(),
    };
    await this.store.saveShare(share);
    return share;
  }

  /** The authenticated recipient must accept their own invitation. */
  async acceptShare(shareId: string, recipientUid: string): Promise<void> {
    await this.store.acceptShare(shareId, recipientUid);
  }

  async revokeShare(owner: ShareOwner, shareId: string): Promise<void> {
    await this.store.revokeShare(shareId, owner);
  }

  /** An accepted recipient reads the EXACT shared revision — nothing newer. */
  async viewShared(shareId: string, viewerUid: string): Promise<{ projectId: string; revisionNo: number; payload: unknown }> {
    return this.store.readAccepted(shareId, viewerUid);
  }

  /** Consent-bound parent summary: consent is resolved SERVER-SIDE (a client
   * flag is never authoritative) and blocks generation immediately when gone. */
  async parentSummary(request: ParentSummaryRequest, sections: string[]): Promise<{ summaryId: string; sections: string[] }> {
    // The lookup, write and response must refer to the same relationship even
    // when the caller starts another summary while the first one is pending.
    const target = { ...request };
    const summary = { sections: [...sections] };
    const consent = await this.store.consentFor(target.guardianUid, target.studentUid, target.projectId);
    if (consent !== 'active') throw new SharingError('consent_not_active');
    await this.store.saveSummary(target, summary);
    return { summaryId: target.summaryId, sections: summary.sections };
  }

  /**
   * Classroom-copy bridge: copy the shared revision into a NEW private project
   * owned by the class teacher. Only the shared revision payload crosses —
   * the original's private drafts/conversations/history never do.
   */
  async classroomCopy(input: { teacher: ShareOwner; shareId: string; title: string }): Promise<{ newProjectId: string; revisionNo: number; privateStateCopied: false }> {
    const newProjectId = await this.store.copyAccepted(input.shareId, input.teacher, input.title);
    return { newProjectId, revisionNo: 1, privateStateCopied: false };
  }
}

export type { SharingErrorType };
