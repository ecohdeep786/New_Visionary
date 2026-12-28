import { ConflictException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { updateChanged, updateMissing } from './account-updates.contract';

export type UpdatesTx = Prisma.TransactionClient;
type Surface = 'notifications' | 'support';
type Receipt = { id?: string; revision?: number; sequence?: number };
type Command = { commandId: string };
type Position<T> = { revision: number; position: T };
const hash = (kind: string, target: string | null, input: Command) =>
  createHash('sha256').update(JSON.stringify([kind,target,input])).digest('hex');

export async function verifyAccountUpdatesAccess(tx: UpdatesTx, surface: Surface) {
  const tables = surface === 'notifications' ? ['notifications','notification_reads']
    : ['support_cases','support_messages','support_drafts','support_case_intakes'];
  const columns = surface === 'support' ? [
    ['support_cases','closed_at'], ['support_cases','updated_at'], ['support_drafts','text'],
    ['support_drafts','revision'], ['support_drafts','selection_start'], ['support_drafts','selection_end'],
    ['support_drafts','scroll_top'], ['support_drafts','updated_at'],
    ['support_case_intakes','value'], ['support_case_intakes','revision'], ['support_case_intakes','updated_at'],
  ] : [];
  const names = [...tables,'account_update_positions','account_update_commands'];
  const writes = [...columns,['account_update_positions','revision'],['account_update_positions','position']];
  const [allowed] = await tx.$queryRaw<{ ok: boolean }[]>`
    WITH checked(name) AS (SELECT unnest(ARRAY[${Prisma.join(names)}]::text[])),
      edits(name,col) AS (VALUES ${Prisma.join(writes.map(([name,col]) => Prisma.sql`(${name}::text,${col}::text)`))})
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
        AND NOT has_table_privilege(name,'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM checked)
      AND (SELECT bool_and(has_column_privilege(name,col,'UPDATE')) FROM edits)
      AND NOT EXISTS (SELECT 1 FROM checked t JOIN pg_attribute a ON a.attrelid=to_regclass(t.name)
        WHERE a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(t.name,a.attname,'UPDATE')
          AND NOT EXISTS (SELECT 1 FROM edits e WHERE e.name=t.name AND e.col=a.attname)) AS ok`;
  if (!allowed?.ok) throw Error('Account update storage is unavailable.');
}

export async function readPosition<T>(tx: UpdatesTx, uid: string, surface: Surface, initial: T): Promise<Position<T>> {
  const [row] = await tx.$queryRaw<Position<T>[]>`SELECT revision,position FROM account_update_positions WHERE uid=${uid} AND surface=${surface}`;
  return row ?? { revision: 0, position: initial };
}

export async function recordPosition(tx: UpdatesTx, uid: string, surface: Surface, position: unknown) {
  const [saved] = await tx.$queryRaw<{ revision: number }[]>`INSERT INTO account_update_positions(uid,surface,revision,position)
    VALUES (${uid},${surface},1,${JSON.stringify(position)}::jsonb)
    ON CONFLICT(uid,surface) DO UPDATE SET revision=account_update_positions.revision+1,position=EXCLUDED.position
    RETURNING revision`;
  return saved.revision;
}

@Injectable()
export class AccountUpdatesStore {
  constructor(private readonly connection: WorkspaceRuntimeConnection) {}

  async scoped<T>(uid: string, run: (tx: UpdatesTx) => Promise<T>, write = false) {
    try {
      const { client, identity } = this.connection.connect();
      return await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        const [person] = await tx.$queryRaw<{ uid: string }[]>`SELECT p.uid FROM persons p WHERE p.uid=${uid}
          AND NOT EXISTS (SELECT 1 FROM deletion_tombstones t WHERE t.uid=p.uid AND t."resourceType"='person')
          ${write ? Prisma.sql`FOR UPDATE OF p` : Prisma.empty}`;
        if (!person) throw updateMissing();
        return run(tx);
      }, { isolationLevel: write ? 'ReadCommitted' : 'RepeatableRead', maxWait: 3000, timeout: 6000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({ code: 'account_updates_unavailable', message: 'Your account records could not be checked.' });
    }
  }

  command(uid: string, kind: string, target: string | null, input: Command, apply: (tx: UpdatesTx) => Promise<Receipt>,
    authorize?: (tx: UpdatesTx) => Promise<void>) {
    return this.scoped(uid, async tx => {
      await authorize?.(tx);
      const digest = hash(kind,target,input);
      const [prior] = await tx.$queryRaw<{ digest: string; receipt: Receipt }[]>`
        SELECT request_digest AS digest,receipt FROM account_update_commands WHERE uid=${uid} AND command_id=${input.commandId}::uuid`;
      if (prior && prior.digest !== digest) throw new ConflictException({ code: 'command_conflict', message: 'This command was already used.' });
      const receipt = prior?.receipt ?? await apply(tx);
      if (!prior) await tx.$executeRaw`INSERT INTO account_update_commands(uid,command_id,request_digest,receipt)
        VALUES (${uid},${input.commandId}::uuid,${digest},${JSON.stringify(receipt)}::jsonb)`;
      return { version: 1, uid, commandId: input.commandId, ...receipt };
    }, true);
  }

  savePosition<T>(uid: string, surface: Surface, input: Command & { expectedRevision: number; position: T }, initial: T,
    authorize?: (tx: UpdatesTx) => Promise<void>) {
    return this.command(uid, 'save_position', surface, input, async tx => {
      const state = await readPosition(tx, uid, surface, initial);
      if (state.revision !== input.expectedRevision) throw updateChanged();
      return { revision: await recordPosition(tx, uid, surface, input.position) };
    }, authorize);
  }
}
