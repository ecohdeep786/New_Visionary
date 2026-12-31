import type { ConfigService } from '@nestjs/config';
import { verifyClassroomAccess } from '../classroom/classroom-database';
import { verifySeatRequestAccess } from '../organization/seat-request.service';
import { verifyCohortAccess } from '../organization/cohort.service';
import { verifyOrganizationCurriculumAccess } from '../organization/organization-curriculum.service';
import { verifyOrganizationAnalyticsAccess } from '../organization/organization-analytics.service';
import { verifyOrganizationNotificationsAccess } from '../organization/organization-notifications.service';
import { organizationExportsEnabled } from '../organization/organization-export.contract';
import { verifyExportWorkerHealth, type ExportQueue } from '../privacycore/export-worker';
import { verifyOrganizationExportAccess } from '../organization/organization-export.service';
import { verifyOrganizationAccess } from '../organization/organization.service';
import { verifyCareerAccess } from '../career/career-database';
import { guardianReviewers } from '../guardian/guardian.contract';
import { admissionReviewers } from '../admission/admission.contract';
import { verifyAdmissionAccess } from '../admission/admission-access';
import { connectedInstitutionInvitations } from '../invitations/institution-approval';
import { institutionReviewers, invitationPrivacy } from '../invitations/product-invitation.service';
import { verifyInvitationAccess } from '../invitations/invitation-access';
import { verifyGuardianAccess } from '../guardian/guardian.database';
import { verifyPlanDeferralAccess } from '../continuity/plan-deferrals.service';
import { guardianLearningQueries, learningHistoryStatuses } from '../learning/learning.service';
import { verifyAccountUpdatesAccess } from '../notifications/account-updates.store';
import type { Prisma } from '@prisma/client';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import type { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import type { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import type { ProductProjects } from '../projects/product-projects';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { guideAskEnabled } from '../guide/intelligence-gateway';
import { guideClipsEnabled } from '../guide/guide-clip.contract';
import { verifyGuideClipAccess } from '../guide/guide-clip-store';

type RequiredDependency = 'cloudSql' | 'firestore' | 'cloudStorage';
type ProjectDependency = 'projectSql' | 'projectSourceSql' | 'projectRunSql' | 'projectAppRuntime' |
  'projectCopilotSql' | 'projectDeploymentSql' | 'projectFileSql';
type OptionalDependency = ProjectDependency | 'exportWorkers';
type Dependency = RequiredDependency | OptionalDependency;
type Probe = (signal: AbortSignal) => Promise<void>;

// Coalesce monitoring requests. Keep slow SDK calls single-flight even after
// returning 503, so an outage cannot fill the workspace pool with probes.
export function createReadinessCheck(
  probes: Record<RequiredDependency, Probe> & Partial<Record<OptionalDependency, Probe>>,
  report: (unavailable: Dependency[]) => void,
  { timeoutMs = 4_000, reuseMs = 5_000 } = {},
) {
  let response: Promise<boolean> | undefined;
  let probing = false;
  let reuseUntil = 0;
  let previous: string | undefined;

  return () => {
    if (response && (probing || performance.now() < reuseUntil)) return response;
    probing = true;
    const controller = new AbortController();
    const names = Object.keys(probes) as Dependency[];
    const ready = new Set<Dependency>();
    const checks = Promise.all(names.map(async name => {
      try {
        await probes[name]!(controller.signal);
        ready.add(name);
      } catch {
        // Only the fixed dependency name leaves the probe.
      }
    })).then(() => { probing = false; });

    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<void>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        resolve();
      }, timeoutMs);
    });
    response = Promise.race([checks, deadline]).then(() => {
      clearTimeout(timer);
      reuseUntil = performance.now() + reuseMs;
      const unavailable = names.filter(name => !ready.has(name));
      const state = unavailable.join(',');
      if (state !== previous) {
        previous = state;
        try { report(unavailable); } catch { /* Logging cannot change readiness. */ }
      }
      return unavailable.length === 0;
    });
    return response;
  };
}

