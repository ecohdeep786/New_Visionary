import type { Prisma } from '@prisma/client';

export async function assertWorkspaceRuntimeIdentity(tx: Prisma.TransactionClient, target: { role: string; schema: string; database: string }) {
  const [identity] = await tx.$queryRawUnsafe<Array<{ role: string; schema: string; database: string; privileged: boolean; controls: boolean }>>(`
    SELECT current_user AS role,current_schema() AS schema,current_database() AS database,
      EXISTS(SELECT 1 FROM pg_roles d WHERE pg_has_role(current_user,d.oid,'MEMBER') AND
        (d.rolsuper OR d.rolcreatedb OR d.rolcreaterole OR d.rolbypassrls OR
         has_schema_privilege(d.oid,current_schema(),'CREATE') OR has_database_privilege(d.oid,current_database(),'CREATE'))) AS privileged,
      EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=current_schema() AND (pg_has_role(current_user,c.relowner,'MEMBER') OR
          (left(c.relname,11)='_visionary_' AND EXISTS(SELECT 1 FROM pg_roles d WHERE pg_has_role(current_user,d.oid,'MEMBER') AND CASE
            WHEN c.relkind IN ('r','p') THEN has_table_privilege(d.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            WHEN c.relkind='S' THEN has_sequence_privilege(d.oid,c.oid,'USAGE,UPDATE') ELSE FALSE END)))) AS controls`);
  if (!identity || identity.role !== target.role || identity.schema !== target.schema || identity.database !== target.database || identity.privileged || identity.controls) throw Error('overview_runtime_unavailable');
}
