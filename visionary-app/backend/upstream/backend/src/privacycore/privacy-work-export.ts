
import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { maxPrivacyExportBytes } from './privacy-export.gcs';

type Tx = Prisma.TransactionClient;
const maximumRecords = 5000;
const workerColumns = {
  build_projects: ['id', 'owner_uid', 'workspace_id', 'title', 'status', 'current_revision', 'created_at', 'learning_origin'],
  build_revisions: ['project_id', 'revision_no', 'base_revision', 'payload_text', 'content_digest', 'restored_from', 'saved_at'],
  activities: ['id', 'uid', 'workspaceId', 'kind', 'objectType', 'objectId'],
  activity_drafts: ['activityId', 'uid', 'workspaceId', 'kind', 'content', 'revision', 'updatedAt'],
  project_drafts: ['project_id', 'base_revision', 'revision', 'manifest_digest', 'source_files', 'selected_path', 'selection_start', 'selection_end', 'scroll_top', 'updated_at'],
  build_revision_sources: ['project_id', 'revision_no', 'snapshot_digest', 'draft_revision'],
  project_source_snapshots: ['project_id', 'digest', 'source_files'],
  build_revision_files: ['project_id', 'revision_no', 'file_name'],
  guide_conversations: ['id', 'uid', 'workspaceId', 'title', 'contextKind', 'createdAt', 'updatedAt', 'archivedAt'],
  guide_drafts: ['conversationId', 'text', 'revision', 'selectionStart', 'selectionEnd', 'scrollTop', 'updatedAt'],
  guide_device_turns: ['conversationId', 'sequence', 'role', 'text', 'createdAt'],
  guide_turns: ['conversationId', 'sequence', 'role', 'text', 'createdAt'],
  resources: ['id', 'uid', 'workspace_id', 'kind', 'created_at'],
  resource_drafts: ['resource_id', 'revision', 'title', 'instructions', 'curriculum_link', 'editor_position', 'updated_at', 'checks'],
  career_goals: ['id', 'uid', 'workspace_id', 'goal_kind', 'revision', 'data', 'updated_at'],
  career_direction_drafts: ['resource_id', 'revision', 'original', 'data', 'confirmed_at', 'converted_at', 'updated_at'],
  career_evidence: ['id', 'goal_id', 'kind', 'source_id', 'source_revision', 'title', 'note', 'created_at'],
  self_reviews: ['goal_id', 'revision', 'body', 'updated_at'],
  portfolio_shares: ['id', 'goal_id', 'project_id', 'project_revision', 'created_at', 'revoked_at'],
  plan_deferrals: ['id', 'uid', 'workspace_id', 'day', 'step_key'],
  earlier_classroom_studies: ['id', 'uid', 'workspace_id', 'snapshot', 'imported_at'],
  earlier_classroom_submissions: ['id', 'uid', 'workspace_id', 'title', 'snapshot', 'imported_at', 'confirmed_at'],
  stage_profile_drafts: ['id', 'uid', 'workspace_id', 'original', 'fields', 'revision', 'updated_at'],
  stage_transitions: ['id', 'uid', 'workspace_id', 'recorded_at', 'original'],
  stage_transition_confirmations: ['transition_id'],
  earlier_mentor_records: ['id', 'uid', 'workspace_id', 'record', 'memory_record', 'confirmed_at'],
  curriculum_drafts: ['id', 'uid', 'workspace_id', 'original', 'labels', 'revision', 'confirmed_at', 'updated_at'],
};

const clipColumns = ['id', 'conversation_id', 'transcript', 'status', 'adapter_version', 'created_at', 'updated_at'];

// A pause on new saves must not remove existing versions from exports. Check
// the installed schema inside the export's repeatable-read transaction.
async function reviewVersionStorage(tx: Tx) {
  const [row] = await tx.$queryRaw<{ installed: boolean }[]>`SELECT to_regclass('self_review_versions') IS NOT NULL AS installed`;
  if (typeof row?.installed !== 'boolean') throw Error('Saved work storage is unavailable.');
  return row.installed;
}