export async function checkCloudStorage(
  bucket: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
  object = 'file-01/readiness',
) {
  // Use the Cloud Run workload's access token, with the same deadline as
  // the storage request. The default credential discovery can wait without
  // a timeout on managed compute.
  const identity = await request('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: { 'Metadata-Flavor': 'Google' },
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!identity.ok || identity.headers.get('Metadata-Flavor') !== 'Google') {
    await identity.body?.cancel();
    throw Error('Cloud Storage identity is unavailable.');
  }
  const token = (await identity.json()).access_token;
  if (typeof token !== 'string' || !token) throw Error('Cloud Storage identity is unavailable.');

  // This reserved key is outside the upload key format but inside the
  // runtime's existing object-read prefix. The probe never creates an object.
  const url = new URL('https://storage.googleapis.com/storage/v1/b/' + bucket + '/o/' + encodeURIComponent(object));
  url.searchParams.set('fields', 'kind');
  const result = await request(url, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (result.ok || result.status === 404) {
    const body = await result.json();
    if (result.ok ? body.kind === 'storage#object' : (
      body.error?.code === 404 &&
      body.error?.message === `No such object: ${bucket}/${object}`
    )) return;
  } else {
    await result.body?.cancel();
  }
  throw Error('Cloud Storage is unavailable.');
}

export async function checkWorkspacePreferenceAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    SELECT bool_and(has_column_privilege('account_preferences', column_name, 'SELECT')
      AND has_column_privilege('account_preferences', column_name, 'INSERT')
      AND (column_name = 'uid' OR has_column_privilege('account_preferences', column_name, 'UPDATE'))) AS allowed
    FROM (VALUES ('uid'), ('lastWorkspaceId'), ('revision'), ('updatedAt')) AS required(column_name)`;
  if (!access?.allowed) throw Error('Workspace preferences are unavailable.');
}

export async function checkConsentAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH required(relation, access, names) AS (VALUES
      ('persons', 'SELECT', ARRAY['uid']), ('persons', 'UPDATE', ARRAY['updatedAt']),
      ('deletion_tombstones', 'SELECT', ARRAY['id','uid','resourceType']),
      ('consent_grants', 'SELECT', ARRAY['id','uid','purpose','resourceId','consentVersion','grantedAt','expiresAt','revokedAt']),
      ('consent_grants', 'UPDATE', ARRAY['revokedAt']),
      ('share_grants', 'SELECT', ARRAY['id','uid','purpose','resourceId','consentVersion','revokedAt']),
      ('share_grants', 'UPDATE', ARRAY['revokedAt']),
      ('audit_events', 'SELECT', ARRAY['id']),
      ('audit_events', 'INSERT', ARRAY['id','uid','operation','actorType','actorUid','resourceType','resourceId','outcome','createdAt']),
      ('outbox_events', 'SELECT', ARRAY['id']),
      ('outbox_events', 'INSERT', ARRAY['id','uid','topic','payload','status','createdAt']))
    SELECT bool_and(has_column_privilege(relation, name, access))
      AND has_sequence_privilege('outbox_events_cursor_seq', 'USAGE')
      AND NOT has_table_privilege('consent_grants', 'UPDATE,DELETE,TRUNCATE,TRIGGER')
      AND NOT has_table_privilege('share_grants', 'UPDATE,DELETE,TRUNCATE,TRIGGER') AS allowed
    FROM required CROSS JOIN LATERAL unnest(names) AS columns(name)`;
  if (!access?.allowed) throw Error('Account consent storage is unavailable.');
}

