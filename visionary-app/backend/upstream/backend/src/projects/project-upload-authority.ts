import { Prisma, type PrismaClient } from '@prisma/client';

const intake = {
  file_uploads: {
    insert: [
      'id',
      'uid',
      'workspaceId',
      'name',
      'declaredType',
      'declaredSize',
      'expectedDigest',
      'createdAt',
      'expiresAt',
      'chunkBytes',
      'maxParserOutputBytes',
      'maxArchiveEntries',
    ],
    update: ['state', 'revision', 'bytesReceived', 'digest', 'sniffedType', 'rejectionReason'],
  },
  file_upload_chunks: {
    insert: ['uploadId', 'offset', 'size', 'digest', 'objectName'],
    update: ['generation'],
  },
  project_upload_inspections: { insert: [], update: [] },
  project_file_uploads: {
    insert: ['project_id', 'upload_id', 'owner_uid', 'workspace_id', 'command_id'],
    update: [],
  },
  file_original_objects: { insert: [], update: [] },
  file_original_manifests: { insert: [], update: [] },
  file_original_references: { insert: [], update: [] },
} satisfies Record<string, { insert: string[]; update: string[] }>;

type ColumnGrant = {
  relation: keyof typeof intake;
  column_name: string;
  active: boolean;
  unsafe: boolean;
  can_insert: boolean;
  can_update: boolean;
};

/** The intake role may stage bytes. Clean verdicts, original generations and retention references belong to the worker. */
export async function verifyProjectUploadAuthority(db: PrismaClient) {
  const rows = await db.$queryRaw<ColumnGrant[]>`
    SELECT c.relname::text AS relation, a.attname::text AS column_name, r.rolname=current_user AS active,
      (r.rolsuper OR r.rolcreaterole OR c.relowner=r.oid OR n.nspowner=r.oid OR
       has_schema_privilege(r.oid,n.oid,'CREATE') OR
       has_table_privilege(r.oid,c.oid,'DELETE,TRUNCATE,TRIGGER') OR
       has_column_privilege(r.oid,c.oid,a.attnum,'REFERENCES')) AS unsafe,
      has_column_privilege(r.oid,c.oid,a.attnum,'INSERT') AS can_insert,
      has_column_privilege(r.oid,c.oid,a.attnum,'UPDATE') AS can_update
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    CROSS JOIN pg_roles r
    WHERE n.nspname=current_schema() AND c.relname IN (${Prisma.join(Object.keys(intake))})
      AND pg_has_role(current_user,r.oid,'MEMBER')`;
  const seen = new Set<string>();
  for (const row of rows) {
    const rules: { insert: readonly string[]; update: readonly string[] } = intake[row.relation];
    const insert = rules.insert.includes(row.column_name);
    const update = rules.update.includes(row.column_name);
    if (
      row.unsafe ||
      (row.can_insert && !insert) ||
      (row.can_update && !update) ||
      (row.active && (row.can_insert !== insert || row.can_update !== update))
    ) {
      throw Error('Invalid project upload database authority.');
    }
    if (row.active) seen.add(row.relation);
  }
  if (seen.size !== Object.keys(intake).length) throw Error('Missing project upload database authority.');
}
