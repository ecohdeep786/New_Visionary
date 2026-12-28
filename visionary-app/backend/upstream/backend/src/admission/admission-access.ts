import { Prisma } from '@prisma/client';
import { admissionUnavailable } from './admission.contract';

const mutations = {
  admission_assurances: ['classification', 'reviewerUid', 'evidenceRef', 'policy', 'issuedAt', 'expiresAt', 'revokedAt', 'revision'],
  guardian_admission_links: ['guardianUid', 'state', 'policy', 'revision', 'minorAssuranceRevision', 'guardianAssuranceRevision',
    'reviewerUid', 'evidenceRef', 'expiresAt', 'confirmedAt', 'revokedAt'],
};

export async function verifyAdmissionAccess(tx: Prisma.TransactionClient) {
  const rows = Object.entries(mutations).flatMap(([table, fields]) => fields.map(field => Prisma.sql`(${table}::text, ${field}::text)`));
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH expected(table_name, column_name) AS (VALUES ${Prisma.join(rows)}),
      owned(table_name) AS (SELECT DISTINCT table_name FROM expected)
    SELECT (SELECT bool_and(has_table_privilege(table_name, 'SELECT') AND has_table_privilege(table_name, 'INSERT')
                     AND NOT has_table_privilege(table_name, 'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM owned)
      AND (SELECT bool_and(has_column_privilege(table_name, column_name, 'UPDATE')) FROM expected)
      AND NOT EXISTS (SELECT 1 FROM owned t JOIN pg_attribute c ON c.attrelid = to_regclass(t.table_name)
        WHERE c.attnum > 0 AND NOT c.attisdropped AND has_column_privilege(t.table_name, c.attname, 'UPDATE')
          AND NOT EXISTS (SELECT 1 FROM expected e WHERE e.table_name = t.table_name AND e.column_name = c.attname))
      AND has_column_privilege('persons','updatedAt','INSERT') AND has_column_privilege('persons','updatedAt','UPDATE')
      AND has_column_privilege('deletion_tombstones','resourceType','SELECT')
      AND has_column_privilege('command_results','revision','SELECT') AND has_column_privilege('command_results','resultJson','INSERT')
      AND has_column_privilege('audit_events','id','SELECT') AND has_column_privilege('audit_events','resourceId','INSERT')
      AND has_column_privilege('outbox_events','id','SELECT') AND has_column_privilege('outbox_events','payload','INSERT')
      AND has_sequence_privilege(pg_get_serial_sequence('outbox_events', 'cursor'), 'USAGE') AS allowed`;
  if (!access?.allowed) throw admissionUnavailable();
}