export async function checkSettingsAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH settings(name) AS (VALUES ('interfaceLocale'), ('theme'), ('accent'), ('reducedMotion'), ('largerText'),
      ('settingsSection'), ('profileSection'), ('planSection'), ('lastActivityId')),
      activity(name) AS (VALUES ('id'), ('uid'), ('workspaceId'), ('status')),
      workspace(name) AS (VALUES ('revision'), ('density'), ('digest'), ('draftDensity'), ('draftDigest'), ('updatedAt'))
    SELECT (SELECT bool_and(has_column_privilege('account_preferences',name,'SELECT')
          AND has_column_privilege('account_preferences',name,'INSERT')
          AND has_column_privilege('account_preferences',name,'UPDATE')) FROM settings)
      AND (SELECT bool_and(has_column_privilege('activities',name,'SELECT')) FROM activity)
      AND (SELECT bool_and(has_column_privilege('workspace_preferences',name,'UPDATE')) FROM workspace)
      AND has_table_privilege('workspace_preferences','SELECT')
      AND has_table_privilege('workspace_preferences','INSERT')
      AND NOT has_table_privilege('workspace_preferences','UPDATE,DELETE,TRUNCATE,TRIGGER')
      AND NOT has_column_privilege('workspace_preferences','membershipId','UPDATE') AS allowed`;
  if (!access?.allowed) throw Error('Account settings storage is unavailable.');
}

export async function checkLocalMigrationAccess(tx: Prisma.TransactionClient, includeProjects = false, includeGuide = false,
  includeClasswork = false, includeSeats = false, includeCareer = false) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH tables(name) AS (VALUES ('local_migrations'), ('local_migration_batches'), ('local_migration_items')),
    writable(table_name, column_name) AS (VALUES ('local_migrations','commitCommandId'), ('local_migrations','receiptDigest'),
      ('local_migrations','completedAt'), ('local_migration_batches','appliedAt')),
    log(column_name) AS (VALUES ('id'), ('uid'), ('workspaceId'), ('operation'), ('actorType'), ('resourceType'), ('resourceId'), ('outcome'), ('createdAt'))
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
      AND NOT has_table_privilege(name,'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM tables)
      AND (SELECT bool_and(has_column_privilege(table_name,column_name,'UPDATE')) FROM writable)
      AND (SELECT bool_and(has_column_privilege('audit_events',column_name,'INSERT')) FROM log)
      AND has_column_privilege('audit_events','id','SELECT')
      AND NOT has_any_column_privilege('local_migration_items','UPDATE')
      AND (NOT ${includeProjects} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migration_items') AND conname='local_migration_items_kind_check'
        AND position('projectDrafts' IN pg_get_constraintdef(oid))>0))
      AND (NOT ${includeGuide} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migration_items') AND conname='local_migration_items_kind_check'
        AND position('guideConversations' IN pg_get_constraintdef(oid))>0))
      AND (NOT ${includeClasswork} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migration_items') AND conname='local_migration_items_kind_check'
        AND position('classworkDrafts' IN pg_get_constraintdef(oid))>0
        AND position('classworkStudies' IN pg_get_constraintdef(oid))>0
        AND position('classworkSubmissions' IN pg_get_constraintdef(oid))>0
        AND position('reviewDrafts' IN pg_get_constraintdef(oid))>0
        AND position('preparationDrafts' IN pg_get_constraintdef(oid))>0 AND convalidated))
      AND (NOT ${includeClasswork} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migrations') AND conname='local_migrations_role_check'
        AND position('teacher' IN pg_get_constraintdef(oid))>0 AND convalidated))
      AND (NOT ${includeCareer} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migration_items') AND conname='local_migration_items_kind_check'
        AND position('careerDirections' IN pg_get_constraintdef(oid))>0 AND convalidated))
      AND (NOT ${includeSeats} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migration_items') AND conname='local_migration_items_kind_check'
        AND position('seatRequests' IN pg_get_constraintdef(oid))>0 AND convalidated))
      AND (NOT ${includeSeats} OR EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migrations') AND conname='local_migrations_role_check'
        AND position('organization' IN pg_get_constraintdef(oid))>0 AND convalidated))
      AND (NOT ${includeClasswork} OR (has_table_privilege(to_regclass('earlier_classroom_studies'),'SELECT')
        AND has_table_privilege(to_regclass('earlier_classroom_studies'),'INSERT')
        AND NOT has_any_column_privilege(to_regclass('earlier_classroom_studies'),'UPDATE')
        AND NOT has_table_privilege(to_regclass('earlier_classroom_studies'),'DELETE,TRUNCATE,TRIGGER')
        AND has_table_privilege(to_regclass('earlier_classroom_submissions'),'SELECT')
        AND has_table_privilege(to_regclass('earlier_classroom_submissions'),'INSERT')
        AND NOT has_table_privilege(to_regclass('earlier_classroom_submissions'),'UPDATE,DELETE,TRUNCATE,TRIGGER')
        AND has_column_privilege(to_regclass('earlier_classroom_submissions'),'confirmed_at','UPDATE')
        AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('earlier_classroom_submissions')
          AND attnum>0 AND NOT attisdropped AND attname<>'confirmed_at'
          AND has_column_privilege(attrelid,attname,'UPDATE')))) AS allowed`;
  if (!access?.allowed) throw Error('Device transfer is unavailable.');
}

