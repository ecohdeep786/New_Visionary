import type { Prisma } from '@prisma/client';

export async function verifyProjectRunAccess(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH cancellation(col) AS (VALUES ('status'), ('result_code'), ('finished_at'), ('lease_token'),
      ('lease_ends_at'), ('event_no')),
    admission(col) AS (VALUES ('project_id'), ('run_id'), ('revision_no'), ('source_digest'), ('content_digest'))
    SELECT has_table_privilege('build_runs','SELECT')
      AND has_table_privilege('build_run_events','SELECT')
      AND has_table_privilege('build_runner_health','SELECT')
      AND (SELECT bool_and(has_column_privilege('build_runs',col,'UPDATE')) FROM cancellation)
      AND (SELECT bool_and(has_column_privilege('build_runs',col,'INSERT')) FROM admission)
      AND NOT EXISTS (SELECT 1 FROM pg_attribute a
        WHERE a.attrelid='build_runs'::regclass AND a.attnum>0 AND NOT a.attisdropped
          AND ((a.attname NOT IN (SELECT col FROM cancellation) AND has_column_privilege(a.attrelid,a.attnum,'UPDATE'))
            OR (a.attname NOT IN (SELECT col FROM admission) AND has_column_privilege(a.attrelid,a.attnum,'INSERT'))))
      AND NOT has_any_column_privilege('build_run_events','UPDATE')
      AND NOT has_any_column_privilege('build_runner_health','INSERT,UPDATE')
      AND NOT EXISTS (SELECT 1 FROM pg_class c
        WHERE c.oid IN ('build_runs'::regclass,'build_run_events'::regclass,'build_runner_health'::regclass)
          AND has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER'))
      AND has_column_privilege('build_run_events','project_id','INSERT') AS allowed`;
  if (!row?.allowed) throw Error('Build run permissions are unavailable.');
}
