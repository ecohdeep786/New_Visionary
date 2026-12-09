import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { migrationObjectId, type LegacySeatRequest } from './local-migration.contract';

type Tx = Prisma.TransactionClient;
type Scope = { uid: string; workspaceId: string };
type Identity = { id: string; fingerprint: string };
type EarlierSeat = Identity & {
  seats: number; purpose: string; status: LegacySeatRequest['status']; at: Date; statusAt: Date | null;
};
const unavailable = () => new NotFoundException('This earlier seat request is unavailable.');
const changed = () => new ConflictException('This earlier seat request changed. Your device record was kept.');

async function savedSeat(tx: Tx, scope: Scope, id: string) {
  const [seat] = await tx.$queryRaw<EarlierSeat[]>`
    SELECT id::text, seats, purpose, earlier_status AS status, requested_at AS at, status_at AS "statusAt", fingerprint
      FROM billing_earlier_seat_requests WHERE id=${id}::uuid AND workspace_id=${scope.workspaceId} AND requested_by=${scope.uid}`;
  return seat;
}

export async function readDeviceSeat(tx: Tx, scope: Scope, id: string) {
  const seat = await savedSeat(tx, scope, id);
  if (!seat) throw unavailable();
  return { ...seat, at: seat.at.toISOString(), statusAt: seat.statusAt?.toISOString() ?? null };
}

export async function previewDeviceSeats(tx: Tx, scope: Scope, sourceIds: string[]) {
  const references = new Map(sourceIds.map(source =>
    [migrationObjectId(scope.uid, scope.uid + ':organization', source, 'seatRequests'), source]));
  const rows = await tx.$queryRaw<Identity[]>`
    SELECT id::text, fingerprint FROM billing_earlier_seat_requests
      WHERE workspace_id=${scope.workspaceId} AND requested_by=${scope.uid}
        AND id IN (${Prisma.join([...references.keys()].map(id => Prisma.sql`${id}::uuid`))})`;
  return rows.map(row => ({ sourceId: references.get(row.id), fingerprint: row.fingerprint }));
}

export async function verifyDeviceSeat(tx: Tx, scope: Scope, entry: Identity) {
  const saved = await savedSeat(tx, scope, entry.id);
  if (!saved || saved.fingerprint !== entry.fingerprint) throw changed();
}

export async function importDeviceSeat(tx: Tx, scope: Scope, approval: string, email: string | undefined,
  entry: Identity, record: LegacySeatRequest) {
  if (record.requestedBy !== scope.uid || !email || record.organizationEmail !== email.toLowerCase()) throw unavailable();
  const inserted = await tx.$executeRaw`
    INSERT INTO billing_earlier_seat_requests(id, workspace_id, approval_id, requested_by, seats, purpose,
                                             earlier_status, requested_at, status_at, fingerprint)
    VALUES (${entry.id}::uuid, ${scope.workspaceId}, ${approval}, ${scope.uid}, ${record.seats}, ${record.purpose},
            ${record.status}, ${new Date(record.at)}, ${record.statusAt ? new Date(record.statusAt) : null}, ${entry.fingerprint})
    ON CONFLICT (id) DO NOTHING`;
  await verifyDeviceSeat(tx, scope, entry);
  if (inserted) await tx.auditEvent.create({ data: { uid: scope.uid, workspaceId: scope.workspaceId,
    operation: 'organization.seats.transferred', actorType: 'user', actorUid: scope.uid,
    resourceType: 'billingSeatRequest', resourceId: entry.id, outcome: 'SUCCESS' }, select: { id: true } });
}
