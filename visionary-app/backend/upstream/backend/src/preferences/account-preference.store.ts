import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';

type Target = { role: string; database: string; schema: string };
type Tx = Prisma.TransactionClient;
export class WorkspacePreferenceError extends Error {
  constructor(readonly reason: 'account' | 'workspace' | 'conflict') { super(reason); }
}
export type WorkspaceSelection = { commandId: string; expectedRevision: number; workspaceId: string };
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const kind = 'account.workspace.selected';

async function membership(tx: Tx, uid: string, workspaceId: string) {
  const grants = await tx.$queryRaw<{ id: string }[]>`SELECT w.id FROM workspaces w
    JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid}
    WHERE w.id=${workspaceId}
      AND ((w.uid=${uid} AND m.role='OWNER') OR (w.uid<>${uid} AND m.role IN ('ADMIN','MEMBER','GUEST')))
      AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE
        (d."resourceType"='workspace' AND d."resourceId"=w.id) OR (d."resourceType"='person' AND d.uid=w.uid))`;
  return grants.length === 1;
}

async function account(tx: Tx, uid: string) {
  const rows = await tx.$queryRaw<{ uid: string }[]>`SELECT p.uid FROM persons p WHERE p.uid=${uid}
    AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE d.uid=p.uid AND d."resourceType"='person')`;
  if (!rows.length) throw new WorkspacePreferenceError('account');
}

async function preference(tx: Tx, uid: string) {
  const [row] = await tx.$queryRaw<{ revision: number; lastWorkspaceId: string | null }[]>`
    SELECT revision,"lastWorkspaceId" FROM account_preferences WHERE uid=${uid}`;
  return row;
}

export class AccountPreferenceStore {
  constructor(private readonly client: PrismaClient, private readonly target: Target) {}

  read(uid: string) {
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      await account(tx, uid);
      const saved = await preference(tx, uid);
      const id = saved?.lastWorkspaceId;
      const lastWorkspaceId = id && await membership(tx, uid, id) ? id : null;
      return { version: 1, uid, lastWorkspaceId, revision: saved?.revision ?? 0 };
    }, { isolationLevel: 'RepeatableRead', maxWait: 3000, timeout: 6000 });
  }

  select(uid: string, { commandId, expectedRevision, workspaceId }: WorkspaceSelection) {
    const key = 'account-workspace-v1-' + hash([uid, commandId]);
    const digest = hash([kind, workspaceId, expectedRevision]);
    const revision = expectedRevision + 1;
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      // Serialize first writes as well as updates without requiring write
      // access to the membership or workspace tables.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(
        hashtextextended('account-workspace-preference:' || ${uid}::text, 0))`;
      await account(tx, uid);
      if (!await membership(tx, uid, workspaceId)) throw new WorkspacePreferenceError('workspace');
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, kind: true, status: true, payloadDigest: true, revision: true } });
      const result = { version: 1, uid, commandId, lastWorkspaceId: workspaceId, revision };
      if (prior) {
        if (prior.uid !== uid || prior.kind !== kind || prior.status !== 'COMMITTED' ||
            prior.payloadDigest !== digest || prior.revision !== revision) throw new WorkspacePreferenceError('conflict');
        return { ...result, replayed: true };
      }
      const current = await preference(tx, uid);
      if ((current?.revision ?? 0) !== expectedRevision) throw new WorkspacePreferenceError('conflict');
      await tx.$executeRaw`INSERT INTO account_preferences (uid,"lastWorkspaceId",revision,"updatedAt")
        VALUES (${uid},${workspaceId},${revision},CURRENT_TIMESTAMP)
        ON CONFLICT (uid) DO UPDATE SET "lastWorkspaceId"=EXCLUDED."lastWorkspaceId",
          revision=EXCLUDED.revision,"updatedAt"=EXCLUDED."updatedAt"`;
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind,
        status: 'COMMITTED', payloadDigest: digest, revision, committedAt: new Date(), resultJson: result } });
      await account(tx, uid);
      if (!await membership(tx, uid, workspaceId)) throw new WorkspacePreferenceError('workspace');
      return { ...result, replayed: false };
    }, { isolationLevel: 'ReadCommitted', maxWait: 3000, timeout: 6000 });
  }
}
