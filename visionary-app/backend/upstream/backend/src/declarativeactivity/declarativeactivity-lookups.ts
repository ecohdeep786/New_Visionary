import type { ActivitySchema, DeclarativeActivity, ActivityOwner, ActivityManifest } from './declarativeactivity-types';
import { DeclarativeError } from './declarativeactivity-types';

type Decision = { owner: ActivityOwner; activityId: string; decisionId: string } &
  ({ action: 'accepted' } | { action: 'rejected'; reasonDigest: string });

export interface ActivityStore {
  registerSchema(schema: ActivitySchema): Promise<void>;
  schemaAt(schemaId: string, version: number): Promise<ActivitySchema | undefined>;
  saveActivity(activity: DeclarativeActivity): Promise<void>;
  byActivityId(activityId: string): Promise<DeclarativeActivity | undefined>;
  /** Authorize, compare the command, and change the ledger and receipt atomically. */
  decide(command: Decision): Promise<{ outcome: 'committed' | 'duplicate'; newRevisionNo: number | null }>;
  // Ledger/proposal delegation (the shared owning database).
  byProjectId(projectId: string): Promise<{ owner: ActivityOwner; currentRevision: number } | undefined>;
  byProposal(proposalId: string): Promise<{ runId: string; owner: ActivityOwner; projectId: string; baseRevision: number } | undefined>;
  runStatus(runId: string): Promise<string | undefined>;
  currentRevision(projectId: string): Promise<number>;
  appendRevision(projectId: string, payload: unknown): Promise<number>;
  recordedDigest(projectId: string, revisionNo: number): Promise<string | undefined>;
  payloadAt(projectId: string, revisionNo: number): Promise<unknown | undefined>;
}

// Offline contract. The project owner implements atomic revision comparison.
// The product SQL implementation is deliberately outside this test store.
export interface ActivityLedger {
  byProjectId: ActivityStore['byProjectId'];
  byProposalId: ActivityStore['byProposal'];
  byRunId(runId: string): Promise<{ status: string } | undefined>;
  currentRevision(projectId: string): number;
  appendRevision(projectId: string, payload: unknown): number;
  appendIfCurrent(projectId: string, expected: number, payload: unknown): number | null;
  recordedDigest(projectId: string, revisionNo: number): string | undefined;
  payloadAt(projectId: string, revisionNo: number): unknown;
}


export class InMemoryActivityStore implements ActivityStore {
  private schemas = new Map<string, ActivitySchema>();
  private activities = new Map<string, DeclarativeActivity>();
  private decisions = new Map<string, string>();

  constructor(private readonly ledger: ActivityLedger) {}

  async registerSchema(schema: ActivitySchema): Promise<void> {
    this.schemas.set(`${schema.schemaId}@${schema.version}`, schema);
  }

  async schemaAt(schemaId: string, version: number): Promise<ActivitySchema | undefined> {
    return this.schemas.get(`${schemaId}@${version}`);
  }

  async saveActivity(activity: DeclarativeActivity): Promise<void> {
    this.activities.set(activity.activityId, structuredClone(activity));
  }

  async byActivityId(activityId: string): Promise<DeclarativeActivity | undefined> {
    const found = this.activities.get(activityId);
    return found ? structuredClone(found) : undefined;
  }

  async decide(command: Decision): Promise<{ outcome: 'committed' | 'duplicate'; newRevisionNo: number | null }> {
    const { owner, activityId, decisionId, action } = command;
    const activity = this.activities.get(activityId);
    if (!activity) throw new DeclarativeError('unknown_activity');
    if (activity.owner.uid !== owner.uid || activity.owner.workspaceId !== owner.workspaceId) {
      throw new DeclarativeError('not_owner');
    }
    if (typeof decisionId !== 'string' || !decisionId.trim()) throw new DeclarativeError('decision_invalid');
    const key = JSON.stringify([owner.uid, owner.workspaceId, decisionId]);
    const payload = JSON.stringify([activityId, action, command.action === 'rejected' ? command.reasonDigest : null]);
    const previous = this.decisions.get(key);
    if (previous === payload && activity.status === action) return { outcome: 'duplicate', newRevisionNo: null };
    if (previous !== undefined || activity.status !== 'pending') throw new DeclarativeError('activity_decided');

    let newRevisionNo: number | null = null;
    if (action === 'accepted') {
      newRevisionNo = this.ledger.appendIfCurrent(activity.projectId, activity.baseRevision, {
        kind: 'declarative-activity', manifest: structuredClone(activity.manifest),
      });
      if (newRevisionNo === null) throw new DeclarativeError('base_revision_moved');
    }
    this.decisions.set(key, payload);
    this.activities.set(activityId, { ...activity, status: action });
    return { outcome: 'committed', newRevisionNo };
  }

  async byProjectId(projectId: string): Promise<{ owner: ActivityOwner; currentRevision: number } | undefined> {
    const project = await this.ledger.byProjectId(projectId);
    if (!project) return undefined;
    return { owner: { uid: project.owner.uid, workspaceId: project.owner.workspaceId }, currentRevision: project.currentRevision };
  }

  async byProposal(proposalId: string): Promise<{ runId: string; owner: ActivityOwner; projectId: string; baseRevision: number } | undefined> {
    const proposal = await this.ledger.byProposalId(proposalId);
    if (!proposal) return undefined;
    return { runId: proposal.runId, owner: { uid: proposal.owner.uid, workspaceId: proposal.owner.workspaceId }, projectId: proposal.projectId, baseRevision: proposal.baseRevision };
  }

  async runStatus(runId: string): Promise<string | undefined> {
    const run = await this.ledger.byRunId(runId);
    return run ? run.status : undefined;
  }

  async currentRevision(projectId: string): Promise<number> {
    return this.ledger.currentRevision(projectId);
  }

  async appendRevision(projectId: string, payload: unknown): Promise<number> {
    return this.ledger.appendRevision(projectId, payload);
  }

  async recordedDigest(projectId: string, revisionNo: number): Promise<string | undefined> {
    return this.ledger.recordedDigest(projectId, revisionNo);
  }

  async payloadAt(projectId: string, revisionNo: number): Promise<unknown | undefined> {
    return this.ledger.payloadAt(projectId, revisionNo);
  }
}
