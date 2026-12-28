import type { Prisma } from '@prisma/client';

export async function verifyProjectCopilotAccess(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH run_insert(col) AS (VALUES ('run_id'), ('project_id'), ('head_revision'), ('prompt_revision'), ('prompt'),
      ('source_digest'), ('command_digest'), ('request_digest'), ('adapter_version')),
    run_update(col) AS (VALUES ('status'), ('revision'), ('progress'), ('updated_at'), ('apply_command'), ('applied_revision'), ('applied_digest')),
    readable(rel) AS (VALUES ('build_copilot_prompts'),('build_copilot_runs'),('build_patch_proposals'),('build_copilot_worker_health'))
    SELECT (SELECT bool_and(has_table_privilege(rel,'SELECT') AND NOT has_table_privilege(rel,'DELETE,TRUNCATE,TRIGGER')) FROM readable)
      AND (SELECT bool_and(has_column_privilege('build_copilot_runs',col,'INSERT')) FROM run_insert)
      AND (SELECT bool_and(has_column_privilege('build_copilot_runs',col,'UPDATE')) FROM run_update)
      AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='build_copilot_runs'::regclass
        AND a.attnum>0 AND NOT a.attisdropped AND
        ((a.attname NOT IN(SELECT col FROM run_insert) AND has_column_privilege(a.attrelid,a.attnum,'INSERT')) OR
         (a.attname NOT IN(SELECT col FROM run_update) AND has_column_privilege(a.attrelid,a.attnum,'UPDATE'))))
      AND has_column_privilege('build_copilot_jobs','run_id','SELECT')
      AND has_column_privilege('build_copilot_jobs','run_id','INSERT')
      AND has_column_privilege('build_copilot_jobs','request','INSERT')
      AND has_table_privilege('build_copilot_jobs','DELETE')
      AND NOT has_column_privilege('build_copilot_jobs','request','SELECT')
      AND NOT has_any_column_privilege('build_copilot_jobs','UPDATE')
      AND NOT has_any_column_privilege('build_patch_proposals','INSERT,UPDATE')
      AND NOT has_any_column_privilege('build_copilot_worker_health','INSERT,UPDATE') AS allowed`;
  if (!row?.allowed) throw Error('Build Copilot permissions are unavailable.');
}
