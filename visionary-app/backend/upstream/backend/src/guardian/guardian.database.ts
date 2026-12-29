import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { fileScope, lockWorkspaceWriteScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { guardianDenied, guardianUnavailable, type GuardianActor } from './guardian.contract';

export type GuardianTx = Prisma.TransactionClient;
type Command = { commandId: string };
type Receipt = { id: string | null; revision?: number };
const tables = ['guardian_links','guardian_report_snapshots','guardian_questions',
  'guardian_report_positions','guardian_report_views','guardian_notifications'];
const edits: Record<string, string[]> = {
  guardian_links: ['guardian_uid','guardian_workspace','guardian_name','reviewer_uid','proof_ref','verified_until',
    'consented_at','consent_until','learner_name','period_from','period_to','revoked_at','revision'],
  guardian_report_positions: ['link_id','snapshot_id','section','scroll_top','prompt','question_id','revision','saved_at'],
  guardian_report_views: ['section','scroll_top','prompt','question_id'],
  guardian_notifications: ['read_at'],
};
export async function verifyGuardianAccess(tx: GuardianTx) {
  const columns = Object.entries(edits).flatMap(([table, fields]) => fields.map(field => Prisma.sql`(${table}::text,${field}::text)`));
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH canonical(table_name) AS (SELECT unnest(${tables}::text[])),
    editable(table_name,col) AS (VALUES ${Prisma.join(columns)})
    SELECT (SELECT bool_and(has_table_privilege(table_name,'SELECT') AND has_table_privilege(table_name,'INSERT')
          AND NOT has_table_privilege(table_name,'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM canonical)
      AND (SELECT bool_and(has_column_privilege(table_name,col,'UPDATE')) FROM editable)
      AND has_column_privilege('guardian_report_positions','saved_at','SELECT')
      AND NOT EXISTS (SELECT 1 FROM canonical a JOIN pg_attribute c ON c.attrelid=to_regclass(a.table_name)
        WHERE c.attnum>0 AND NOT c.attisdropped AND has_column_privilege(a.table_name,c.attname,'UPDATE')
          AND NOT EXISTS (SELECT 1 FROM editable w WHERE w.table_name=a.table_name AND w.col=c.attname))
      AND has_column_privilege('submissions','id','SELECT')
      AND has_column_privilege('submissions','learner_uid','SELECT')
      AND has_column_privilege('submissions','learner_workspace_id','SELECT')
      AND has_column_privilege('submission_reviews','submission_id','SELECT')
      AND has_column_privilege('submission_reviews','released_at','SELECT')
      AND has_column_privilege('command_results','resultJson','SELECT')
      AND has_column_privilege('command_results','resultJson','INSERT')
      AND has_column_privilege('audit_events','resourceId','INSERT') AS allowed`;
  if (!access?.allowed) throw guardianUnavailable();
}
export const guardianPersonalScope = (uid: Prisma.Sql, workspace: Prisma.Sql) => Prisma.sql`
  ${fileScope(uid, workspace)} AND EXISTS (SELECT 1 FROM workspaces w
    JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=${uid} AND m.role='OWNER'
    WHERE w.id=${workspace} AND w.uid=${uid} AND w."isPersonal")`;

export const guardianEnvelope = ({ uid, workspaceId }: GuardianActor) => ({ version: 1, uid, workspaceId });
export async function guardianClock(tx: GuardianTx) {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return row.now;
}

@Injectable()
export class GuardianDatabase {
  constructor(private readonly connection: WorkspaceRuntimeConnection) {}

  private async scoped<T>(actor: GuardianActor, read: (tx: GuardianTx) => Promise<T>, write: boolean) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        if (write && !await lockWorkspaceWriteScope(tx, actor.uid, actor.workspaceId)) throw guardianDenied();
        const [scope] = await tx.$queryRaw<{ personal: boolean }[]>`
          SELECT (${guardianPersonalScope(Prisma.sql`${actor.uid}`, Prisma.sql`${actor.workspaceId}::text`)}) AS personal`;
        if (!scope?.personal) throw guardianDenied();
        return read(tx);
      }, { maxWait: 3000, timeout: 8000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if ((error as { code?: string })?.code === 'P2002') throw new ConflictException({ code: 'guardian_changed', message: 'Sharing changed. Try again.' });
      throw guardianUnavailable();
    }
  }

  read<T>(actor: GuardianActor, run: (tx: GuardianTx) => Promise<T>) {
    return this.scoped(actor, run, false);
  }

  command<Input extends Command>(actor: GuardianActor, action: string, input: Input, apply: (tx: GuardianTx) => Promise<Receipt>,
    authorizeReceipt?: (tx: GuardianTx) => Promise<void>) {
    const kind = 'guardian.' + action;
    const digest = createHash('sha256').update(JSON.stringify([kind,input])).digest('hex');
    return this.scoped(actor, async tx => {
      const [prior] = await tx.$queryRaw<{ digest: string; kind: string; receipt: Receipt }[]>`
        SELECT "payloadDigest" AS digest,kind,"resultJson" AS receipt FROM command_results
        WHERE uid=${actor.uid} AND "workspaceId"=${actor.workspaceId} AND "commandId"=${input.commandId} AND status='COMMITTED'`;
      if (prior) {
        if (prior.digest !== digest || prior.kind !== kind) throw new ConflictException({ code: 'guardian_command_conflict', message: 'This request was already used.' });
        await authorizeReceipt?.(tx);
        return { ...guardianEnvelope(actor), ...prior.receipt, commandId: input.commandId };
      }
      const receipt = await apply(tx);
      await authorizeReceipt?.(tx);
      await tx.$executeRaw`INSERT INTO command_results
        (id,uid,"workspaceId","commandId",kind,status,"payloadDigest","resultJson","attemptedAt","committedAt",revision)
        VALUES (${randomUUID()},${actor.uid},${actor.workspaceId},${input.commandId},${kind},'COMMITTED',
          ${digest},${JSON.stringify(receipt)}::jsonb,clock_timestamp(),clock_timestamp(),${receipt.revision ?? 1})`;
      return { ...guardianEnvelope(actor), ...receipt, commandId: input.commandId };
    }, true);
  }
}
