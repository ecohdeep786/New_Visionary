import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { OrganizationService, type OrganizationScope } from './organization.service';
import { changedSeatDraft, emptySeatDraft, pendingSeatRequest, seatRequestId, seatSubmission, type SeatCommand,
  type SeatDraftValue } from './seat-request.contract';

type Tx = Prisma.TransactionClient;
type DraftRow = SeatDraftValue & { approvalId: string; revision: number; updatedAt: Date };
type RequestRow = { id: string; seats: number; purpose: string; submittedAt: Date; withdrawnAt: Date | null };
type HistoryRow = RequestRow & { earlierStatus: 'pending' | 'acknowledged' | 'cancelled' | null; earlierStatusAt: Date | null };
type Receipt = { version: 1; uid: string; workspaceId: string; action: SeatCommand['action']; commandId: string;
  revision: number | null; requestId: string | null; replayed: boolean };
const limit = 15;
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
const unavailable = () => new NotFoundException('Seat requests require the approved organization owner.');
const changedCommand = () => new ConflictException({ code: 'seat_command_changed', message: 'This seat request action has already been used.' });

function view(row: RequestRow) {
  return { id: row.id, seats: row.seats, purpose: row.purpose, submittedAt: row.submittedAt.toISOString(),
    withdrawnAt: row.withdrawnAt?.toISOString() ?? null, status: row.withdrawnAt ? 'withdrawn' as const : 'pending' as const };
}

function historyView(row: HistoryRow) {
  const request = view(row);
  return row.earlierStatus ? { ...request, status: 'earlier' as const, earlierStatus: row.earlierStatus,
    earlierStatusAt: row.earlierStatusAt?.toISOString() ?? null } : request;
}

export async function verifySeatRequestAccess(tx: Tx) {
  const [result] = await tx.$queryRaw<{ safe: boolean }[]>`
    WITH draft_columns(name) AS (VALUES ('approval_id'), ('revision'), ('seat_count'), ('purpose'), ('updated_at')),
    receipt_columns(name, readable) AS (VALUES ('id', true), ('uid', true), ('workspaceId', true), ('commandId', true),
      ('kind', true), ('status', true), ('payloadDigest', true), ('revision', true), ('resultJson', true),
      ('attemptedAt', false), ('committedAt', false)),
    audit_columns(name) AS (VALUES ('id'), ('uid'), ('workspaceId'), ('operation'), ('actorType'), ('actorUid'),
      ('resourceType'), ('resourceId'), ('outcome'))
    SELECT has_table_privilege('billing_seat_drafts', 'SELECT')
      AND has_table_privilege('billing_seat_drafts', 'INSERT')
      AND (SELECT bool_and(has_column_privilege('billing_seat_drafts', name, 'UPDATE')) FROM draft_columns)
      AND NOT has_column_privilege('billing_seat_drafts', 'membership_id', 'UPDATE')
      AND NOT has_table_privilege('billing_seat_drafts', 'DELETE,TRUNCATE,TRIGGER')
      AND has_table_privilege('billing_earlier_seat_requests', 'SELECT')
      AND has_table_privilege('billing_earlier_seat_requests', 'INSERT')
      AND NOT has_any_column_privilege('billing_earlier_seat_requests', 'UPDATE')
      AND NOT has_table_privilege('billing_earlier_seat_requests', 'DELETE,TRUNCATE,TRIGGER')
      AND has_table_privilege('billing_seat_requests', 'SELECT')
      AND has_table_privilege('billing_seat_requests', 'INSERT')
      AND has_column_privilege('billing_seat_requests', 'withdrawn_at', 'UPDATE')
      AND NOT has_table_privilege('billing_seat_requests', 'DELETE,TRUNCATE,TRIGGER')
      AND (SELECT bool_and(has_column_privilege('command_results', name, 'INSERT') AND
        (NOT readable OR has_column_privilege('command_results', name, 'SELECT'))) FROM receipt_columns)
      AND (SELECT bool_and(has_column_privilege('audit_events', name, 'INSERT')) FROM audit_columns)
      AND NOT EXISTS (
        SELECT 1 FROM unnest(ARRAY['id','workspace_id','approval_id','requested_by','seats','purpose','submitted_at']) AS field(name)
        WHERE has_column_privilege('billing_seat_requests', field.name, 'UPDATE')
      ) AS safe`;
  if (!result?.safe) throw Error('Organization seat request access is unavailable.');
}

