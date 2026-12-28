import { ConflictException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { careerEnvelope, careerUnavailable, type CareerActor } from './career-contract';

export type CareerTx = Prisma.TransactionClient;
type Workspace = { personal: boolean };
type Receipt = { id: string; revision?: number };
type Command = { commandId: string };
const digest = (actor: CareerActor, action: string, payload: Command) =>
  createHash('sha256').update(JSON.stringify(actor.goalKind === 'teaching' ? ['teaching', action, payload] : [action, payload])).digest('hex');

export const careerWorkspaceAuthority = (uid: Prisma.Sql, workspace: Prisma.Sql, personalOnly = Prisma.sql`FALSE`) => Prisma.sql`
  ${fileScope(uid, workspace)} AND EXISTS (SELECT 1 FROM workspaces cw
    JOIN workspace_memberships cm ON cm."workspaceId"=cw.id AND cm.uid=${uid}
    WHERE cw.id=${workspace} AND (NOT (${personalOnly}) OR cw."isPersonal")
      AND ((cw.uid=${uid} AND cm.role='OWNER') OR
      (cw.uid<>${uid} AND NOT cw."isPersonal" AND cm.role IN ('MEMBER','ADMIN'))))`;

export async function verifyCareerAccess(tx: CareerTx, mentoring = false, reviewVersions = false) {
  const [schema] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH access(name) AS (VALUES ('career_goals'),('career_evidence'),('self_reviews'),('portfolio_shares'),('career_commands'),
      ('resources'),('career_direction_drafts')),
    writes(name,col) AS (VALUES ('career_goals','data'),('career_goals','revision'),('career_goals','updated_at'),
      ('self_reviews','body'),('self_reviews','revision'),('self_reviews','updated_at'),('portfolio_shares','revoked_at'),
      ('career_direction_drafts','data'),('career_direction_drafts','revision'),('career_direction_drafts','confirmed_at'),
      ('career_direction_drafts','converted_at'),('career_direction_drafts','updated_at'))
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
          AND NOT has_table_privilege(name,'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM access)
      AND has_column_privilege('career_goals','goal_kind','SELECT')
      AND has_column_privilege('career_goals','goal_kind','INSERT')
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('career_goals')
        AND conname='career_goals_goal_kind_check' AND convalidated)
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('resources') AND conname='resources_kind_check'
        AND convalidated AND position('career-direction' IN pg_get_constraintdef(oid))>0
        AND position('teaching-direction' IN pg_get_constraintdef(oid))>0)
      AND (SELECT bool_and(has_column_privilege(name,col,'UPDATE')) FROM writes)
      AND NOT EXISTS (SELECT 1 FROM access a JOIN pg_attribute c ON c.attrelid=to_regclass(a.name)
        WHERE c.attnum>0 AND NOT c.attisdropped AND has_column_privilege(a.name,c.attname,'UPDATE')
          AND NOT EXISTS (SELECT 1 FROM writes w WHERE w.name=a.name AND w.col=c.attname)) AS allowed`;
  if (!schema?.allowed) throw Error('Career workspace access is unavailable.');
  if (reviewVersions) {
    const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT has_table_privilege('self_review_versions','SELECT') AND has_table_privilege('self_review_versions','INSERT')
        AND NOT has_any_column_privilege('self_review_versions','UPDATE,REFERENCES')
        AND NOT has_table_privilege('self_review_versions','DELETE,TRUNCATE,TRIGGER') AS allowed`;
    if (!access?.allowed) throw Error('Private self-review history is unavailable.');
  }
  if (mentoring) {
    const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
      SELECT has_column_privilege('career_goals','mentoring_source_revision','SELECT')
        AND to_regclass('guide_conversations_active_career_goal_idx') IS NOT NULL AS allowed`;
    if (!access?.allowed) throw Error('Career mentoring storage is unavailable.');
  }
}

@Injectable()
export class CareerDatabase {
  constructor(private readonly connection: WorkspaceRuntimeConnection) {}

  async transaction<T>(read: (tx: CareerTx) => Promise<T>, write = false) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        return read(tx);
      }, { isolationLevel: write ? 'ReadCommitted' : 'RepeatableRead', maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({ code: 'career_store_unavailable', message: 'Your career workspace could not be checked.' });
    }
  }

  scoped<T>(actor: CareerActor, run: (tx: CareerTx, workspace: Workspace) => Promise<T>, write = false) {
    const { uid, workspaceId } = actor;
    return this.transaction(async tx => {
      if (write && !await lockWorkspaceWriteScope(tx, uid, workspaceId)) throw careerUnavailable();
      const [workspace] = await tx.$queryRaw<Workspace[]>`
        SELECT w."isPersonal" AS personal FROM workspaces w WHERE w.id=${workspaceId}
          AND ${careerWorkspaceAuthority(Prisma.sql`${uid}`, Prisma.sql`w.id`)}`;
      if (!workspace || actor.goalKind === 'teaching' && !workspace.personal) throw careerUnavailable();
      return run(tx, workspace);
    }, write);
  }

  private async existing(tx: CareerTx, actor: CareerActor, action: string, input: Command) {
    const [prior] = await tx.$queryRaw<{ digest: string; receipt: Receipt }[]>`
      SELECT request_digest AS digest,receipt FROM career_commands
      WHERE uid=${actor.uid} AND workspace_id=${actor.workspaceId} AND command_id=${input.commandId}::uuid`;
    if (!prior) return null;
    if (prior.digest !== digest(actor, action, input)) throw new ConflictException({ code: 'command_conflict', message: 'This command was already used.' });
    return { ...careerEnvelope(actor), ...prior.receipt, commandId: input.commandId };
  }

  replay(actor: CareerActor, action: string, input: Command) {
    return this.scoped(actor, tx => this.existing(tx, actor, action, input));
  }

  command(actor: CareerActor, action: string, input: Command, apply: (tx: CareerTx, workspace: Workspace) => Promise<Receipt>) {
    return this.scoped(actor, async (tx, workspace) => {
      const prior = await this.existing(tx, actor, action, input);
      if (prior) return prior;
      const receipt = await apply(tx, workspace);
      await tx.$executeRaw`INSERT INTO career_commands(uid,workspace_id,command_id,request_digest,receipt)
        VALUES (${actor.uid},${actor.workspaceId},${input.commandId}::uuid,${digest(actor, action, input)},${JSON.stringify(receipt)}::jsonb)`;
      return { ...careerEnvelope(actor), ...receipt, commandId: input.commandId };
    }, true);
  }
}
