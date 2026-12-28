import type { Prisma } from '@prisma/client';

export async function verifyProjectAppAccess(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH allowed(col) AS (VALUES ('revision'), ('rendered_html'), ('updated_at'))
    SELECT has_table_privilege('build_app_states','SELECT') AND has_table_privilege('build_app_states','INSERT')
      AND NOT has_table_privilege('build_app_states','DELETE,TRUNCATE,TRIGGER')
      AND (SELECT bool_and(has_column_privilege('build_app_states',col,'UPDATE')) FROM allowed)
      AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='build_app_states'::regclass AND a.attnum>0 AND NOT a.attisdropped
        AND a.attname NOT IN (SELECT col FROM allowed) AND has_column_privilege(a.attrelid,a.attnum,'UPDATE'))
      AND has_table_privilege('build_app_commands','SELECT') AND has_table_privilege('build_app_commands','INSERT')
      AND NOT has_any_column_privilege('build_app_commands','UPDATE')
      AND NOT has_table_privilege('build_app_commands','DELETE,TRUNCATE,TRIGGER') AS allowed`;
  if (!row?.allowed) throw Error('Interactive Build permissions are unavailable.');
}
