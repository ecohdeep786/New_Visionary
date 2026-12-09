import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { accountDefaults, workspaceDefaults, type AccountSettings, type PreferenceCommand, type WorkspaceSettings, type WorkspaceSettingsChange } from './preference-contract';

type Target = { role: string; database: string; schema: string };
type Tx = Prisma.TransactionClient;
export class WorkspacePreferenceError extends Error {
  constructor(readonly reason: 'account' | 'workspace' | 'activity' | 'conflict') { super(reason); }
}
export type WorkspaceSelection = PreferenceCommand & { workspaceId: string };
const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const kind = 'account.workspace.selected';

async function membership(tx: Tx, uid: string, workspaceId: string) {
  const [grant] = await tx.$queryRaw<{ id: string }[]>`SELECT m.id FROM workspaces w
    JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid}
    WHERE w.id=${workspaceId}
      AND ((w.uid=${uid} AND m.role='OWNER') OR (w.uid<>${uid} AND m.role IN ('ADMIN','MEMBER','GUEST')))
      AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE
        (d."resourceType"='workspace' AND d."resourceId"=w.id) OR (d."resourceType"='person' AND d.uid=w.uid))`;
  return grant?.id;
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

export async function lockAccountWorkspacePreference(tx: Tx, uid: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(
    hashtextextended('account-workspace-preference:' || ${uid}::text, 0))`;
}

async function lockPreference(tx: Tx, uid: string) {
  // One lock also serializes first writes with the original workspace picker.
  await lockAccountWorkspacePreference(tx, uid);
  await account(tx, uid);
}

async function authorizedActivity(tx: Tx, uid: string, id: string, lastWorkspaceId: string | null) {
  const [activity] = await tx.$queryRaw<{ workspaceId: string }[]>`
    SELECT a."workspaceId" FROM activities a JOIN workspaces w ON w.id=a."workspaceId"
      WHERE a.id=${id} AND a.uid=${uid} AND a.status::text NOT IN ('ARCHIVED', 'CANCELLED')
        AND (${lastWorkspaceId}::text=w.id OR (${lastWorkspaceId}::text IS NULL AND w.uid=${uid} AND w."isPersonal"))
        AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d
          WHERE d."resourceType"='activity' AND d."resourceId"=a.id)`;
  return Boolean(activity && await membership(tx, uid, activity.workspaceId));
}

async function accountSettings(tx: Tx, uid: string, lastWorkspaceId: string | null) {
  const [row] = await tx.$queryRaw<AccountSettings[]>`
    SELECT "interfaceLocale",theme,accent,"reducedMotion","largerText","settingsSection","profileSection","planSection","lastActivityId"
    FROM account_preferences WHERE uid=${uid}`;
  if (!row) return accountDefaults;
  return row.lastActivityId && !await authorizedActivity(tx, uid, row.lastActivityId, lastWorkspaceId)
    ? { ...row, lastActivityId: null } : row;
}

async function storedWorkspace(tx: Tx, membershipId: string) {
  const [row] = await tx.$queryRaw<(WorkspaceSettings & {
    revision: number; draftDensity: WorkspaceSettings['density'] | null; draftDigest: WorkspaceSettings['digest'] | null;
  })[]>`SELECT revision,density,digest,"draftDensity","draftDigest" FROM workspace_preferences WHERE "membershipId"=${membershipId}`;
  return { revision: row?.revision ?? 0,
    settings: row ? { density: row.density, digest: row.digest } : workspaceDefaults,
    draft: row?.draftDensity && row.draftDigest ? { density: row.draftDensity, digest: row.draftDigest } : null };
}

async function runPreferenceCommand(tx: Tx, uid: string, workspaceId: string | null, kind: string,
  command: PreferenceCommand, value: unknown, save: () => Promise<void>) {
  const key = 'settings-v1-' + hash([uid, command.commandId]);
  const digest = hash([kind, workspaceId, command.expectedRevision, value]);
  const revision = command.expectedRevision + 1;
  const prior = await tx.commandResult.findUnique({ where: { commandId: key },
    select: { uid: true, kind: true, status: true, payloadDigest: true, revision: true } });
  if (prior && (prior.uid !== uid || prior.kind !== kind || prior.status !== 'COMMITTED' ||
      prior.payloadDigest !== digest || prior.revision !== revision)) throw new WorkspacePreferenceError('conflict');
  const receipt = { version: 1, uid, commandId: command.commandId, revision, ...(workspaceId && { workspaceId }), replayed: Boolean(prior) };
  if (!prior) {
    await save();
    await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind,
      status: 'COMMITTED', payloadDigest: digest, revision, committedAt: new Date(), resultJson: receipt } });
  }
  return receipt;
}

export class AccountPreferenceStore {
  constructor(private readonly client: PrismaClient, private readonly target: Target) {}

  read(uid: string, settingsEnabled = false) {
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      await account(tx, uid);
      const saved = await preference(tx, uid);
      const id = saved?.lastWorkspaceId;
      const lastWorkspaceId = id && await membership(tx, uid, id) ? id : null;
      const settings = settingsEnabled ? await accountSettings(tx, uid, lastWorkspaceId) : null;
      return { version: 1, uid, lastWorkspaceId, revision: saved?.revision ?? 0, ...(settings && { settings }) };
    }, { isolationLevel: 'RepeatableRead', maxWait: 3000, timeout: 6000 });
  }

  select(uid: string, { commandId, expectedRevision, workspaceId }: WorkspaceSelection, settingsEnabled = false) {
    const key = 'account-workspace-v1-' + hash([uid, commandId]);
    const digest = hash([kind, workspaceId, expectedRevision]);
    const revision = expectedRevision + 1;
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      await lockPreference(tx, uid);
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
          revision=EXCLUDED.revision,"updatedAt"=EXCLUDED."updatedAt"
          ${settingsEnabled && current?.lastWorkspaceId !== workspaceId ? Prisma.sql`, "lastActivityId"=NULL` : Prisma.empty}`;
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind,
        status: 'COMMITTED', payloadDigest: digest, revision, committedAt: new Date(), resultJson: result } });
      await account(tx, uid);
      if (!await membership(tx, uid, workspaceId)) throw new WorkspacePreferenceError('workspace');
      return { ...result, replayed: false };
    }, { isolationLevel: 'ReadCommitted', maxWait: 3000, timeout: 6000 });
  }

  updateSettings(uid: string, command: PreferenceCommand & { settings: Partial<AccountSettings> }) {
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      await lockPreference(tx, uid);
      const saved = await preference(tx, uid);
      const lastWorkspaceId = saved?.lastWorkspaceId && await membership(tx, uid, saved.lastWorkspaceId) ? saved.lastWorkspaceId : null;
      const activity = command.settings.lastActivityId;
      if (activity && !await authorizedActivity(tx, uid, activity, lastWorkspaceId)) throw new WorkspacePreferenceError('activity');
      return runPreferenceCommand(tx, uid, null, 'account.settings.saved', command, command.settings, async () => {
        if ((saved?.revision ?? 0) !== command.expectedRevision) throw new WorkspacePreferenceError('conflict');
        const next = { ...await accountSettings(tx, uid, lastWorkspaceId), ...command.settings };
        const revision = command.expectedRevision + 1;
        await tx.$executeRaw`INSERT INTO account_preferences(uid,"lastWorkspaceId",revision,"interfaceLocale",theme,accent,
            "reducedMotion","largerText","settingsSection","profileSection","planSection","lastActivityId","updatedAt")
          VALUES (${uid},${lastWorkspaceId},${revision},${next.interfaceLocale},${next.theme},${next.accent},
            ${next.reducedMotion},${next.largerText},${next.settingsSection},${next.profileSection},${next.planSection},${next.lastActivityId},CURRENT_TIMESTAMP)
          ON CONFLICT (uid) DO UPDATE SET "lastWorkspaceId"=EXCLUDED."lastWorkspaceId",revision=EXCLUDED.revision,
            "interfaceLocale"=EXCLUDED."interfaceLocale",theme=EXCLUDED.theme,accent=EXCLUDED.accent,
            "reducedMotion"=EXCLUDED."reducedMotion","largerText"=EXCLUDED."largerText","settingsSection"=EXCLUDED."settingsSection",
            "profileSection"=EXCLUDED."profileSection","planSection"=EXCLUDED."planSection","lastActivityId"=EXCLUDED."lastActivityId",
            "updatedAt"=EXCLUDED."updatedAt"`;
        await account(tx, uid);
        if (lastWorkspaceId && !await membership(tx, uid, lastWorkspaceId)) throw new WorkspacePreferenceError('workspace');
        if (next.lastActivityId && !await authorizedActivity(tx, uid, next.lastActivityId, lastWorkspaceId))
          throw new WorkspacePreferenceError('activity');
      });
    }, { isolationLevel: 'ReadCommitted', maxWait: 3000, timeout: 6000 });
  }

  readWorkspace(uid: string, workspaceId: string) {
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      await account(tx, uid);
      const membershipId = await membership(tx, uid, workspaceId);
      if (!membershipId) throw new WorkspacePreferenceError('workspace');
      return { version: 1, uid, workspaceId, ...await storedWorkspace(tx, membershipId) };
    }, { isolationLevel: 'RepeatableRead', maxWait: 3000, timeout: 6000 });
  }

  updateWorkspace(uid: string, workspaceId: string, command: PreferenceCommand & { change: WorkspaceSettingsChange }) {
    return this.client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, this.target);
      await lockPreference(tx, uid);
      const membershipId = await membership(tx, uid, workspaceId);
      if (!membershipId) throw new WorkspacePreferenceError('workspace');
      return runPreferenceCommand(tx, uid, workspaceId, 'workspace.settings.saved', command,
        [membershipId, command.change], async () => {
          const current = await storedWorkspace(tx, membershipId);
          if (current.revision !== command.expectedRevision) throw new WorkspacePreferenceError('conflict');
          const change = command.change;
          const settings = change.kind === 'save' ? change.value : change.kind === 'apply' ? current.draft : current.settings;
          if (!settings) throw new WorkspacePreferenceError('conflict');
          const draft = change.kind === 'draft' ? change.value : null;
          await tx.$executeRaw`INSERT INTO workspace_preferences("membershipId",revision,density,digest,"draftDensity","draftDigest")
              VALUES (${membershipId},${command.expectedRevision + 1},${settings.density},${settings.digest},${draft?.density ?? null},${draft?.digest ?? null})
            ON CONFLICT ("membershipId") DO UPDATE SET revision=EXCLUDED.revision,density=EXCLUDED.density,digest=EXCLUDED.digest,
              "draftDensity"=EXCLUDED."draftDensity","draftDigest"=EXCLUDED."draftDigest","updatedAt"=CURRENT_TIMESTAMP`;
          await account(tx, uid);
          if (await membership(tx, uid, workspaceId) !== membershipId) throw new WorkspacePreferenceError('workspace');
        });
    }, { isolationLevel: 'ReadCommitted', maxWait: 3000, timeout: 6000 });
  }
}