@Injectable()
export class SeatRequestService {
  constructor(private readonly config: ConfigService, private readonly organization: OrganizationService) {}

  private forBilling<T>(uid: string, workspaceId: string, action: (tx: Tx, scope: OrganizationScope) => Promise<T>) {
    if (this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') !== 'true') throw unavailable();
    return this.organization.withApproval(uid, workspaceId, 'billing', action);
  }

  private async draft(tx: Tx, scope: OrganizationScope) {
    const [row] = await tx.$queryRaw<DraftRow[]>`
      SELECT approval_id AS "approvalId", revision, seat_count AS seats, purpose, updated_at AS "updatedAt"
        FROM billing_seat_drafts WHERE membership_id=${scope.membership}`;
    const current = row?.approvalId === scope.approval ? row : null;
    return { revision: row?.revision ?? 0, value: current ? { seats: current.seats, purpose: current.purpose } : emptySeatDraft,
      updatedAt: current?.updatedAt.toISOString() ?? null };
  }

  private async pending(tx: Tx, scope: OrganizationScope) {
    const [row] = await tx.$queryRaw<RequestRow[]>`
      SELECT id::text, seats, purpose, submitted_at AS "submittedAt", withdrawn_at AS "withdrawnAt"
        FROM billing_seat_requests WHERE workspace_id=${scope.id} AND withdrawn_at IS NULL`;
    return row;
  }

  async homePending(tx: Tx, scope: OrganizationScope) {
    if (scope.role !== 'OWNER' || this.config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') !== 'true') return null;
    return Boolean(await this.pending(tx, scope));
  }

  list(uid: string, workspaceId: string, after: string | null) {
    return this.forBilling(uid, workspaceId, async (tx, scope) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(hashtextextended('org-seats:' || ${scope.id}::text, 0))`;
      const draft = await this.draft(tx, scope);
      const active = await this.pending(tx, scope);
      const history = Prisma.sql`
        SELECT id, seats, purpose, submitted_at, withdrawn_at, NULL::text AS earlier_status, NULL::timestamptz AS status_at
          FROM billing_seat_requests WHERE workspace_id=${scope.id} AND withdrawn_at IS NOT NULL
        UNION ALL
        SELECT id, seats, purpose, requested_at, NULL::timestamptz, earlier_status, status_at
          FROM billing_earlier_seat_requests WHERE workspace_id=${scope.id} AND requested_by=${uid}`;
      const [boundary] = after ? await tx.$queryRaw<{ id: string; at: Date }[]>`
        SELECT id::text, submitted_at AS at FROM (${history}) AS requests WHERE id=${after}::uuid` : [];
      if (after && !boundary) throw new ConflictException('Refresh seat requests to reopen the history.');
      const rows = await tx.$queryRaw<HistoryRow[]>`
        SELECT id::text, seats, purpose, submitted_at AS "submittedAt", withdrawn_at AS "withdrawnAt",
               earlier_status AS "earlierStatus", status_at AS "earlierStatusAt"
          FROM (${history}) AS requests
          ${boundary ? Prisma.sql`WHERE (submitted_at,id) < (${boundary.at},${boundary.id}::uuid)` : Prisma.sql``}
          ORDER BY submitted_at DESC, id DESC LIMIT ${limit + 1}`;
      return { version: 1, uid, workspaceId, workspaceName: scope.name, draft, pending: active ? view(active) : null,
        history: rows.slice(0, limit).map(historyView), next: rows.length > limit ? rows[limit - 1].id : null };
    });
  }

  private writeDraft(tx: Tx, scope: OrganizationScope, revision: number, value: SeatDraftValue) {
    return tx.$executeRaw`
      INSERT INTO billing_seat_drafts(membership_id, approval_id, revision, seat_count, purpose)
        VALUES (${scope.membership}, ${scope.approval}, ${revision}, ${value.seats}, ${value.purpose})
      ON CONFLICT (membership_id) DO UPDATE SET approval_id=EXCLUDED.approval_id, revision=EXCLUDED.revision,
        seat_count=EXCLUDED.seat_count, purpose=EXCLUDED.purpose, updated_at=CURRENT_TIMESTAMP`;
  }

  private audit(tx: Tx, scope: OrganizationScope, uid: string, requestId: string, operation: string) {
    return tx.$executeRaw`INSERT INTO audit_events(id,uid,"workspaceId",operation,"actorType","actorUid","resourceType","resourceId",outcome)
      VALUES (${randomUUID()},${uid},${scope.id},${operation},'user',${uid},'billingSeatRequest',${requestId},'SUCCESS')`;
  }

  private async apply(tx: Tx, scope: OrganizationScope, uid: string, command: SeatCommand) {
    if (command.action === 'withdraw') {
      const count = await tx.$executeRaw`UPDATE billing_seat_requests SET withdrawn_at=clock_timestamp()
        WHERE workspace_id=${scope.id} AND id=${command.requestId}::uuid AND withdrawn_at IS NULL`;
      if (count !== 1) throw new ConflictException({ code: 'seat_request_closed', message: 'The pending seat request has changed.' });
      await this.audit(tx, scope, uid, command.requestId, 'organization.seats.withdrawn');
      return { requestId: command.requestId, revision: null };
    }
    const draft = await this.draft(tx, scope);
    if (draft.revision !== command.expectedRevision) throw changedSeatDraft();
    const revision = draft.revision + 1;
    if (command.action === 'draft') {
      await this.writeDraft(tx, scope, revision, command.value);
      return { requestId: null, revision };
    }
    const { seats, purpose } = seatSubmission(draft.value);
    if (await this.pending(tx, scope)) throw pendingSeatRequest();
    const requestId = randomUUID();
    await tx.$executeRaw`INSERT INTO billing_seat_requests(id, workspace_id, approval_id, requested_by, seats, purpose)
      VALUES (${requestId}::uuid,${scope.id},${scope.approval},${uid},${seats},${purpose})`;
    await this.writeDraft(tx, scope, revision, emptySeatDraft);
    await this.audit(tx, scope, uid, requestId, 'organization.seats.submitted');
    return { requestId, revision };
  }

  command(uid: string, workspaceId: string, command: SeatCommand) {
    return this.forBilling(uid, workspaceId, async (tx, scope): Promise<Receipt> => {
      const kind = 'organization.seats.' + command.action;
      const key = 'org-seats-v1-' + hash([uid, scope.id, command.commandId]);
      const payloadDigest = hash([scope.approval, scope.membership, command]);
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('org-seats:' || ${scope.id}::text, 0))`;
      const prior = await tx.commandResult.findUnique({ where: { commandId: key },
        select: { uid: true, workspaceId: true, kind: true, status: true, payloadDigest: true, revision: true, resultJson: true } });
      if (prior) {
        const result = prior.resultJson as Receipt | null;
        if (prior.uid !== uid || prior.workspaceId !== workspaceId || prior.kind !== kind || prior.status !== 'COMMITTED' ||
            prior.payloadDigest !== payloadDigest || result?.version !== 1 || result.uid !== uid || result.workspaceId !== workspaceId ||
            result.commandId !== command.commandId || result.action !== command.action || (result.revision ?? 1) !== prior.revision ||
            (command.action === 'withdraw' ? result.revision !== null || result.requestId !== command.requestId :
              result.revision !== command.expectedRevision + 1 ||
              (command.action === 'draft' ? result.requestId !== null : !seatRequestId.test(result.requestId ?? '')))) throw changedCommand();
        return { ...result, replayed: true };
      }
      const effect = await this.apply(tx, scope, uid, command);
      const receipt: Receipt = { version: 1, uid, workspaceId, action: command.action, commandId: command.commandId, ...effect, replayed: false };
      await tx.commandResult.create({ select: { id: true }, data: { uid, workspaceId, commandId: key, kind, payloadDigest,
        status: 'COMMITTED', revision: effect.revision ?? 1, committedAt: new Date(), resultJson: receipt } });
      return receipt;
    });
  }
}