export async function verifySavedWorkReader(tx: Tx, includeClips = false) {
  const tables = { ...workerColumns, ...(includeClips && { guide_transcriptions: clipColumns }),
    ...(await reviewVersionStorage(tx) && { self_review_versions: ['goal_id', 'revision', 'body', 'saved_at'] }) };
  const expected = Prisma.join(Object.entries(tables).map(([table, fields]) =>
    Prisma.sql`(${table}, ARRAY[${Prisma.join(fields)}]::text[])`));
  const [access] = await tx.$queryRaw<{ safe: boolean }[]>`
    WITH expected(table_name, columns) AS (VALUES ${expected})
    SELECT bool_and(
      (SELECT count(*) = cardinality(columns)
        FROM pg_attribute a WHERE a.attrelid = to_regclass(table_name) AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attname = ANY(columns) AND has_column_privilege(table_name,a.attname,'SELECT'))
      AND NOT EXISTS (
        SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass(table_name) AND a.attnum>0 AND NOT a.attisdropped
        AND a.attname <> ALL(columns) AND has_column_privilege(table_name,a.attname,'SELECT'))
      AND NOT has_any_column_privilege(table_name,'INSERT,UPDATE,REFERENCES')
      AND NOT has_table_privilege(table_name,'DELETE,TRUNCATE,TRIGGER')
    ) AS safe FROM expected`;
  if (!access?.safe) throw Error('Saved work export grants are unavailable.');
}

