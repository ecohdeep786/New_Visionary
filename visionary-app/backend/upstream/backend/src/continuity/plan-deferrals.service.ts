import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { learningId } from '../learning/learning.contract';
import { fileScope } from '../file/file-store.sql';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';

export const planStepKey = /^(classwork|review|unit|build):[A-Za-z0-9:._~-]{1,600}$/;
export const planDay = (now = new Date()) => now.toISOString().slice(0, 10);

export function validPlanDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.valueOf()) && planDay(date) === value;
}

export type PlanReminder = { day: string; stepKey: string };
export type DeferPlanCommand = PlanReminder & { commandId: string };
type PlanOwner = { uid: string; workspaceId: string };

export function deferPlanCommand(input: unknown): DeferPlanCommand {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'commandId,day,stepKey,version') {
    throw new BadRequestException('Use today’s learning reminder.');
  }
  const { version, commandId, day, stepKey } = input as Record<string, unknown>;
  if (version !== 1 || typeof commandId !== 'string' || !learningId.test(commandId) ||
      !validPlanDay(day) || typeof stepKey !== 'string' || !planStepKey.test(stepKey) ||
      !(stepKey.startsWith('review:') || stepKey.startsWith('classwork:'))) {
    throw new BadRequestException('Use today’s learning reminder.');
  }
  return { commandId, day, stepKey };
}

const storedDay = (day: string) => new Date(day + 'T00:00:00.000Z');
const uniqueStep = (owner: PlanOwner, reminder: PlanReminder) => ({
  ...owner, day: storedDay(reminder.day), stepKey: reminder.stepKey,
});

export async function savePlanDeferral(tx: Prisma.TransactionClient, owner: PlanOwner, reminder: PlanReminder) {
  const scope = uniqueStep(owner, reminder);
  await tx.planDeferral.createMany({ data: [{ id: randomUUID(), ...scope }], skipDuplicates: true });
  return tx.planDeferral.findUniqueOrThrow({ where: { uid_workspaceId_day_stepKey: scope }, select: { id: true } });
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const planChanged = () => new ConflictException('This reminder changed. Refresh today’s plan and try again.');

@Injectable()
export class PlanDeferralsService {
  constructor(private readonly connection: WorkspaceRuntimeConnection) {}

  private async confirmOwner(tx: Prisma.TransactionClient, { uid, workspaceId }: PlanOwner) {
    const [scope] = await tx.$queryRaw<{ eligible: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM workspaces w JOIN workspace_memberships m ON m."workspaceId"=w.id
        WHERE w.id=${workspaceId} AND w.uid=${uid} AND w."isPersonal" AND m.uid=${uid} AND m.role='OWNER'
          AND ${fileScope(Prisma.sql`${uid}`, Prisma.sql`w.id`)}
      ) AS eligible`;
    if (!scope?.eligible) throw new NotFoundException('This personal learning workspace is unavailable.');
  }

  private within<T>(owner: PlanOwner, action: (tx: Prisma.TransactionClient) => Promise<T>) {
    const { client, identity } = this.connection.connect();
    return client.$transaction(async tx => {
      await assertWorkspaceRuntimeIdentity(tx, identity);
      await this.confirmOwner(tx, owner);
      const result = await action(tx);
      await this.confirmOwner(tx, owner);
      return result;
    }, { maxWait: 3000, timeout: 5000 });
  }

  read(owner: PlanOwner, day: string) {
    return this.within(owner, async tx => {
      const rows = await tx.planDeferral.findMany({ where: { ...owner, day: storedDay(day) }, select: { stepKey: true } });
      return new Set(rows.map(row => row.stepKey));
    });
  }

  defer(owner: PlanOwner, command: DeferPlanCommand, eligible: boolean) {
    return this.within(owner, async tx => {
      const { uid, workspaceId } = owner;
      const { commandId, day, stepKey } = command;
      const key = 'plan-deferral-v1-' + digest([uid, commandId]);
      const payloadDigest = digest([workspaceId, day, stepKey]);
      const kind = 'plan:defer';
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`;
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, payloadDigest: true, status: true } });
      if (prior && (prior.uid !== uid || prior.workspaceId !== workspaceId || prior.kind !== kind ||
          prior.payloadDigest !== payloadDigest || prior.status !== 'COMMITTED')) throw planChanged();
      const receipt = { version: 1, uid, workspaceId, commandId, day, stepKey, replayed: Boolean(prior) };
      if (prior) return receipt;
      const where = { uid_workspaceId_day_stepKey: uniqueStep(owner, command) };
      if (day !== planDay() || (!eligible && !await tx.planDeferral.findUnique({ where, select: { id: true } }))) throw planChanged();
      await savePlanDeferral(tx, owner, command);
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, kind, commandId: key,
        status: 'COMMITTED', payloadDigest, committedAt: new Date(), resultJson: receipt } });
      return receipt;
    });
  }
}

export async function verifyPlanDeferralAccess(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH receipt(name, readable) AS (
      VALUES ('id',true), ('uid',true), ('workspaceId',true), ('commandId',true), ('kind',true), ('status',true),
        ('payloadDigest',true), ('revision',false), ('resultJson',false), ('attemptedAt',false), ('committedAt',false)
    )
    SELECT to_regclass('plan_deferrals') IS NOT NULL
      AND (SELECT bool_and(has_column_privilege('command_results',name,'INSERT')
        AND (NOT readable OR has_column_privilege('command_results',name,'SELECT'))) FROM receipt)
      AND EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('plan_deferrals') AND contype='u'
          AND pg_get_constraintdef(oid)='UNIQUE (uid, workspace_id, day, step_key)'
      )
      AND has_table_privilege('plan_deferrals','SELECT')
      AND has_table_privilege('plan_deferrals','INSERT')
      AND NOT has_any_column_privilege('plan_deferrals','UPDATE')
      AND NOT has_table_privilege('plan_deferrals','DELETE,TRUNCATE') AS allowed`;
  if (!row?.allowed) throw new Error('Daily plan deferrals are unavailable.');
}