export async function checkStageTransferAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH tables(name) AS (VALUES ('stage_profile_drafts'), ('stage_transitions'), ('stage_transition_confirmations')),
      edits(name) AS (VALUES ('fields'), ('revision'), ('last_command_id'), ('last_fingerprint'), ('updated_at')),
      original(name) AS (VALUES ('id'), ('uid'), ('workspace_id'), ('original'))
    SELECT (SELECT bool_and(has_table_privilege(to_regclass(name),'SELECT') AND has_table_privilege(to_regclass(name),'INSERT')
      AND NOT has_table_privilege(to_regclass(name),'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM tables)
      AND (SELECT bool_and(has_column_privilege(to_regclass('stage_profile_drafts'),name,'UPDATE')) FROM edits)
      AND (SELECT bool_and(NOT has_column_privilege(to_regclass('stage_profile_drafts'),name,'UPDATE')) FROM original)
      AND NOT has_any_column_privilege(to_regclass('stage_transitions'),'UPDATE')
      AND NOT has_any_column_privilege(to_regclass('stage_transition_confirmations'),'UPDATE')
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('local_migration_items')
        AND conname='local_migration_items_kind_check' AND convalidated
        AND position('stageRecords' IN pg_get_constraintdef(oid))>0) AS allowed`;
  if (!access?.allowed) throw Error('Learning-stage transfer is unavailable.');
}

export async function checkCurriculumDraftAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH edits(name) AS (VALUES ('labels'), ('revision'), ('updated_at'), ('confirmed_at'), ('last_command_id'), ('last_fingerprint')),
      identity(name) AS (VALUES ('id'), ('uid'), ('workspace_id'), ('original'))
    SELECT has_table_privilege(to_regclass('curriculum_drafts'),'SELECT') AND has_table_privilege(to_regclass('curriculum_drafts'),'INSERT')
      AND NOT has_table_privilege(to_regclass('curriculum_drafts'),'UPDATE,DELETE,TRUNCATE,TRIGGER')
      AND (SELECT bool_and(has_column_privilege(to_regclass('curriculum_drafts'),name,'UPDATE')) FROM edits)
      AND (SELECT bool_and(NOT has_column_privilege(to_regclass('curriculum_drafts'),name,'UPDATE')) FROM identity)
      AND EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid=to_regclass('local_migration_items') AND conname='local_migration_items_kind_check'
          AND convalidated AND position('curriculumDrafts' IN pg_get_constraintdef(oid))>0) AS allowed`;
  if (!access?.allowed) throw Error('Earlier curriculum drafts are unavailable.');
}

export async function checkMentorHistoryAccess(tx: Prisma.TransactionClient) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH tables(name) AS (VALUES ('mentor_history_settings'), ('earlier_mentor_records')),
      edits(name) AS (VALUES ('restore_enabled'), ('revision'), ('memory_cleared_at'), ('last_command_id'), ('last_fingerprint')),
      records(name) AS (VALUES ('id'), ('uid'), ('workspace_id'), ('source_id'), ('kind'), ('recorded_at'), ('record'))
    SELECT (SELECT bool_and(has_table_privilege(to_regclass(name),'SELECT') AND has_table_privilege(to_regclass(name),'INSERT')
      AND NOT has_table_privilege(to_regclass(name),'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM tables)
      AND (SELECT bool_and(has_column_privilege(to_regclass('mentor_history_settings'),name,'UPDATE')) FROM edits)
      AND NOT has_column_privilege(to_regclass('mentor_history_settings'),'uid','UPDATE')
      AND NOT has_column_privilege(to_regclass('mentor_history_settings'),'workspace_id','UPDATE')
      AND (SELECT bool_and(NOT has_column_privilege(to_regclass('earlier_mentor_records'),name,'UPDATE')) FROM records)
      AND has_column_privilege(to_regclass('earlier_mentor_records'),'confirmed_at','UPDATE')
      AND has_column_privilege(to_regclass('earlier_mentor_records'),'memory_record','UPDATE')
      AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('local_migration_items')
        AND conname='local_migration_items_kind_check' AND convalidated
        AND position('mentorRecords' IN pg_get_constraintdef(oid))>0) AS allowed`;
  if (!access?.allowed) throw Error('Earlier Guide history is unavailable.');
}

export async function checkProjectContinuityAccess(tx: Prisma.TransactionClient, includeDeviceTransfer = false) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH writable(table_name, column_name) AS (VALUES
      ('activities','revision'), ('activities','status'), ('activities','currentStep'), ('activities','lastCheckpointId'),
      ('activities','lastOpenedAt'), ('activities','updatedAt'), ('activities','completedAt'),
      ('activity_drafts','content'), ('activity_drafts','contentDigest'), ('activity_drafts','revision'), ('activity_drafts','updatedAt')),
    receipt(column_name, readable) AS (VALUES ('id',true), ('commandId',true), ('uid',true), ('workspaceId',true), ('kind',true),
      ('payloadDigest',true), ('status',true), ('resultJson',true), ('attemptedAt',false), ('objectType',false), ('objectId',false),
      ('expectedRevision',false), ('revision',false), ('committedAt',false))
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
      AND NOT has_table_privilege(name,'DELETE,TRUNCATE,TRIGGER'))
      FROM (VALUES ('activities'),('activity_checkpoints'),('activity_drafts')) AS records(name))
      AND (SELECT bool_and(has_column_privilege(table_name,column_name,'UPDATE')) FROM writable)
      AND (SELECT bool_and(has_column_privilege('command_results',column_name,'INSERT') AND
        (NOT readable OR has_column_privilege('command_results',column_name,'SELECT'))) FROM receipt)
      AND NOT has_any_column_privilege('activity_checkpoints','UPDATE')
      AND NOT has_any_column_privilege('command_results','UPDATE')
      AND NOT has_table_privilege('command_results','DELETE,TRUNCATE,TRIGGER')
      AND (NOT ${includeDeviceTransfer} OR has_column_privilege('workspaces','isPersonal','SELECT')) AS allowed`;
  if (!access?.allowed) throw Error('Project continuity is unavailable.');
}

export async function checkGuideAccess(tx: Prisma.TransactionClient, includeDeviceTransfer = false, includeAsk = false) {
  const [access] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH mutable(name) AS (VALUES ('guide_conversations'), ('guide_drafts'), ('guide_workspace_views'), ('teacher_lesson_history')),
    read_only(name) AS (VALUES ('guide_turns'), ('guide_runs'), ('guide_run_events')),
    writable(table_name, column_name) AS (VALUES ('guide_conversations','updatedAt'), ('guide_conversations','archivedAt'),
      ('guide_conversations','title'), ('guide_conversations','titleRevision'),
      ('guide_workspace_views','position'), ('guide_workspace_views','revision'), ('guide_workspace_views','updatedAt'),
      ('teacher_lesson_history','snapshot'), ('teacher_lesson_history','revision'), ('teacher_lesson_history','updated_at'),
      ('guide_drafts','text'), ('guide_drafts','revision'), ('guide_drafts','selectionStart'),
      ('guide_drafts','selectionEnd'), ('guide_drafts','scrollTop'), ('guide_drafts','updatedAt')),
    receipt(column_name, readable) AS (VALUES ('id',true), ('uid',true), ('workspaceId',true), ('commandId',true),
      ('kind',true), ('status',true), ('payloadDigest',true), ('revision',true),
      ('resultJson',false), ('attemptedAt',false), ('committedAt',false))
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT') AND has_table_privilege(name,'INSERT')
      AND NOT has_table_privilege(name,'UPDATE,DELETE,TRUNCATE,TRIGGER')) FROM mutable)
      AND (SELECT bool_and(has_table_privilege(name,'SELECT') AND NOT has_table_privilege(name,'DELETE,TRUNCATE,TRIGGER')
        AND ((${includeAsk} AND name<>'guide_turns') OR NOT has_any_column_privilege(name,'INSERT,UPDATE'))) FROM read_only)
      AND (SELECT bool_and(has_column_privilege(table_name,column_name,'UPDATE')) FROM writable)
      AND NOT EXISTS (SELECT 1 FROM mutable m JOIN pg_attribute a ON a.attrelid=m.name::regclass
        WHERE a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(m.name,a.attname,'UPDATE')
          AND NOT EXISTS (SELECT 1 FROM writable w WHERE w.table_name=m.name AND w.column_name=a.attname))
      AND (SELECT bool_and(has_column_privilege('command_results', column_name, 'INSERT')
        AND (NOT readable OR has_column_privilege('command_results', column_name, 'SELECT'))) FROM receipt)
      AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('guide_conversations')
        AND attname='title' AND NOT attisdropped)
      AND has_table_privilege('guide_device_turns','SELECT')
      AND NOT has_table_privilege('guide_device_turns','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
      AND NOT has_any_column_privilege('guide_device_turns','UPDATE')
      AND (NOT ${includeDeviceTransfer} OR (
        SELECT bool_and(has_column_privilege('guide_device_turns',name,'INSERT'))
          FROM (VALUES ('conversationId'),('deviceFingerprint'),('sequence'),('role'),('text'),('createdAt')) AS columns(name)
      )) AS allowed`;
  if (!access?.allowed) throw Error('Guide continuity is unavailable.');
  if (!includeAsk) return;
  const [ask] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH tables(name) AS (VALUES ('guide_runs'), ('guide_run_events'), ('guide_ask_jobs'), ('guide_ask_worker_health')),
    required(name,column_name,privilege) AS (VALUES
      ('guide_runs','id','INSERT'),('guide_runs','conversationId','INSERT'),('guide_runs','status','INSERT'),
      ('guide_runs','adapterVersion','INSERT'),('guide_runs','draftRevision','INSERT'),
      ('guide_runs','requestDigest','INSERT'),
      ('guide_runs','status','UPDATE'),('guide_runs','updatedAt','UPDATE'),
      ('guide_run_events','runId','INSERT'),('guide_run_events','sequence','INSERT'),('guide_run_events','state','INSERT'),
      ('guide_ask_jobs','run_id','SELECT'),('guide_ask_jobs','cancel_requested','SELECT'),
      ('guide_ask_jobs','run_id','INSERT'),('guide_ask_jobs','request','INSERT'),('guide_ask_jobs','cancel_requested','UPDATE'))
    SELECT NOT EXISTS (SELECT 1 FROM tables WHERE has_table_privilege(name,'DELETE,TRUNCATE,TRIGGER'))
      AND NOT EXISTS (SELECT 1 FROM required WHERE NOT has_column_privilege(name,column_name,privilege))
      AND NOT EXISTS (SELECT 1 FROM tables t JOIN pg_attribute a ON a.attrelid=t.name::regclass
        CROSS JOIN (VALUES ('INSERT'),('UPDATE')) p(privilege)
        WHERE a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(t.name,a.attname,p.privilege)
          AND NOT EXISTS (SELECT 1 FROM required r WHERE r.name=t.name AND r.column_name=a.attname AND r.privilege=p.privilege))
      AND NOT has_column_privilege('guide_ask_jobs','request','SELECT')
      AND has_table_privilege('guide_ask_worker_health','SELECT') AS allowed`;
  if (!ask?.allowed) throw Error('Guide reply queue access could not be confirmed.');
}