type Rows = Record<string, Prisma.JsonValue[]>;
export async function readSavedWork(tx: Tx, uid: string, workspaceId: string, includeClips = false) {
  const includeVersions = await reviewVersionStorage(tx);
  const [result] = await tx.$queryRaw<{ allowed: boolean; records: Rows | null }[]>`
    WITH owned_workspace AS MATERIALIZED (
      SELECT w.id FROM workspaces w
      JOIN workspace_memberships m ON m."workspaceId"=w.id AND m.uid=w.uid AND m.role='OWNER'
      WHERE w.id=${workspaceId} AND w.uid=${uid} AND w."isPersonal"
        AND NOT EXISTS (SELECT 1 FROM deletion_tombstones d WHERE
          (d."resourceType"='person' AND d.uid=w.uid) OR (d."resourceType"='workspace' AND d."resourceId"=w.id))
    ), owned_projects AS MATERIALIZED (
      SELECT p.id, p.title, p.status, p.current_revision, p.created_at, p.learning_origin FROM build_projects p
      JOIN owned_workspace w ON w.id=p.workspace_id WHERE p.owner_uid=${uid}
    ), owned_threads AS MATERIALIZED (
      SELECT g.id, g.title, g."contextKind", g."createdAt", g."updatedAt", g."archivedAt" FROM guide_conversations g
      JOIN owned_workspace w ON w.id=g."workspaceId" WHERE g.uid=${uid} AND g."contextKind" IS DISTINCT FROM 'classwork'
    ), owned_goals AS MATERIALIZED (
      SELECT g.id,g.goal_kind,g.revision,g.data,g.updated_at FROM career_goals g
      JOIN owned_workspace w ON w.id=g.workspace_id WHERE g.uid=${uid}
    ), records(section, ref, ordinal, item) AS MATERIALIZED (
      SELECT 'projects', p.id, 0, jsonb_build_object(
        'id',p.id,'title',p.title,'status',p.status,'currentRevision',p.current_revision,'createdAt',p.created_at)
        || CASE WHEN p.learning_origin IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('learningOrigin',p.learning_origin) END
      FROM owned_projects p
      UNION ALL
      SELECT 'projectVersions', p.id, r.revision_no, jsonb_build_object(
        'projectId',p.id,'revision',r.revision_no,'baseRevision',r.base_revision,'restoredFrom',r.restored_from,
        'document',r.payload_text::jsonb,'contentDigest',r.content_digest,'savedAt',r.saved_at)
      FROM owned_projects p JOIN build_revisions r ON r.project_id=p.id
      UNION ALL
      SELECT 'projectDrafts', p.id, 0, jsonb_build_object(
        'projectId',p.id,'document',d.content,'revision',d.revision,'updatedAt',d."updatedAt" AT TIME ZONE 'UTC')
      FROM owned_projects p JOIN activities a ON a."objectId"=p.id AND a."objectType"='project' AND a.kind='BUILD'
      JOIN activity_drafts d ON d."activityId"=a.id AND d.uid=a.uid AND d."workspaceId"=a."workspaceId" AND d.kind='BUILD'
      WHERE a.uid=${uid} AND a."workspaceId"=${workspaceId}
      UNION ALL
      SELECT 'sourceDrafts', p.id, 0, jsonb_build_object(
        'projectId',p.id,'baseRevision',d.base_revision,'revision',d.revision,'manifestDigest',d.manifest_digest,
        'files',d.source_files,'selectedPath',d.selected_path,'selectionStart',d.selection_start,
        'selectionEnd',d.selection_end,'scrollTop',d.scroll_top,'updatedAt',d.updated_at)
      FROM owned_projects p JOIN project_drafts d ON d.project_id=p.id
      UNION ALL
      SELECT 'versionSources', p.id, v.revision_no, jsonb_build_object(
        'projectId',p.id,'revision',v.revision_no,'snapshotDigest',v.snapshot_digest,'draftRevision',v.draft_revision)
      FROM owned_projects p JOIN build_revision_sources v ON v.project_id=p.id
      UNION ALL
      SELECT 'sourceSnapshots', p.id, 0, jsonb_build_object('projectId',p.id,'digest',s.digest,'files',s.source_files)
      FROM owned_projects p JOIN project_source_snapshots s ON s.project_id=p.id
      WHERE EXISTS (SELECT 1 FROM build_revision_sources v WHERE v.project_id=p.id AND v.snapshot_digest=s.digest)
      UNION ALL
      SELECT 'attachmentNames', p.id, r.revision_no, jsonb_build_object(
        'projectId',p.id,'revision',r.revision_no,'fileName',r.file_name)
      FROM owned_projects p JOIN build_revision_files r ON r.project_id=p.id
      UNION ALL
      SELECT 'conversations', g.id, 0, jsonb_build_object(
        'id',g.id,'title',g.title,'contextKind',g."contextKind",'createdAt',g."createdAt" AT TIME ZONE 'UTC',
        'updatedAt',g."updatedAt" AT TIME ZONE 'UTC','archivedAt',g."archivedAt" AT TIME ZONE 'UTC')
      FROM owned_threads g
      UNION ALL
      SELECT 'questionDrafts', g.id, 0, jsonb_build_object(
        'conversationId',g.id,'text',d.text,'revision',d.revision,'selectionStart',d."selectionStart",
        'selectionEnd',d."selectionEnd",'scrollTop',d."scrollTop",'updatedAt',d."updatedAt" AT TIME ZONE 'UTC')
      FROM owned_threads g JOIN guide_drafts d ON d."conversationId"=g.id
      UNION ALL
      SELECT 'importedMessages', g.id, t.sequence, jsonb_build_object(
        'conversationId',g.id,'sequence',t.sequence,'role',t.role,'text',t.text,'createdAt',t."createdAt" AT TIME ZONE 'UTC')
      FROM owned_threads g JOIN guide_device_turns t ON t."conversationId"=g.id
      UNION ALL
      SELECT 'messages', g.id, t.sequence, jsonb_build_object(
        'conversationId',g.id,'sequence',t.sequence,'role',t.role,'text',t.text,'createdAt',t."createdAt" AT TIME ZONE 'UTC')
      FROM owned_threads g JOIN guide_turns t ON t."conversationId"=g.id
      UNION ALL
      SELECT 'preparationDrafts', r.id::text, 0, jsonb_build_object(
        'id',r.id,'revision',d.revision,'title',d.title,'instructions',d.instructions,'curriculum',d.curriculum_link,
        'editorPosition',d.editor_position,'createdAt',r.created_at,'updatedAt',d.updated_at,'checks',d.checks)
      FROM owned_workspace w JOIN resources r ON r.workspace_id=w.id
      JOIN resource_drafts d ON d.resource_id=r.id WHERE r.uid=${uid} AND r.kind='teacher-lesson'
      UNION ALL
      SELECT 'growthDirections', r.id::text, 0, jsonb_build_object(
        'id',r.id,'kind',r.kind,'revision',d.revision,'original',d.original,'data',d.data,
        'confirmedAt',d.confirmed_at,'convertedAt',d.converted_at,'updatedAt',d.updated_at)
      FROM owned_workspace w JOIN resources r ON r.workspace_id=w.id
      JOIN career_direction_drafts d ON d.resource_id=r.id
      WHERE r.uid=${uid} AND r.kind IN ('career-direction','teaching-direction') AND d.confirmed_at IS NOT NULL
      UNION ALL
      SELECT 'growthGoals', g.id::text, 0, jsonb_build_object(
        'id',g.id,'kind',g.goal_kind,'revision',g.revision,'data',g.data,'updatedAt',g.updated_at)
      FROM owned_goals g
      UNION ALL
      SELECT 'growthEvidence', e.id::text, 0, jsonb_build_object(
        'id',e.id,'goalId',g.id,'kind',e.kind,'sourceId',e.source_id,'sourceRevision',e.source_revision,
        'title',e.title,'note',e.note,'createdAt',e.created_at)
      FROM owned_goals g JOIN career_evidence e ON e.goal_id=g.id
      UNION ALL
      SELECT 'growthReviews', g.id::text, 0, jsonb_build_object(
        'goalId',g.id,'revision',r.revision,'body',r.body,'updatedAt',r.updated_at)
      FROM owned_goals g JOIN self_reviews r ON r.goal_id=g.id
      ${includeVersions ? Prisma.sql`UNION ALL
        SELECT 'growthReviewVersions', g.id::text, v.revision, jsonb_build_object(
          'goalId',g.id,'revision',v.revision,'body',v.body,'savedAt',v.saved_at)
        FROM owned_goals g JOIN self_review_versions v ON v.goal_id=g.id WHERE g.goal_kind='professional'` : Prisma.empty}
      UNION ALL
      SELECT 'growthShares', s.id::text, 0, jsonb_build_object(
        'id',s.id,'goalId',g.id,'projectId',s.project_id,'projectRevision',s.project_revision,
        'createdAt',s.created_at,'revokedAt',s.revoked_at)
      FROM owned_goals g JOIN portfolio_shares s ON s.goal_id=g.id
      UNION ALL
      SELECT 'planDeferrals', d.id::text, 0, jsonb_build_object('id',d.id,'day',d.day,'stepKey',d.step_key)
      FROM owned_workspace w JOIN plan_deferrals d ON d.workspace_id=w.id WHERE d.uid=${uid}
      UNION ALL
      SELECT 'earlierClassroomStudies', s.id::text, 0, jsonb_build_object(
        'id',s.id,'study',s.snapshot,'importedAt',s.imported_at)
      FROM owned_workspace w JOIN earlier_classroom_studies s ON s.workspace_id=w.id WHERE s.uid=${uid}
      UNION ALL
      SELECT 'earlierClassroomSubmissions', s.id::text, 0, jsonb_build_object(
        'id',s.id,'title',s.title,'record',s.snapshot,'importedAt',s.imported_at)
      FROM owned_workspace w JOIN earlier_classroom_submissions s ON s.workspace_id=w.id WHERE s.uid=${uid} AND s.confirmed_at IS NOT NULL
      UNION ALL
      SELECT 'stageDrafts', d.id::text, 0, jsonb_build_object(
        'id',d.id,'original',d.original,'fields',d.fields,'revision',d.revision,'updatedAt',d.updated_at)
      FROM owned_workspace w JOIN stage_profile_drafts d ON d.workspace_id=w.id WHERE d.uid=${uid}
      UNION ALL
      SELECT 'stageTransitions', t.id::text, 0, jsonb_build_object(
        'id',t.id,'recordedAt',t.recorded_at,
        'original',CASE WHEN jsonb_typeof(t.original->'promotion')='object'
          THEN jsonb_set(t.original,'{promotion}',(t.original->'promotion')-'teacherUid')
          ELSE t.original END,
        'verification','unverified')
      FROM owned_workspace w JOIN stage_transitions t ON t.workspace_id=w.id
        JOIN stage_transition_confirmations c ON c.transition_id=t.id WHERE t.uid=${uid}
      UNION ALL
      SELECT 'earlierMentorHistory', h.id::text, 0, jsonb_build_object('id',h.id,'detail',COALESCE(h.record,h.memory_record))
      FROM owned_workspace w JOIN earlier_mentor_records h ON h.workspace_id=w.id
      WHERE h.uid=${uid} AND h.confirmed_at IS NOT NULL AND COALESCE(h.record,h.memory_record) IS NOT NULL
      UNION ALL
      SELECT 'curriculumDrafts', d.id::text, 0, jsonb_build_object(
        'id',d.id,'original',d.original,'labels',d.labels,'revision',d.revision,'updatedAt',d.updated_at)
      FROM owned_workspace w JOIN curriculum_drafts d ON d.workspace_id=w.id WHERE d.uid=${uid} AND d.confirmed_at IS NOT NULL
      ${includeClips ? Prisma.sql`UNION ALL
        SELECT 'clipTranscripts', g.id, 0, jsonb_build_object(
          'id',t.id,'conversationId',g.id,'text',t.transcript,'adapterVersion',t.adapter_version,
          'createdAt',t.created_at,'updatedAt',t.updated_at)
        FROM owned_threads g JOIN guide_transcriptions t ON t.conversation_id=g.id WHERE t.status='ready'` : Prisma.empty}
      LIMIT ${maximumRecords + 1}
    ), totals AS (SELECT count(*) AS items, COALESCE(sum(octet_length(item::text)),0) AS bytes FROM records)
    SELECT EXISTS(SELECT 1 FROM owned_workspace) AS allowed,
      CASE WHEN totals.items <= ${maximumRecords} AND totals.bytes <= ${maxPrivacyExportBytes}
      THEN COALESCE((SELECT jsonb_object_agg(section, items) FROM (
        SELECT section, jsonb_agg(item ORDER BY ref, ordinal, item) AS items FROM records GROUP BY section
      ) AS sections), '{}'::jsonb) ELSE NULL END AS records FROM totals`;
  if (!result?.allowed) throw new NotFoundException('Your personal workspace is unavailable.');
  if (result.records === null) return null;
  const rows = result.records;
  return {
    savedBuild: {
      projects: rows.projects ?? [], versions: rows.projectVersions ?? [], drafts: rows.projectDrafts ?? [],
      sourceDrafts: rows.sourceDrafts ?? [], versionSources: rows.versionSources ?? [],
      sourceSnapshots: rows.sourceSnapshots ?? [], attachmentNames: rows.attachmentNames ?? [],
    },
    savedAsk: {
      conversations: rows.conversations ?? [], drafts: rows.questionDrafts ?? [],
      messages: rows.messages ?? [], importedMessages: rows.importedMessages ?? [],
      ...(includeClips && { clipTranscripts: rows.clipTranscripts ?? [] }),
    },
    savedPreparation: { drafts: rows.preparationDrafts ?? [] },
    savedGrowth: {
      goals: rows.growthGoals ?? [], directions: rows.growthDirections ?? [], evidence: rows.growthEvidence ?? [],
      selfReviews: rows.growthReviews ?? [], shares: rows.growthShares ?? [],
      ...(includeVersions && { selfReviewVersions: rows.growthReviewVersions ?? [] }),
    },
    savedContinuity: {
      planDeferrals: rows.planDeferrals ?? [], earlierClassroomStudies: rows.earlierClassroomStudies ?? [],
      earlierClassroomSubmissions: rows.earlierClassroomSubmissions ?? [],
      stageDrafts: rows.stageDrafts ?? [], stageTransitions: rows.stageTransitions ?? [],
      earlierMentorHistory: rows.earlierMentorHistory ?? [],
      curriculumDrafts: rows.curriculumDrafts ?? [],
    },
  };
}
