import type { Prisma } from '@prisma/client';

export async function verifyProjectSourceAccess(tx: Prisma.TransactionClient) {
  const [result] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH required(name) AS (VALUES ('project_drafts'), ('project_source_snapshots'), ('build_revision_sources'), ('project_draft_commands')),
    writable(name) AS (VALUES ('base_revision'), ('revision'), ('manifest_digest'), ('source_files'), ('selected_path'),
      ('selection_start'), ('selection_end'), ('scroll_top'), ('updated_at'))
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
      AND NOT has_table_privilege(name,'UPDATE,DELETE,TRUNCATE,TRIGGER')
      AND (name='project_drafts' OR NOT has_any_column_privilege(name,'UPDATE'))) FROM required)
      AND (SELECT bool_and(has_column_privilege('project_drafts',name,'UPDATE')) FROM writable)
      AND NOT has_column_privilege('project_drafts','project_id','UPDATE') AS allowed`;
  if (!result?.allowed) throw Error('Project source drafts are unavailable.');
}
