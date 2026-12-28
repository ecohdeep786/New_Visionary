import type { Prisma } from '@prisma/client';

export async function verifyInvitationAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ ready: boolean }[]>`
    SELECT has_table_privilege('invitations', 'SELECT')
      AND has_column_privilege('invitations', 'tokenHash', 'INSERT')
      AND has_column_privilege('invitations', 'acceptedByUid', 'UPDATE')
      AND has_column_privilege('invitations', 'revokedAt', 'UPDATE')
      AND NOT has_column_privilege('invitations', 'tokenHash', 'UPDATE')
      AND NOT has_column_privilege('invitations', 'workspaceId', 'UPDATE')
      AND NOT has_table_privilege('invitations', 'DELETE,TRUNCATE,TRIGGER')
      AND has_table_privilege('institution_approvals', 'SELECT')
      AND has_column_privilege('institution_approvals', 'evidenceRef', 'INSERT')
      AND has_column_privilege('institution_approvals', 'revokedByUid', 'UPDATE')
      AND NOT has_column_privilege('institution_approvals', 'administratorUid', 'UPDATE')
      AND NOT has_column_privilege('institution_approvals', 'workspaceId', 'UPDATE')
      AND NOT has_column_privilege('institution_approvals', 'expiresAt', 'UPDATE')
      AND NOT has_table_privilege('institution_approvals', 'DELETE,TRUNCATE,TRIGGER')
      AND has_column_privilege('deletion_tombstones', 'resourceId', 'SELECT')
      AND has_column_privilege('workspace_memberships', 'source', 'INSERT')
      AND has_column_privilege('command_results', 'workspaceId', 'SELECT')
      AND has_column_privilege('command_results', 'workspaceId', 'INSERT')
      AND has_column_privilege('audit_events', 'actorUid', 'SELECT')
      AND has_column_privilege('outbox_events', 'workspaceId', 'INSERT') AS ready`;
  if (!access?.ready) throw Error('Institution invitation access is unavailable.');
}