export async function checkClassroomGuideSchema(tx: Prisma.TransactionClient) {
  const [present] = await tx.$queryRaw<{ ready: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM pg_index
      WHERE indexrelid=to_regclass('guide_conversations_active_classwork_version_idx')
        AND indrelid=to_regclass('guide_conversations') AND indisvalid AND indisunique) AS ready`;
  if (!present?.ready) throw Error('Assignment conversations are unavailable.');
}

export async function checkPublishedCurriculum(tx: Prisma.TransactionClient, requireProfessional = false) {
  const [catalog] = await tx.$queryRaw<{ published: boolean; professional: boolean; studiesReadable: boolean }[]>`
    WITH catalogue AS NOT MATERIALIZED (
      SELECT r.kind FROM curriculum_releases r
      JOIN subject_master s ON s."curriculumReleaseId"=r.id AND s."isActive"
      JOIN curriculum_sources source ON source.id=s."sourceId" AND source."officialUrl" LIKE 'https://%'
      JOIN book_master b ON b."subjectId"=s.id AND b."isActive"
      JOIN chapter_master c ON c."bookId"=b.id AND c."isActive"
      JOIN topic_master t ON t."chapterId"=c.id AND t.status='active'
      WHERE r.status='published' AND r."isCurrent"
    )
    SELECT EXISTS (SELECT 1 FROM catalogue) AS published,
      (NOT ${requireProfessional} OR EXISTS (SELECT 1 FROM catalogue WHERE kind='professional')) AS professional,
      has_table_privilege(to_regclass('published_topic_studies'), 'SELECT')
        AND NOT has_table_privilege(to_regclass('published_topic_studies'), 'INSERT,UPDATE,DELETE,TRUNCATE') AS "studiesReadable"`;
  if (!catalog?.published) throw Error('Published curriculum is unavailable.');
  if (!catalog.professional) throw Error('Published Professional curriculum is unavailable.');
  if (!catalog.studiesReadable) throw Error('Published study access could not be confirmed.');
}

async function checkLearningIndexes(db: Firestore) {
  const scope = db.collection('visionary_operational_checks/readiness/learningSessions').where('workspaceId', '==', 'readiness');
  const active = scope.where('status', '==', 'active');
  const queries = [scope.where('status', 'in', learningHistoryStatuses), active,
    active.where('loop.phase', 'in', ['explain', 'check']), active.where('practiceActive', '==', true)];
  const checks = await Promise.allSettled(queries.map(query => query.orderBy('updatedAt', 'desc')
    .orderBy(FieldPath.documentId(), 'desc').limit(1).get()));
  if (checks.some(check => check.status === 'rejected')) throw Error('Learning continuity indexes are unavailable.');
}

export function productionReadiness(
  config: ConfigService,
  workspace: WorkspaceRuntimeConnection,
  accounts: FirebaseProductService,
  projects: ProductProjects,
) {
  const projectTransfer = config.get('DATA_LOCAL_MIGRATION_ENABLED') === 'true' &&
    config.get('DATA_CONTINUITY_ENABLED') === 'true' && config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true';
  const transferEnabled = config.get('DATA_LOCAL_MIGRATION_ENABLED') === 'true';
  const guideEnabled = config.get('DATA_GUIDE_ENABLED') === 'true';
  const guideTransfer = guideEnabled && transferEnabled;
  const institutionInvitations = connectedInstitutionInvitations(config);
  const personalExports = config.get('DATA_PRIVACY_EXPORTS_ENABLED') === 'true';
  const organizationExports = organizationExportsEnabled(config);
  const exportQueues: ExportQueue[] = [];
  if (personalExports) exportQueues.push('account');
  if (organizationExports) exportQueues.push('organization');
  return createReadinessCheck({
    async cloudSql() {
      const { client, identity } = workspace.connect();
      await client.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('statement_timeout', '2500', true)`;
        await assertWorkspaceRuntimeIdentity(tx, identity);
        await checkWorkspacePreferenceAccess(tx);
        if (config.get('DATA_CONSENT_ENABLED') === 'true') await checkConsentAccess(tx);
        if (config.get('DATA_PLAN_DEFERRALS_ENABLED') === 'true') await verifyPlanDeferralAccess(tx);
        if (config.get('DATA_WORKSPACE_SETTINGS_ENABLED') === 'true') await checkSettingsAccess(tx);
        const classroomEnabled = config.get('DATA_CLASSROOM_ENABLED') === 'true';
        if (transferEnabled) {
          await checkLocalMigrationAccess(tx, projectTransfer, guideTransfer, classroomEnabled,
            config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') === 'true', config.get('DATA_CAREER_ENABLED') === 'true');
          await checkStageTransferAccess(tx);
          await checkMentorHistoryAccess(tx);
          await checkCurriculumDraftAccess(tx);
        }
        if (guideEnabled) await checkGuideAccess(tx, guideTransfer, guideAskEnabled(config));
        if (guideClipsEnabled(config)) await verifyGuideClipAccess(tx);
        if (classroomEnabled) await verifyClassroomAccess(tx);
        if (guideEnabled && classroomEnabled) await checkClassroomGuideSchema(tx);
        if (config.get('DATA_ORGANIZATION_ENABLED') === 'true') await verifyOrganizationAccess(tx);
        if (config.get('DATA_ORGANIZATION_SEAT_REQUESTS_ENABLED') === 'true') await verifySeatRequestAccess(tx);
        if (config.get('DATA_ORGANIZATION_COHORTS_ENABLED') === 'true') await verifyCohortAccess(tx);
        if (config.get('DATA_ORGANIZATION_CURRICULUM_ENABLED') === 'true') await verifyOrganizationCurriculumAccess(tx);
        if (config.get('DATA_ORGANIZATION_ANALYTICS_ENABLED') === 'true') await verifyOrganizationAnalyticsAccess(tx);
        if (config.get('DATA_ORGANIZATION_NOTIFICATIONS_ENABLED') === 'true') await verifyOrganizationNotificationsAccess(tx);
        if (organizationExports) await verifyOrganizationExportAccess(tx);
        if (config.get('DATA_CAREER_ENABLED') === 'true') {
          await verifyCareerAccess(tx, guideEnabled, config.get('DATA_CAREER_REVIEW_VERSIONS_ENABLED') === 'true');
        }
        if (config.get('DATA_ADMISSION_ENABLED') === 'true') {
          admissionReviewers(config);
          await verifyAdmissionAccess(tx);
        }
        if (institutionInvitations) {
          institutionReviewers(config);
          await verifyInvitationAccess(tx);
        }
        if (config.get('DATA_GUARDIAN_ENABLED') === 'true') {
          guardianReviewers(config);
          await verifyGuardianAccess(tx);
        }
        if (config.get('DATA_NOTIFICATIONS_ENABLED') === 'true') await verifyAccountUpdatesAccess(tx, 'notifications');
        if (config.get('DATA_SUPPORT_CASES_ENABLED') === 'true') await verifyAccountUpdatesAccess(tx, 'support');
        if (config.get('DATA_PERSONAL_CURRICULUM_ENABLED') === 'true') {
          await checkPublishedCurriculum(tx, config.get('DATA_PROFESSIONAL_CURRICULUM_REQUIRED') === 'true');
        }
      }, { maxWait: 1_500, timeout: 3_000 });
    },
    async firestore() {
      await accounts.confirmDatabaseIdentity();
      const db = accounts.getDatabase();
      if (institutionInvitations) await invitationPrivacy(config, accounts).validatePolicy();
      if (config.get('DATA_ADMISSION_ENABLED') === 'true') {
        await db.collection('visionary_accounts').where('admissionCase.reference', '==', 'admission_readiness_probe').limit(1).get();
      }
      if (config.get('DATA_CONTINUITY_ENABLED') === 'true') await checkLearningIndexes(db);
      else await db.doc('visionary_operational_checks/readiness').get();
      if (config.get('DATA_GUARDIAN_ENABLED') === 'true') {
        const sessions = db.collection('visionary_accounts/visionary_readiness/learningSessions');
        await Promise.all(guardianLearningQueries(sessions, 'visionary_readiness',
          '2000-01-01T00:00:00.000Z', '2000-01-02T00:00:00.000Z').map(query => query.get()));
      }
    },
    ...(config.get('DATA_CONTINUITY_ENABLED') === 'true' ? {
      async projectSql() {
        const client = await projects.continuityConnection();
        await client.$transaction(async tx => {
          await tx.$queryRaw`SELECT set_config('statement_timeout', '2500', true)`;
          await checkProjectContinuityAccess(tx, projectTransfer);
        }, { maxWait: 1_500, timeout: 3_000 });
      },
    } : {}),
    ...(config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true' ? {
      async projectSourceSql() { await projects.checkSourceAccess(); },
    } : {}),
    ...(config.get('DATA_BUILD_RUNS_ENABLED') === 'true' ? {
      async projectRunSql() { await projects.checkRunAccess(); },
    } : {}),
    ...(config.get('DATA_BUILD_APPS_ENABLED') === 'true' ? {
      async projectAppRuntime(signal) { await projects.checkBuildAppRuntime(signal); },
    } : {}),
    ...(config.get('DATA_BUILD_COPILOT_ENABLED') === 'true' ? {
      async projectCopilotSql() { await projects.openCopilot(); },
    } : {}),
    ...(config.get('DATA_BUILD_DEPLOYMENTS_ENABLED') === 'true' ? {
      async projectDeploymentSql() { await projects.checkDeploymentAccess(); },
    } : {}),
    ...(config.get('DATA_PROJECT_UPLOADS_ENABLED') === 'true' || config.get('DATA_PROJECT_DOWNLOADS_ENABLED') === 'true' ? {
      async projectFileSql() {
        if (config.get('DATA_PROJECT_UPLOADS_ENABLED') === 'true') await projects.openUploads();
        if (config.get('DATA_PROJECT_DOWNLOADS_ENABLED') === 'true') await projects.openDownloads();
      },
    } : {}),
    ...(exportQueues.length ? {
      async exportWorkers() {
        await accounts.confirmDatabaseIdentity();
        await verifyExportWorkerHealth(accounts.getDatabase(), exportQueues);
      },
    } : {}),
    async cloudStorage(signal) {
      const { project } = workspaceCloudSqlTarget(config);
      const bucket = config.get<string>('DATA_PROJECT_UPLOAD_BUCKET');
      if (bucket !== project + '-file-quarantine') throw Error('Cloud Storage binding is unavailable.');
      await checkCloudStorage(bucket, signal);
      if (exportQueues.length) {
        const exportsBucket = config.get<string>('DATA_PRIVACY_EXPORT_BUCKET');
        if (exportsBucket !== project + '-privacy-exports') throw Error('Private export bucket binding is unavailable.');
        if (personalExports) await checkCloudStorage(exportsBucket, signal, fetch, 'account-exports/v1/readiness');
        if (organizationExports) await checkCloudStorage(exportsBucket, signal, fetch, 'organization-exports/v1/readiness');
      }
    },
  }, unavailable => console.log(JSON.stringify({
    event: 'product.dependencies.readiness',
    status: unavailable.length ? 'unavailable' : 'ready',
    unavailable,
  })));
}
