import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backend = 'backend/upstream/backend/src/';
const target = 'integration/contracts/operation-authority.v1.json';
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const controllerFiles = [
  'learning/learning-history.controller.ts',
  'migration/local-migration.controller.ts',
  'guide/guide.controller.ts', 'guide/intelligence-status.controller.ts',
  'auth/firebase-product/firebase-product.controller.ts', 'auth/firebase-product/account.controller.ts',
  'billing/billing.controller.ts', 'feedback/feedback.controller.ts',
  'learning/learning-resume.controller.ts', 'learning/learning-practice.controller.ts', 'learning/learning-examples.controller.ts', 'learning/library.controller.ts', 'learning/personal-curriculum.controller.ts', 'learning/learning.controller.ts', 'learning/knowledge-projection.controller.ts',
  'workspaces/personal-workspace.controller.ts', 'privacycore/privacy-policy.controller.ts', 'privacycore/privacy-jobs.controller.ts', 'organization/organization.controller.ts', 'organization/seat-request.controller.ts', 'organization/cohort.controller.ts', 'invitations/product-invitation.controller.ts',
  'consent/product-consent.controller.ts',
  'projects/projects.controller.ts', 'workspaces/workspace-membership.controller.ts', 'classroom/classroom.controller.ts',
  'career/career.controller.ts', 'career/portfolio.controller.ts',
  'notifications/notification.controller.ts', 'notifications/support.controller.ts',
  'overview/overview.controller.ts', 'continuity/activity.controller.ts',
  'continuity/continuity-query.controller.ts',
  'preferences/account-preference.controller.ts',
  'preferences/workspace-preference.controller.ts',
].map(file => backend + file);
const provenanceFiles = [...controllerFiles, ...[
  'auth/firebase-product/firebase-product.module.ts', 'auth/firebase-product/request-authority.ts',
  'auth/firebase-product/firebase-product.service.ts', 'auth/firebase-product/account-storage.ts',
  'auth/firebase-product/session-policy.ts', 'auth/firebase-product/identity-admission.ts',
  'continuity/activity.contract.ts', 'continuity/activity.service.ts',
  'continuity/continuity-query.service.ts', 'learning/learning-workspace-access.ts',
  'platform/product-json.ts',
  'preferences/account-preference.service.ts',
  'preferences/account-preference.store.ts',
  'preferences/preference-contract.ts',
  'migration/local-migration.contract.ts', 'migration/local-migration.service.ts',
  'guide/guide.contract.ts', 'guide/guide.service.ts', 'guide/classwork-guide-source.ts', 'guide/intelligence-gateway.ts',
  'career/career-contract.ts', 'career/career-database.ts', 'career/career.service.ts', 'career/portfolio.service.ts',
  'notifications/account-updates.contract.ts', 'notifications/account-updates.store.ts',
  'notifications/notification.service.ts', 'notifications/classroom-notifications.ts', 'notifications/support.service.ts',
  'projects/project-source-contract.ts', 'projects/project-sources.ts', 'projects/project-source-authority.ts',
  'projects/project-runs.ts', 'projects/project-run-authority.ts',
  'projects/project-deployments.ts', 'projects/project-deployment-authority.ts',
  'classroom/classroom-contract.ts', 'classroom/classroom-database.ts', 'classroom/classroom-scope.ts',
  'classroom/classroom.service.ts', 'classroom/classwork.service.ts', 'classroom/classroom-home.service.ts',
  'classroom/classroom-gradebook.service.ts', 'classroom/classwork-study.service.ts', 'classroom/classroom-curriculum.ts', 'classroom/classroom-teaching.service.ts',
  'billing/billing.service.ts', 'billing/billing.repository.ts', 'billing/razorpay.provider.ts',
  'feedback/feedback.service.ts', 'learning/library-read.ts', 'learning/library-access.ts', 'learning/topic-reading.ts', 'learning/library-reading-position.ts',
  'learning/learning-resume.contract.ts', 'learning/learning-example-practice.ts', 'publication/topic-readings.ts', 'learning/learning.service.ts', 'learning/learning.contract.ts',
  'learning/personal-curriculum.service.ts', 'learning/curriculum-selection.ts', 'learning/curriculum-bundle.ts',
  'learning/knowledge-projection.service.ts', 'workspaces/personal-workspace.service.ts',
  'workspaces/workspace-sql-target.ts', 'data/migration-identities.ts',
  'consent/product-consent.service.ts', 'workspaces/workspace.repository.ts',
  'projects/project-upload-authority.ts', 'projects/read-project-part.ts', 'projects/inspection-wakeup.ts', 'file/project-inspection-queue.ts', 'file/quarantine-storage.gcs.ts', 'projects/project-upload-receipt.ts', 'file/upload.service.ts', 'file/cloud-run-inspection.ts',
  'projects/project-service.ts', 'projects/product-projects.ts', 'projects/project-types.ts', 'file/file-store.sql.ts',
  'consent/delivery-grant.ts', 'projects/saved-file-delivery.ts', 'projects/revision-files.ts', 'file/original-storage.gcs.ts', 'file/manifest-store.ts',
  'overview/overview.service.ts', 'overview/overview-projections.ts', 'overview/overview-types.ts',
  'overview/product-overview.store.ts', 'overview/postgres-overview.store.ts',
  'invitations/product-invitation.service.ts', 'invitations/invitation.service.ts', 'invitations/invitation-store.ts', 'invitations/institution-approval.ts',
  'organization/organization.contract.ts', 'organization/organization.service.ts', 'organization/seat-request.contract.ts', 'organization/seat-request.service.ts', 'organization/cohort.contract.ts', 'organization/cohort.service.ts',
  'privacycore/privacy-jobs.service.ts', 'privacycore/privacy-jobs.store.ts', 'privacycore/privacy-export.gcs.ts', 'privacycore/main-privacy-worker.ts',
  'privacycore/privacy-policy.service.ts', 'privacycore/privacy-policy.ts', 'privacycore/privacy-preservation-policy.v1.json',
  'workspaces/provision-types.ts', 'workspaces/provision-store.ts', 'workspaces/firestore-provision-links.ts',
  'workspaces/workspace-membership.service.ts', 'workspaces/membership-revision.ts', 'workspaces/workspace-runtime-identity.ts',
  'overview/workspace-runtime-connection.ts', 'workspaces/workspace-provisioner.ts', 'main-auth.ts',
  'main-product.ts', 'platform/production-http.ts', 'platform/production-readiness.ts',
].map(file => backend + file), 'integration/contracts/product-surface-review.json',
  'integration/contracts/request-limits.v1.json', 'integration/contracts/v1/openapi.json'];

const profile = (actor, workspace, object, source, consent, stores, state = 'observed') => ({ actor, workspace, object, source, consent, stores, state });
export const profiles = {
  classroomTeachingRead: profile('Current verified expected account, onboarded adult teacher, classroom runtime enabled and per-account read budget', 'Current teacher workspace, SQL class ownership and active learner enrollment with membership and deletion checks', 'Learner directory pages contain the enrollment display name and class. Review queue pages contain pending submissions and whether a review draft exists', 'Submission titles and timestamps come from the immutable submitted revision', 'Class membership permits teacher review of assigned submissions within the owned class. Private responses and study stay outside the directory and queue', ['classroom', 'auth']),
  classroomCurriculumRead: profile('Verified onboarded adult teacher or currently enrolled learner, enabled classroom runtime and per-account read budget', 'Current workspace and account scope, with class ownership or active enrollment for the class library', 'The teacher catalogue reads current published releases. A class library returns each authorized assignment and its exact published version', 'The source link is resolved against the original curriculum digest. A withdrawn or changed source appears unavailable', 'The source link grants no access to private learner work or licensed passage text', ['classroom', 'curriculum', 'auth']),
  deviceTransfer: profile('Verified device session, expected UID, consented manifest and request budgets. Writes require exact Origin and CSRF.', 'The transfer checks current personal workspace ownership and the account role before writes and readback.', 'Batches reserve fixed digests and stable object IDs. Only the account can read its transfer and lesson drafts.', 'Private device lesson drafts retain their saved fields without establishing a verified assessment or a published source.', 'Explicit review and transfer to the same authenticated owner. Cloud readback is required before device cleanup.', ['auth', 'overview', 'learning']),
  guideRead: profile('Current device session, expected account and bounded history request.', 'Scope requires current account and workspace membership including deletion checks. Classwork also requires active enrollment and class host scope.', 'Read bounded, owner-only conversations, immutable turns and run events from the bound SQL workspace.', 'Pinned context is checked against its owning lesson, published curriculum or assignment version.', 'Membership never shares another person’s conversation.', ['auth', 'overview', 'learning', 'classroom']),
  guideWrite: profile('Current device session, expected account, Origin and CSRF with per-UID admission.', 'Current workspace membership, private conversation owner and any linked classroom enrollment checked before commit.', 'Draft revision preconditions and stable command receipts protect retries, concurrent edits and archive.', 'Classroom study admits assignment conversations. Guide creation admits verified lesson and curriculum references.', 'Draft writes retain the composer position. Receipts contain revision and identifiers.', ['auth', 'overview', 'learning', 'classroom']),
  guideRuntime: profile('Current session and expected UID. Turn and voice commands require Origin and CSRF.', 'Turn and voice attempts require current workspace membership. Turns additionally require the private conversation owner.', 'Capability observation and typed runtime unavailability preserve the existing draft.', 'No source or audio is accepted by a disconnected runtime.', 'Provider, model consent and voice permissions remain separate activation requirements.', ['auth', 'overview', 'learning']),
  learningHistoryRead: profile('Verified device session and expected account with a bounded read budget', 'The server verifies personal workspace ownership before and after the read', 'Returns the current account’s saved sessions ordered by update time and session ID', 'Returns titles or concept references, phases and timestamps without learner answers', 'Private learning history', ['learning', 'overview', 'auth']),
  public: profile('Anonymous public caller; no authenticated identity inferred', 'No workspace grant', 'Public methods/catalog/static status only', 'No private content/source access', 'No private-data consent inferred', ['none']),
  csrf: profile('Anonymous bootstrap; random CSRF cookie/token is not identity', 'No workspace grant', 'Current browser CSRF cookie only', 'Not applicable', 'Not consent to product/provider processing', ['none']),
  exchange: profile('Firebase-verified ID token, current identity admission and rate limits; existing cookie/device binding retained', 'Onboarding role/preferences grant no verified membership', 'Verified UID account/session/device; current session-policy epoch/cutoff', 'No educational source grant', 'No guardian or model-processing consent inferred', ['auth']),
  sessionRead: profile('Verified current session and device. Ordinary /me does not require expected-account header. Private project and library capability reads require passive=1 and expected-account match.', 'No workspace membership inferred', 'Server-derived UID profile only', 'No source grant', 'No relationship consent inferred', ['auth']),
  ownerRead: profile('Verified current session/device and compared X-Visionary-Account hint', 'Account-level only; no workspace grant', 'UID-derived account/device/invoice records and bounded approved preservation-policy reference; cursors stay within owner collection; policy reference grants no permissions', 'No educational source grant', 'No staff/guardian/payer-to-learning grant', ['auth', 'billing']),
  overviewRead: profile('Verified current session/device, expected-account match and bounded per-UID read budget; passive read', 'Current SQL workspace owner or current MEMBER/ADMIN/GUEST; forged non-owner OWNER membership and erased workspace/owner denied', 'Own SQL subject records only; bounded owner/stream cursor pages, allowlisted fields, person tombstone recheck around Firestore account read; no raw results/errors/network fields', 'No source bytes, publication rights or mastery established', 'Consent status only, never a new grant or renewed sharing; unavailable stores return no partial record', ['overview', 'auth', 'billing']),
  ownerWrite: profile('Verified current session/device, expected-account match, exact Origin and CSRF; rate limits', 'Self-reported role/workspace preferences are not membership', 'UID-owned profile/onboarding with transaction session-version check', 'No educational source grant', 'No guardian/organization proof inferred', ['auth']),
  logout: profile('Exact Origin/CSRF; device lookup plus expected UID OR matching cookie hash; no-op for absent/invalid device', 'No workspace grant', 'Only selected device/session revocation and cookie cleanup; not ordinary full-session authentication', 'Not applicable', 'No grant; revocation only', ['auth']),
  logoutAll: profile('Enabled action, verified session cookie/device binding and expected UID; transaction epoch and replay checks', 'No workspace grant', 'Current UID session-policy epoch/cutoff, device/session revocation and auth events', 'Not applicable', 'No grant; revocation only', ['auth']),
  billingRead: profile('Verified current session/device plus expected-account match; passive read', 'Billing account, not educational workspace', 'Current UID billing/test and owner invoice; Family invitation reads also match verified payer email/expiry/status', 'No educational source access', 'Family billing benefit is not guardian/learning-data consent', ['billing', 'auth']),
  billingWrite: profile('Browser writer helper requires current session/device/account, Origin/CSRF and billing rate limit', 'No educational workspace grant', 'Server UID payer/test subscription or owned Family seats; recipient acceptance checks addressed verified email and current seat state', 'No educational source access', 'Billing agreement/seat acceptance does not prove guardian relationship', ['billing', 'auth']),
  billingJob: profile('Configured reconciliation credential checked by provider.authorizeReconciliation; browser cookies are insufficient', 'No caller-selected tenant/workspace grant', 'Server due queue, UID-owned test billing and transactional leases; bounded reconciliation', 'No learning source access', 'No private educational access or support impersonation', ['billing']),
  billingWebhook: profile('HMAC over exact raw bytes, bounded event ID/digest; test merchant mapping; no browser CSRF requirement', 'No caller-selected workspace/UID', 'Server subscription/payment mapping, deduplicated provider event and due queue; unmapped event grants nothing', 'No educational source access', 'Provider event is not guardian/learning consent', ['billing']),
  feedbackRead: profile('Current session/device and expected-account match', 'Account-level only', 'Only UID-owned feedback page; bounded UUID cursor; no operator listing', 'No source/private lesson disclosure grant', 'Feedback is not training consent or an emergency/support case', ['feedback']),
  feedbackWrite: profile('Current session/device/account, exact Origin/CSRF; service admission and command identity', 'Account-level only', 'Only UID-owned optional feedback, command receipt and counters', 'No source grant', 'No automatic Jira export, model training or staff/guardian read', ['feedback']),
  projectDownload: profile('Verified expected account, session, eligible adult and explicit download capability; session and profile rechecked after object read', 'Current SQL membership and deletion state before and after reading private bytes', 'Project owner and selected revision must retain the same scanned original generation, size, type and digest through delivery', 'Only the owner’s version-pinned project file; no catalog or publication authority', 'The same active SQL downloads-purpose grant and policy edition must cover the subject and exact file before and after storage I/O. A downloaded copy remains with the recipient', ['projects','projectFiles','auth']),
  projectUploadRead: profile('Verified current session, account and eligible adult profile; private upload gate and read budget', 'Current workspace membership and project ownership in SQL', 'Only the project binding exposes upload progress; original status requires an eligible worker receipt', 'Private file metadata confers no curriculum rights', 'No learning or sharing permission granted', ['projects','projectFiles','auth']),
  projectUploadWrite: profile('Verified account, exact Origin and CSRF; eligible adult profile and per-account budget', 'Every transfer is bound to the current project, owner and workspace', 'Idempotent intent; bounded uncompressed parts, generation checks and server offsets; worker owns original promotion', 'Quarantined project bytes have no curriculum authority', 'No sharing or model use inferred', ['projects','projectFiles','auth']),
  activityRead: profile('Current verified session and expected account, onboarded adult, enabled project continuity and per-account read budget', 'Current non-guest membership and tombstone checks inside the dedicated project runtime transaction', 'Current owner and workspace must match the existing private project and activity on read, including draft read', 'Checkpoint coordinates and private project metadata carry no curriculum or source grant', 'The current owner alone can read their draft. No membership, sharing or model-processing grant follows', ['continuity', 'auth']),
  activityWrite: profile('Current verified session and expected account, onboarded adult, exact Origin and CSRF, enabled project continuity and per-account budget', 'Current non-guest membership checked with workspace and deletion locks in the dedicated project runtime transaction', 'Every command rechecks the private project and scoped activity, including replay. The receipt pins the whole command, expected revision and committed checkpoint', 'The draft references the exact current project revision and carries no source or publishing grant', 'Private user draft. No guardian, employer, model processing or deployment access follows', ['continuity', 'auth']),
  projectRead: profile('Verified session, active device, expected account, onboarded adult and per-account read budget', 'Current SQL workspace authority and deletion checks within the read transaction', 'Only the current account and workspace can read project metadata and saved revisions', 'Private authored documents require no curriculum publication', 'Reading personal work grants no downstream sharing or model permission', ['projects','auth']),
  projectWrite: profile('Verified session, device, expected account, exact origin, CSRF, onboarded adult and command budget', 'Current SQL workspace authority checked under row locks', 'Owner-scoped creation receipt or revision-fenced append with canonical replay and restore checks', 'Manually authored private documents are separate from licensed curriculum', 'A private save grants no sharing, ingestion or model permission', ['projects','auth']),
  classroomRead: profile('Current verified expected account, onboarded adult, enabled classroom runtime and per-account read budget', 'SQL current viewer workspace, class owner workspace and enrollment are checked with membership and deletion locks', 'Teacher owns the class and sees submitted work only. Enrolled learners see published assignments, their own drafts and released reviews', 'Instructions, deadlines and scoring criteria come from the pinned assignment version', 'Explicit class enrollment permits access to authorized records. Private feedback and criterion scores stay with the teacher until release', ['classroom', 'auth']),
  classroomWrite: profile('Current verified expected account, onboarded adult, exact Origin and CSRF, enabled runtime and per-account command budget', 'Current class owner and enrollment are checked while SQL locks the affected workspace and person records', 'Version-fenced private drafts, explicit immutable publish, submit, review and scoped idempotency receipts commit in PostgreSQL', 'Publication pins the deadline and rubric. The server scores the grade from the rubric attached to the submitted revision', 'Enrollment permits access to classwork. Feedback, released points and the published criterion breakdown reach the learner on explicit release', ['classroom', 'auth']),
  classroomStudyRead: profile('Current verified expected learner account, eligible adult and per-account read budget', 'Current learner workspace, class owner workspace and enrollment are verified in the scoped transaction', 'Only the learner who owns the submission may read its question draft, practice position and attempts', 'Read is pinned to the assignment version. Unanswered practice carries no answer index or explanation', 'No teacher, guardian, employer or model-provider disclosure', ['classroom', 'auth']),
  classroomStudyWrite: profile('Current verified expected learner account, eligible adult, exact Origin and CSRF and per-account write budget', 'Current enrollment and both workspace scopes are verified under canonical locks', 'Save, answer and retry use revision-fenced commands in the learner’s own submission scope', 'An answer is scored from the saved choice and immutable published practice question. An earlier assignment version is read-only', 'The attempt and question stay private and do not affect teacher grades or provider data', ['classroom', 'auth']),
  classroomStudyGuide: profile('Current verified learner account, active Classroom and Guide, exact Origin and CSRF and per-account write budget', 'Current enrollment and both workspace scopes are verified under canonical locks', 'The learner opens their own versioned conversation using an idempotent command. The first draft uses the confirmed study revision', 'The context pins the submission and its immutable published assignment version', 'Only the learner’s private question can seed the Guide draft. The receipt contains identifiers, never draft text', ['classroom', 'auth']),
  careerRead: profile('Verified expected adult professional and bounded read budget', 'Owner or current member in the selected workspace', 'Lists owner-only goals, evidence and self-review drafts', 'Sources use owned saved lesson or Build revision coordinates', 'Company membership does not authorize another person’s career work', ['career','projects','learning','auth']),
  accountNotifications: profile('Verified current account with a bounded read or write budget. Writes require exact Origin and CSRF.', 'Current classroom host and enrollment scope determines delivery and object access.', 'Read markers and saved inbox views belong to the account. Bulk read uses a visible boundary.', 'Submission events use pinned assignment titles and classroom routes without response or grade contents.', 'Per-person visibility is checked again after classroom or workspace access changes.', ['accountUpdates','classroom','auth']),
  accountSupport: profile('Verified current account with a bounded read or write budget. Writes require exact Origin and CSRF.', 'Case creation checks the optional active workspace reference. Case reads and writes require owner UID.', 'Message order and saved draft revision advance together with a replay-safe command receipt.', 'Case context contains a server request reference and an optional workspace identifier.', 'Support drafts and messages remain outside learning analytics and provider requests.', ['accountUpdates','auth']),
  careerWrite: profile('Verified expected adult professional, exact Origin and CSRF and bounded write budget', 'Current workspace scope checked under canonical locks', 'Revision-fenced goal and review saves and idempotent evidence receipts', 'Only an owned Build revision or saved lesson can be linked', 'The receipt carries identifiers and revisions', ['career','projects','learning','auth']),
  portfolioOwnerRead: profile('Verified expected adult professional with bounded read budget', 'Current owning workspace scope', 'Reads owner share history or an exact saved preview', 'Preview contains the saved description and authored source files', 'The preview grants no recipient permissions', ['career','projects','auth']),
  portfolioRead: profile('Verified expected account with per-account read budget', 'Original owner and sharing workspace scope are current', 'Reads an active share addressed to the verified recipient UID or its owner', 'The snapshot digest pins the saved project revision', 'Revocation prevents subsequent reads', ['career','auth']),
  portfolioWrite: profile('Verified expected adult professional, exact Origin and CSRF and bounded command budget', 'Current private project ownership and workspace scope confirmed', 'Idempotent grant for one preview digest or revocation of an owned link', 'Snapshot contains the selected saved description and authored source files', 'The grant binds a provider-verified recipient UID', ['career','projects','auth']),
  projectRunRead: profile('Current expected account and device, eligible profile and read budget', 'Current workspace membership and project owner confirmed inside the SQL transaction', 'Run status, immutable revision identity and bounded, ordered log cursors are read from SQL', 'Console output and static preview are private to the owning project', 'The run can be reopened on an independently authenticated device', ['projects','auth']),
  projectDeploymentRead: profile('Current expected account, eligible profile, verified device and read budget', 'Current workspace membership and private project owner checked for every history, review and artifact read', 'The active ordinal and pinned historical artifacts are read from append-only SQL records with a verified digest', 'The rendered release stays inside an authenticated sandboxed viewer', 'A release link grants no independent access', ['projects','auth']),
  projectDeploymentWrite: profile('Current expected account and device, eligible profile, CSRF, exact origin and command budget', 'Current private project and workspace authority checked while preparing or confirming a review', 'An explicit confirmation consumes one review of a pinned artifact. The project head and active deployment must match the review.', 'Rollback creates a new immutable record from the reviewed prior artifact', 'Private preview publication carries no public or provider authority', ['projects','auth']),
  projectRunWrite: profile('Expected account, current device, eligible profile, exact origin and CSRF', 'Current workspace and private project owner checked on admission, replay and cancellation', 'UUIDv4 receipt binds the saved revision and source digest. Separate worker leases fence status, output and preview writes.', 'The runner accepts scoped source snapshots and provides an offline JavaScript and static HTML profile', 'Execution grants no deployment, sharing or model authority', ['projects','auth']),
  projectSourceRead: profile('Current expected account, device session, adult onboarding and per-account read budget', 'Current workspace permission and private project ownership checked under row locks', 'A bounded file tree and one selected file resolve from a scoped draft or an exact immutable revision', 'File paths, contents and selections belong to the authorized private project', 'Reading code grants no execution or distribution capability', ['projects','auth']),
  projectSourceWrite: profile('Current expected account, device session, exact origin and CSRF, adult onboarding and command budget', 'Current workspace permission and private project ownership checked again on command replay', 'Stable receipts and a two-revision precondition protect the mutable file tree. Saving a project version pins its complete source digest.', 'Every text draft follows the portable path, size and count contracts', 'Authored source remains private to the account and separate execution and deployment authorities are required', ['projects','auth']),
  libraryRead: profile('Current verified session/device, expected account and per-UID read budget', 'Live workspace membership and tombstone checks in the same SQL snapshot', 'Bounded navigation for the workspace and role. Only approved titles and edition metadata are returned.', 'Current release, source lineage, independent review, licensed grant, expiry and edition pin', 'Workspace grant permits reading metadata only', ['overview','auth']),
  libraryPositionRead: profile('Current verified session/device, expected account and bounded read budget', 'Live membership and tombstones in the reading transaction', 'Account, workspace and locale scope the latest reading checkpoint', 'Rechecks the exact passage with the current edition and source permission. Loses the pointer on withdrawal.', 'Private reading position', ['overview','auth']),
  libraryPositionWrite: profile('Current verified session/device, expected account, exact Origin and CSRF, bounded write budget', 'Live membership and tombstones in the reading transaction', 'An owned reading checkpoint and opaque command receipt commit together with expected revision', 'Rechecks the current edition and passage before each save or replay', 'Private reading position', ['overview','auth']),
  curriculumRead: profile('Current verified session/device, expected account and per-UID read budget', 'Current personal workspace membership and deletion checks; shared organization workspaces do not inherit the learner context', 'Only the current published release resolved from the Firestore onboarding profile; every opaque node must belong to that release', 'Official source URL, hash, medium, academic year and verification date; missing coverage returns preparation, never a common-board substitute', 'Optional subject interests are not enrollment, translation or mastery evidence', ['curriculum','overview','auth']),
  curriculumPrepare: profile('Current verified session/device/account, exact Origin/CSRF and per-UID command budget', 'Current personal workspace membership and deletion checks; no organization or guardian scope inferred', 'One idempotent preparation request per UID, personal workspace and missing selection; no fake chapter/topic/concept records', 'Missing coverage is recorded with its actual context; publishing a matching current release resolves it without moving learning evidence', 'Requesting preparation is not enrollment, publication consent or model processing', ['curriculum','overview','auth']),
  curriculumProgress: profile('Current verified session/device and expected account with a per-UID budget; exact Origin/CSRF for the command', 'Current personal workspace membership and deletion checks are repeated before the stored place is read or moved', 'One account document per personal workspace holds only an opaque node reference; the same node is a no-op and only a chapter, topic or concept of the current release can be saved', 'Titles and ancestry are always re-derived from the current published release; a node retired by a newer release leaves no saved place', 'A saved place is not completion, mastery, attendance or assessment evidence and grants no publication, sharing or model-processing permission', ['curriculumPlace','curriculum','overview','auth']),
  learningResumeRead: profile('Verified UID and current expected device session with a bounded owner read budget', 'Current personal workspace authority is rechecked before and after the Firestore read', 'Reads the scoped session, position and private selection under the same verified UID', 'Offers the current retained prompt and choices only when the check remains open. Answer-key data stays in the assessment store', 'Owner-only learning state', ['learning', 'overview', 'auth']),
  learningPracticeRead: profile('Verified current device session and expected account with a per-UID budget', 'Personal owner membership rechecked around the bounded Firestore page', 'Active due sessions in the current UID scope with a bounded sorted cursor', 'Returns session references, recorded phases and the latest unfinished authored practice round without answers', 'Owner-only learning state', ['learning', 'overview', 'auth']),
  learningExampleStart: profile('Verified current device session and expected account, exact Origin and CSRF, per-UID budget', 'Current personal owner membership is rechecked around the Firestore transaction', 'Only the Firebase emulator test runtime can create or replay an allowlisted fixture session', 'The response contains the fixture session without check answers', 'Owner-only emulator test state', ['learning', 'overview', 'auth']),
  learningPersonalAssessment: profile('Verified current device session and expected account, exact Origin and CSRF, per-UID budget', 'Current personal owner membership checked before and after scoring', 'Canonical assessment uses the current check, pinned source and rubric references, teaching revision and idempotent receipt', 'Returns the bounded verdict and receipt without the retained answer key', 'Owner-only learning state', ['learning', 'overview', 'auth']),
  continuityNextRead: profile('Verified UID and current expected device session with a bounded account read budget', 'Current SQL workspace access checked before and after selection. Learning retains the personal owner check. Class work requires current enrolled learner or owning teacher authority', 'Selects the latest authorized saved lesson, project, Ask draft or classroom edit, preferring current workspace. Returns current scoped classroom queue and teacher totals', 'Bounded titles, saved steps, timestamps and stable object references. Home excludes draft bodies, submission answers and unreleased feedback', 'Continuing other workspace work requires a confirmed workspace selection. Home grants no relationship, curriculum or provider permission', ['continuity', 'learning', 'classroom', 'overview', 'auth']),
  learningResumeWrite: profile('Verified UID and current expected device session, exact Origin and CSRF, bounded owner command budget', 'Personal workspace ownership and membership are checked around the Firestore transaction', 'Position, draft, authored-example view and practice use the resume revision with guarded replay', 'Practice is scored from the server-owned example without writing to teaching assessments. Draft selections bind to a current question', 'Owner-only learning state', ['learning', 'overview', 'auth']),
  learningRead: profile('Current session/device and expected-account match', 'workspaceId is an owner-collection filter/tag, not a verified membership grant', 'UID-nested learning sessions; stored UID checked; no raw answer-key projection', 'Stored source/criteria versions bind record consistency; published rights/withdrawal authority remains missing', 'No teacher/guardian/employer access or consent grant', ['learning']),
  learningWrite: profile('Current session/device/account plus Origin/CSRF', 'Owner records only; workspace tag consistency is not membership proof', 'UID-nested session/command/assessment transaction, expected revision and replay fingerprint; server scores stored authored key', 'Source/provider/criteria references and authored check input are bounded client input; no independent approved-source authority is established', 'No shared-classroom/guardian/model-provider consent established', ['learning']),
  knowledgeRead: profile('Current session/device and expected-account match', 'Owner projection scoped by workspace/concept/source/criteria; no verified membership added', 'UID-nested knowledge projection or selected model metadata; pKnown is not assessed mastery', 'Exact source/criteria/model compatibility, not published-source licensing', 'No cross-user reporting or model-data permission', ['knowledge']),
  knowledgeWrite: profile('Current session/device/account and Origin/CSRF', 'Scope derived from owned saved session/assessment; consistency checked', 'Owned immutable assessment receipt to projection/command/receipt/outbox transaction; bounded replay/rebuild checks', 'Pins stored source/criteria/model revisions; authoritative source/criteria service still gated', 'No cross-user or training permission', ['knowledge', 'learning']),
  consentRead: profile('Current live visionary-research/named-default session/device and expected account; cursor signed for this UID with bounded expiry', 'No workspace selector or membership grant', 'Explicit environment/target binding and actual DML-only SQL role/schema/database; twenty own grants per page; erased subjects denied', 'No private source bytes exposed', 'Consent status only; no new grant or policy publication', ['consent']),
  consentRevoke: profile('Current pinned live identity realm, session/device, expected account, Origin/CSRF and per-UID rate admission', 'No client account/workspace selector accepted', 'Actual DML-only bound runtime; owner-only SQL consent/share revocation, audit and outbox transaction; retries return the same receipt', 'No source access granted or previously delivered bytes recalled', 'No new consent, deletion, default training or consumer deployment; connected delivery remains separately gated', ['consent']),
  institutionInvitations: profile('Current session, account and CSRF; verified provider email on acceptance; bounded UID rate admission', 'Canonical PostgreSQL workspace, admin-only recovery and configured independent reviewers', 'Local emulator and synthetic SQL only; transaction binds invitation to its locked issuance approval', 'No source publication or private learning access', 'Current adult privacy admission before issuing, looking up, accepting or approving; recovery returns no recipient or token', ['workspaceProvision']),
  organizationAudit: profile('Current verified organization account with expected-session account match. Changes require exact Origin and CSRF.', 'Canonical workspace owner or administrator membership, non-personal workspace, active institution approval and current deletion state.', 'The audit reads append-only actions through a pinned keyset page. Preferences use membership-scoped revisions and command receipts.', 'The active member directory projects display names and roles. Audit projects bounded organization event attributes and actor labels.', 'Filters and cursor are bound to the account, workspace, membership and approval.', ['organizationAudit', 'auth']),
  organizationCohorts: profile('Current verified organization account with expected-session account match. Commands require exact Origin and CSRF.', 'Current owner or administrator membership in an approved non-personal workspace grants academic access.', 'Draft, roster and list position writes check the current revision and commit within one scoped transaction with command receipts.', 'Cohort rosters use explicit current workspace memberships and masked display names. Audit projects bounded event metadata.', 'Cohort placement does not disclose personal learning records or confer access to other workspace sections.', ['organizationCohorts', 'organizationAudit', 'auth']),
  organizationSeats: profile('Current verified organization account with expected-session account match. Commands require exact Origin and CSRF.', 'Current owner membership in an approved non-personal organization workspace.', 'Revisioned member draft, one pending workspace request and immutable command receipts. Submission and withdrawal append redacted audit events in the same transaction.', 'Billing drafts and request purposes remain scoped to the workspace owner. The organization audit uses bounded event metadata.', 'Submitting requests initiates review. Active seats and payment are managed separately.', ['organizationSeats', 'organizationAudit', 'auth']),
  privacyJobs: profile('Current session, expected account and per-UID limits. Commands require Origin and CSRF. Deletion requests require explicit confirmation and recent sign-in.', 'Owner workspace is rechecked around export collection and delivery.', 'Firestore transactions commit job state, idempotent receipts, worker leases and audit events.', 'Personal learning data is delivered as a generation-pinned private storage attachment during the approved download window.', 'Deletion intake records a request for review. The preservation policy governs any later erasure.', ['privacyJobs', 'learning', 'overview', 'auth']),
  workspacePreference: profile('Verified session and expected account. Changes require exact Origin and CSRF.', 'Restored identifiers and workspace settings require current membership and deletion checks.', 'Revision-checked SQL preferences and command receipts commit together. Workspace drafts bind to the current membership grant.', 'The account can restore appearance and view state. A saved activity must belong to the account within its selected workspace.', 'Preferences carry no workspace or activity permissions.', ['workspaceProvision']),
  workspaceLeave: profile('Verified session, account binding, CSRF and bounded per-UID commands', 'Only the current non-owner shared membership may end', 'Locked grant revision and account-scoped command receipt with atomic audit and outbox', 'Grants no content rights', 'Ends only the caller’s own membership', ['workspaceProvision']),
  workspaceProvision: profile('Verified current session/device, expected-account match, exact Origin/CSRF and per-UID 10/minute rate admission; UID derived by commandAccount', 'Creates only the authenticated owner personal workspace and OWNER membership; caller role/workspace hints rejected', 'Explicit opt-in runtime-only SQL identity; target/UID-scoped command receipt, workspace, member, audit and outbox commit in one SQL transaction', 'No educational source or publication access granted', 'Existing Firestore account/profile/billing preserved; dedicated pending/completed locator is not a permission grant', ['workspaceProvision']),
  domain: profile('REQUIRED: server-verified UID/session, expected account, action-specific admission; writes require Origin/CSRF', 'REQUIRED: current verified membership/capability, never preview role or caller workspaceId', 'REQUIRED: current owner/object/action and exact revision/digest; reauthorize duplicate and in-flight work', 'REQUIRED: current published source/version/rights and permitted action; withdrawal checked', 'REQUIRED: current purpose/relationship/consent/entitlement; payment is not a role', ['domain'], 'proposed'),
  privateFile: profile('REQUIRED: current authenticated UID and permitted action; signed URL possession alone is insufficient', 'REQUIRED: current workspace/object/source authority', 'REQUIRED: private object/asset/export ownership, quarantine/finalize checks; reauthorize downloads and issuance', 'REQUIRED: approved media/source rights and permitted offline/export use', 'REQUIRED: purpose/consent, expiry/revocation; downloaded bytes have residual-access limits', ['domain', 'privateObjects'], 'proposed'),
  privateJob: profile('REQUIRED: verified queue/service identity, scoped operation and accountable operator where applicable', 'REQUIRED: reload original current owner/workspace/action; never authorize by queue payload', 'REQUIRED: owning-store receipt/outbox, immutable command identity, revision and cancellation; no cross-store ACID claim', 'REQUIRED: source/rights recheck at execution and delivery', 'REQUIRED: current purpose/consent/entitlement; expired/revoked work cannot commit', ['domain', 'jobs'], 'proposed'),
  profileStage: profile('REQUIRED: current verified UID and action-specific confirmation; inferred stage is only a suggestion', 'REQUIRED: own personal profile; institution/guardian/employer grants stay separate', 'REQUIRED: one selected profile owning store, exact profile/mapping/receipt revision; undo/postpone cannot erase later work', 'REQUIRED: accepted immutable source/criteria mapping and current publication rights', 'REQUIRED: current admission/relationship/purpose/consent; no automatic promotion', ['profileTarget'], 'proposed'),
  privateCoaching: profile('REQUIRED: current verified UID acting on own private goal; teaching role does not grant another person access', 'REQUIRED: current personal scope; institutional membership does not expose private coaching', 'REQUIRED: UID-owned goal/history and exact revision; any separately shared summary needs current audience/purpose authorization', 'REQUIRED: accepted source/evidence rights for any grounded recommendation', 'REQUIRED: private purpose by default; no automatic publication, employer/guardian disclosure or model-data permission', ['domain'], 'proposed'),
  guardian: profile('REQUIRED: verified guardian identity and permitted relationship, not a payer/role string', 'REQUIRED: current approved relationship scope; no blanket child workspace access', 'REQUIRED: purpose/audience/freshness-limited summary; no raw private doubts or private chat access', 'REQUIRED: current source/summary evidence rights', 'REQUIRED: verified, unexpired and revocable relationship/consent; safeguarding disclosure rules', ['domain'], 'proposed'),
  institution: profile('REQUIRED: verified role-appropriate learner/teacher/org/employer actor and action capability', 'REQUIRED: current class/org/workspace membership; claimed category or admin UI is insufficient', 'REQUIRED: fixed assignment/submission ownership or explicitly shared professional object; no personal/private-learning dump', 'REQUIRED: approved publication/source/rubric and withdrawal scope', 'REQUIRED: role-specific purpose, consent and aggregate suppression; private coaching stays private', ['domain'], 'proposed'),
  support: profile('REQUIRED: approved strong/step-up operator identity, scoped capability and audited reason', 'REQUIRED: case-specific tenant/subject access, no default impersonation', 'REQUIRED: bounded case/export/redacted diagnostic access; no unrestricted account dump', 'REQUIRED: disclosure/minimization policy; no implicit source reuse', 'REQUIRED: accepted support/safeguarding purpose and applicable consent/exception policy; feedback is not emergency coverage', ['domain', 'jobs'], 'proposed'),
};

const storeDefinitions = {
  organizationAudit: { state: 'observed', authority: 'PostgreSQL owns active institution approval, membership, append-only event history, and revisioned audit position. Firebase supplies account identity and scoped display names.' },
  organizationCohorts: { state: 'observed', authority: 'PostgreSQL owns cohort versions, current workspace roster links, membership-scoped editor drafts and saved views. Firebase supplies scoped names.' },
  organizationSeats: { state: 'observed', authority: 'PostgreSQL owns draft revisions, submitted requests, withdrawal timestamps and scoped command receipts.' },
  privacyJobs: { state: 'observed', authority: 'Owner-scoped Firestore request status with fenced export leases and audit metadata. GCS owns the immutable export bytes. SQL resolves current personal workspace ownership.' },
  classroom: { state: 'observed', authority: 'PostgreSQL owns class enrollment, assignment and submission drafts, immutable publication and response versions, private review drafts, released feedback and revision-fenced command receipts' },
  continuity: { state: 'observed', authority: 'PostgreSQL activities, immutable activity_checkpoints, scoped activity_drafts and command_results commit in one transaction. The private project remains independently authoritative.' },
  career: { state: 'observed', authority: 'Scoped PostgreSQL career goals, evidence, self-reviews, portfolio snapshots and idempotent commands. Source admission uses the owning Build and Learn services.' },
  accountUpdates: { state: 'observed', authority: 'Scoped PostgreSQL notification events, read markers, support cases and messages, revision-fenced replies and view state. The Classroom transaction commits its own notification, and the runtime role cannot update the event or message history.' },
  projects: { state: 'observed', authority: 'PostgreSQL build_projects and build_revisions under a separately bound project identity. Creation receipts, ownership and historical revisions are immutable to this role.' },
  overview: { state: 'observed', authority: 'Lazy explicit opt-in PostgreSQL projection reads, actual bounded runtime identity/target checks and current tombstones; account/profile/test billing remain Firestore-owned; no dual writes, memory fallback or hosted rollout' },
  curriculum: { state: 'observed', authority: 'Opt-in PostgreSQL curriculum_releases/sources and versioned master nodes plus bounded preparation requests; migration and DML-only runtime roles are separate; Firestore onboarding remains authoritative; no local curriculum store or hosted acceptance' },
  consent: { state: 'observed', authority: 'Explicit opt-in PostgreSQL consent_grants/share_grants; UID-scoped canonical transaction, audit and outbox; no job/download consumer activation or hosted acceptance' },
  none: { state: 'observed', authority: 'No durable owning store for this operation; public config/static output or CSRF cookie only' },
  auth: { state: 'observed', authority: 'Firebase Auth verifies identity; Firestore visionary_accounts/{uid}, UID devices/authEvents, server session lookup and auth operational counters/events; IAM Admin SDK, not browser rules' },
  billing: { state: 'observed', authority: 'Firestore visionary_accounts/{uid}/billing/test plus commands/invoices; separate test queue, subscription/payment/event/invitation/membership indexes; provider verifies external payment facts' },
  feedback: { state: 'observed', authority: 'Firestore UID-nested feedback/commands and admission counters through current account authority' },
  learning: { state: 'observed', authority: 'Firestore visionary_accounts/{uid}/learningSessions with checks/assessments and learningCommands; owning transaction, no SQL cutover implied' },
  curriculumPlace: { state: 'observed', authority: 'Firestore visionary_accounts/{uid}/learningCurriculumProgress/{workspaceId}: one server-written document per account and personal workspace holding only an opaque node reference; titles and ancestry come from the current published PostgreSQL release, never from the stored document' },
  knowledge: { state: 'observed', authority: 'Firestore UID-nested knowledgeCommands/Receipts/Projections/Outbox; calibrated metadata is not a second learner-evidence owner' },
  workspaceProvision: { state: 'observed', authority: 'Opt-in PostgreSQL domain transaction/receipt plus Firestore pending/completion reconciliation; local/staging developmentWorkspaceLinks are isolated from production domainLinks; existing account remains Firestore-owned; not distributed ACID or hosted acceptance' },
  domain: { state: 'proposed', authority: 'Selected reviewed owning domain store pending DATA-01 and authority/policy acceptance; legacy imported Prisma schema is not deployed authority' },
  projectFiles: { state: 'observed', authority: 'Feature-gated private project associations, upload offsets, quarantine generations and recorded original receipts. Download and revision attachment require separate authority.' },
  privateObjects: { state: 'proposed', authority: 'Private object bytes plus owning-domain metadata; no upload/download service installed by this inventory' },
  jobs: { state: 'proposed', authority: 'Owning-domain transactional outbox/job receipt plus scoped worker orchestration; no independent queue authorization or cross-store transaction assumed' },
  profileTarget: { state: 'proposed', authority: 'One profile owning store must be selected; existing UID account remains Firestore and future account projections do not create dual mutable authority' },
};

const assignments = {
  classroomTeachingRead: ['GET /api/workspaces/:workspaceId/learners', 'GET /api/workspaces/:workspaceId/classes/:classId/review-queue'],
  classroomCurriculumRead: ['GET /api/workspaces/:workspaceId/classroom/library', 'GET /api/workspaces/:workspaceId/classes/:classId/library'],
  classroomRead: [
    'GET /api/workspaces/:workspaceId/classes',
    'GET /api/workspaces/:workspaceId/classes/:classId',
    'GET /api/workspaces/:workspaceId/classes/:classId/roster',
    'GET /api/workspaces/:workspaceId/classes/:classId/gradebook',
    'GET /api/workspaces/:workspaceId/assignments/:assignmentId',
    'GET /api/workspaces/:workspaceId/submissions/:submissionId',
  ],
  classroomWrite: [
    'POST /api/workspaces/:workspaceId/classes',
    'POST /api/workspaces/:workspaceId/classes/join',
    'POST /api/workspaces/:workspaceId/classes/:classId/roster/:enrollmentId/revoke',
    'POST /api/workspaces/:workspaceId/classes/:classId/assignments',
    'POST /api/workspaces/:workspaceId/assignments/:assignmentId/draft',
    'POST /api/workspaces/:workspaceId/assignments/:assignmentId/publish',
    'POST /api/workspaces/:workspaceId/assignments/:assignmentId/submissions',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/draft',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/adopt',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/revisions',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/reviews',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/return',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/finalize',
    'POST /api/workspaces/:workspaceId/classes/:classId/gradebook/preferences',
  ],
  classroomStudyRead: ['GET /api/workspaces/:workspaceId/submissions/:submissionId/study'],
  classroomStudyWrite: ['POST /api/workspaces/:workspaceId/submissions/:submissionId/study', 'POST /api/workspaces/:workspaceId/submissions/:submissionId/study/attempts',
    'POST /api/workspaces/:workspaceId/submissions/:submissionId/study/retry'],
  classroomStudyGuide: ['POST /api/workspaces/:workspaceId/submissions/:submissionId/study/guide'],
  careerRead: ["GET /api/workspaces/:workspaceId/career/goals", "GET /api/workspaces/:workspaceId/career/goals/:goalId/evidence", "GET /api/workspaces/:workspaceId/career/self-reviews", "GET /api/workspaces/:workspaceId/career/sources", "GET /api/workspaces/:workspaceId/career/sources/revisions"],
  accountNotifications: ["GET /api/account/notifications","GET /api/account/notifications/summary","POST /api/account/notifications/position","POST /api/account/notifications/read-all","POST /api/account/notifications/:notificationId/read"],
  accountSupport: ["GET /api/account/support/cases","POST /api/account/support/cases","GET /api/account/support/cases/:caseId","GET /api/account/support/cases/:caseId/draft","POST /api/account/support/cases/:caseId/draft","POST /api/account/support/cases/:caseId/messages","POST /api/account/support/cases/:caseId/close","POST /api/account/support/position"],
  careerWrite: ["POST /api/workspaces/:workspaceId/career/goals", "POST /api/workspaces/:workspaceId/career/goals/:goalId/evidence", "POST /api/workspaces/:workspaceId/career/self-reviews"],
  portfolioOwnerRead: ["GET /api/workspaces/:workspaceId/career/portfolio/preview", "GET /api/workspaces/:workspaceId/career/portfolio/shares"],
  portfolioWrite: ["POST /api/workspaces/:workspaceId/career/portfolio/shares", "POST /api/workspaces/:workspaceId/career/portfolio/shares/:shareId/revoke"],
  portfolioRead: ["GET /api/portfolio/shares/:shareId"],
  projectDownload: ['GET /api/workspaces/:workspaceId/projects/:id/revisions/:version/files/:uploadId'],
  projectUploadRead: ['GET /api/workspaces/:workspaceId/projects/:id/assets/uploads', 'GET /api/workspaces/:workspaceId/projects/:id/assets/uploads/:uploadId'],
  projectUploadWrite: ['POST /api/workspaces/:workspaceId/projects/:id/assets/uploads', 'PUT /api/workspaces/:workspaceId/projects/:id/assets/uploads/:uploadId/parts/:offset', 'POST /api/workspaces/:workspaceId/projects/:id/assets/uploads/:uploadId/complete', 'POST /api/workspaces/:workspaceId/projects/:id/assets/uploads/:uploadId/cancel'],
  activityRead: ["GET /api/workspaces/:workspaceId/activities","GET /api/workspaces/:workspaceId/activities/:activityId","GET /api/workspaces/:workspaceId/activities/:activityId/drafts/:draftId"],
  activityWrite: ["POST /api/workspaces/:workspaceId/activities","POST /api/workspaces/:workspaceId/activities/:activityId/checkpoints","POST /api/workspaces/:workspaceId/activities/:activityId/complete","POST /api/workspaces/:workspaceId/activities/:activityId/abandon","POST /api/workspaces/:workspaceId/activities/:activityId/drafts"],
  projectRead: ['GET /api/workspaces/:workspaceId/projects', 'GET /api/workspaces/:workspaceId/projects/:id', 'GET /api/workspaces/:workspaceId/projects/:id/revisions'],
  projectWrite: ['POST /api/workspaces/:workspaceId/projects', 'POST /api/workspaces/:workspaceId/projects/:id/revisions', 'POST /api/workspaces/:workspaceId/projects/:id/restore'],
  projectSourceRead: ['GET /api/workspaces/:workspaceId/projects/:id/drafts'],
  projectSourceWrite: ['POST /api/workspaces/:workspaceId/projects/:id/drafts'],
  projectRunRead: ['GET /api/workspaces/:workspaceId/projects/:id/runs', 'GET /api/workspaces/:workspaceId/projects/:id/runs/:runId', 'GET /api/workspaces/:workspaceId/projects/:id/runs/:runId/events'],
  projectRunWrite: ['POST /api/workspaces/:workspaceId/projects/:id/runs', 'POST /api/workspaces/:workspaceId/projects/:id/runs/:runId/cancel'],
  projectDeploymentRead: ['GET /api/workspaces/:workspaceId/projects/:id/deployments', 'GET /api/workspaces/:workspaceId/projects/:id/deployments/:deploymentId', 'GET /api/workspaces/:workspaceId/projects/:id/deployments/reviews/:reviewId'],
  projectDeploymentWrite: ['POST /api/workspaces/:workspaceId/projects/:id/deployments', 'POST /api/workspaces/:workspaceId/projects/:id/deployments/reviews'],
  overviewRead: ['GET /api/overview', 'GET /api/overview/workspaces', 'GET /api/overview/memberships', 'GET /api/overview/consents', 'GET /api/overview/history', 'GET /api/overview/audit'],
  consentRead: ['GET /api/account/privacy/consents'],
  consentRevoke: ['POST /api/account/privacy/consents/revoke'],
  public: ['GET /api/auth/methods', 'GET /api/billing/catalog'],
  csrf: ['GET /api/auth/csrf'], exchange: ['POST /api/auth/session'], sessionRead: ['GET /api/auth/me'],
  organizationAudit: ["GET /api/workspaces/:workspaceId/organization/people","GET /api/workspaces/:workspaceId/organization/audit","POST /api/workspaces/:workspaceId/organization/audit/position"],
  organizationCohorts: ['GET /api/workspaces/:workspaceId/organization/cohorts', 'POST /api/workspaces/:workspaceId/organization/cohorts'],
  organizationSeats: ['GET /api/workspaces/:workspaceId/organization/billing/seat-requests', 'POST /api/workspaces/:workspaceId/organization/billing/seat-requests'],
  privacyJobs: ["GET /api/account/privacy/requests","GET /api/account/privacy/exports/:exportId","GET /api/account/privacy/exports/:exportId/download","POST /api/account/privacy/exports","POST /api/account/privacy/deletions"],
  ownerRead: ['GET /api/account/privacy/policy', 'GET /api/account/overview', 'GET /api/account/devices', 'GET /api/account/invoices'],
  ownerWrite: ['POST /api/auth/onboarding', 'PATCH /api/auth/profile', 'POST /api/auth/onboarding/introduction'],
  logout: ['POST /api/auth/logout'], logoutAll: ['POST /api/auth/logout-all'],
  billingRead: ['GET /api/billing/account', 'GET /api/billing/invoices/:id', 'GET /api/billing/family/invitations/:id'],
  billingWrite: ['POST /api/billing/checkouts', 'POST /api/billing/verify', 'POST /api/billing/sync', 'POST /api/billing/cancel', 'POST /api/billing/family/invitations', 'POST /api/billing/family/accept', 'POST /api/billing/family/remove', 'POST /api/billing/family/leave'],
  billingJob: ['POST /api/billing/jobs/reconcile', 'POST /api/billing/jobs/backlog'], billingWebhook: ['POST /api/billing/webhooks/razorpay'],
  feedbackRead: ['GET /api/account/feedback'], feedbackWrite: ['POST /api/account/feedback'],
  libraryRead: ['GET /api/account/learning/library'],
  libraryPositionRead: ['GET /api/account/learning/library/position'],
  libraryPositionWrite: ['POST /api/account/learning/library/position'],
  curriculumRead: ['GET /api/account/learning/curriculum', 'GET /api/account/learning/curriculum/node'],
  curriculumPrepare: ['POST /api/account/learning/curriculum/preparation'],
  curriculumProgress: ['GET /api/account/learning/curriculum/progress', 'POST /api/account/learning/curriculum/progress'],
  learningResumeRead: ['GET /api/account/learning/sessions/:sessionId/resume'],
  learningPracticeRead: ['GET /api/account/learning/practice'],
  learningHistoryRead: ['GET /api/account/learning/history'],
  deviceTransfer: ['GET /api/account/migration/local/status', 'POST /api/account/migration/local/sessions',
    'POST /api/account/migration/local/:migrationId/batches', 'POST /api/account/migration/local/:migrationId/commit'],
  guideRead: ['GET /api/workspaces/:workspaceId/guide/conversations', 'GET /api/workspaces/:workspaceId/guide/conversations/:conversationId',
    'GET /api/workspaces/:workspaceId/guide/runs/:runId/events'],
  guideWrite: ['POST /api/workspaces/:workspaceId/guide/conversations', 'POST /api/workspaces/:workspaceId/guide/conversations/:conversationId/draft',
    'POST /api/workspaces/:workspaceId/guide/conversations/:conversationId/archive'],
  guideRuntime: ['GET /api/system/intelligence/status', 'POST /api/workspaces/:workspaceId/guide/conversations/:conversationId/turns',
    'POST /api/workspaces/:workspaceId/guide/transcriptions'],
  learningExampleStart: ['POST /api/account/learning/examples'],
  continuityNextRead: ['GET /api/workspaces/:workspaceId/continuity/next'],
  learningResumeWrite: ['POST /api/account/learning/sessions/:sessionId/resume/checkpoints'],
  learningPersonalAssessment: ['POST /api/account/learning/sessions/:sessionId/resume/assessments'],
  learningRead: ['GET /api/account/learning/sessions', 'GET /api/account/learning/sessions/:sessionId'],
  learningWrite: ['POST /api/account/learning/sessions', 'POST /api/account/learning/sessions/:sessionId/checks', 'POST /api/account/learning/sessions/:sessionId/assessments', 'POST /api/account/learning/sessions/:sessionId/cancel'],
  knowledgeRead: ['GET /api/account/learning/knowledge/projections', 'GET /api/account/learning/knowledge/models'],
  knowledgeWrite: ['POST /api/account/learning/knowledge/project'],
  institutionInvitations: ['POST /api/account/invitations/issue', 'POST /api/account/invitations/accept', 'POST /api/account/invitations/pending', 'POST /api/account/invitations/revoke', 'POST /api/account/invitations/membership', 'POST /api/account/invitations/history', 'POST /api/account/invitations/institution/approve', 'POST /api/account/invitations/institution/revoke'],
  workspacePreference: ['GET /api/account/preferences', 'PATCH /api/account/preferences', 'GET /api/workspaces/:workspaceId/preferences', 'PATCH /api/workspaces/:workspaceId/preferences'],
  workspaceLeave: ['POST /api/account/workspaces/leave'],
  workspaceProvision: ['POST /api/account/workspace/provision'],
};
const groupProfiles = {
  'public-discovery': 'public', 'public-enquiry-careers-partners': 'public', 'public-updates-distribution': 'public',
  'download-installation': 'public', 'referral-sharing': 'public', 'auth-session-profile': 'exchange',
  'phone-organization-sso-qualification': 'exchange', 'school-guardian-admission': 'guardian',
  'account-records-devices': 'ownerRead', 'subscription-test-checkout': 'billingWrite', 'test-invoice-and-family': 'billingRead',
  'published-learning-library': 'libraryRead', 'personal-curriculum': 'curriculumRead', 'feedback-receipt': 'feedbackWrite', 'workspace-role-switching': 'workspacePreference', 'content-catalog-source-choice': 'domain',
  'learning-check-practice-progress': 'learningWrite', 'durable-teaching-loop-sessions': 'learningWrite',
  'learning-resume-position': 'learningResumeWrite',
  'learning-practice-queue': 'learningPracticeRead',
  'recent-learning-history': 'learningHistoryRead',
  'device-learning-transfer': 'deviceTransfer',
  'guide-conversation-continuity': 'guideWrite',
  'private-project-source-drafts': 'projectSourceWrite',
  'private-project-runs': 'projectRunWrite',
  'private-project-deployments': 'projectDeploymentWrite',
  'student-home-next-action': 'continuityNextRead',
  'ask-guide-model-turn': 'domain', 'voice-and-visual-learning': 'domain', 'learn-to-build-private-project': 'projectWrite', 'private-project-file-transfer': 'projectUploadWrite', 'private-project-saved-file-download': 'projectDownload',
  'build-execution-public-apps': 'domain', 'stage-change-bridge-continuity': 'profileStage', 'teacher-private-growth': 'privateCoaching',
  'classroom-assignment-submission': 'classroomWrite', 'parent-support-and-summary': 'guardian',
  'professional-career-and-portfolio': 'careerWrite', 'organization-governance': 'institution',
  'privacy-memory-export': 'domain', 'notifications-and-support-delivery': 'accountSupport',
  'equitable-free-paid-continuity': 'billingRead', 'offline-and-two-device-learning': 'privateFile',
  'account-records-ui-binding': 'ownerRead', 'knowledge-projection-calibration': 'knowledgeWrite',
};
const futureOperations = [
  ['source.catalog-and-publication', 'domain'],
  ['private.asset-upload-finalize-download', 'privateFile'], ['export.request-status', 'domain'],
  ['export.worker-execute', 'privateJob'], ['export.download', 'privateFile'],
  ['build.hosted-application-distribution', 'domain'], ['queue.execute-reconcile-deliver', 'privateJob'],
  ['support.case-read-or-triage', 'support'], ['classroom.study-source-and-cohorts', 'institution'],
  ['guardian.summary-create-read-revoke', 'guardian'], ['organization-or-employer.explicit-share', 'institution'],
  ['offline.pack-issue-download-reconnect', 'privateFile'], ['profile.stage-mapping-transition-undo', 'profileStage'],
  ['coaching.private-goal-summary', 'privateCoaching'], ['model.teaching-voice-activity-proposal', 'domain'],
];

export function generateMapping(readSource = read) {
  const registered = [], classes = [];
  for (const file of controllerFiles) {
    const source = readSource(file), prefix = source.match(/@Controller\('([^']+)'\)/)?.[1];
    const controller = source.match(/export class (\w+Controller)/)?.[1];
    if (!prefix || !controller) throw new Error(`Unsupported controller declaration: ${file}`);
    classes.push(controller);
    const methods = [...source.matchAll(/@(Get|Post|Patch|Put|Delete)\((?:'([^']*)')?\)/g)];
    const declarations = [...source.matchAll(/@(Get|Post|Patch|Put|Delete|Head|Options|All)\(/g)];
    if (methods.length !== declarations.length) throw new Error(`Unsupported HTTP decorator syntax: ${file}`);
    for (const match of methods) {
      const route = `${match[1].toUpperCase()} /api/${prefix}${match[2] ? '/' + match[2] : ''}`;
      const profileId = Object.keys(assignments).find(id => assignments[id].includes(route));
      if (!profileId) throw new Error(`Unmapped registered operation: ${route}`);
      registered.push({ route, profile: profileId, controller, sourceFile: file, exposure: 'registered-controller' });
    }
  }
  const module = readSource(backend + 'auth/firebase-product/firebase-product.module.ts');
  const active = [...(module.match(/controllers:\s*\[([^\]]+)\]/)?.[1] ?? '').matchAll(/\w+Controller/g)].map(m => m[0]);
  if (JSON.stringify(classes.sort()) !== JSON.stringify(active.sort())) throw new Error('Registered controller set drift');
  const assigned = Object.values(assignments).flat().sort();
  if (JSON.stringify(registered.map(x => x.route).sort()) !== JSON.stringify(assigned)) throw new Error('Registered operation missing or duplicated');
  const bounds = JSON.parse(readSource('integration/contracts/request-limits.v1.json'));
  if (JSON.stringify(assigned) !== JSON.stringify(Object.keys(bounds.currentRoutes).sort())) throw new Error('KAN-35 route inventory differs');
  const surface = JSON.parse(readSource('integration/contracts/product-surface-review.json'));
  if (JSON.stringify(surface.operations.map(x => x.id).sort()) !== JSON.stringify(Object.keys(groupProfiles).sort())) throw new Error('Product operation-group set drift');
  const openapi = JSON.parse(readSource('integration/contracts/v1/openapi.json'));
  const proposed = Object.entries(openapi.paths).flatMap(([route, methods]) => Object.entries(methods).map(([method, operation]) => ({
    route: `${method.toUpperCase()} ${route}`, operationId: operation.operationId,
    profile: operation.operationId === 'FileIntent' || operation.operationId === 'VoiceChunk' ? 'privateFile' : operation.operationId === 'StageEvent' ? 'profileStage' : operation.operationId === 'CoachingGoal' ? 'privateCoaching' : 'domain',
    exposure: 'draft-not-registered', sourceFile: 'integration/contracts/v1/openapi.json',
  })));
  return {
    schemaVersion: 1, jiraKey: 'KAN-31', baseCommit: '64a2cecb39d8f039151b6b459157a7415e183887',
    scope: 'Source-audited operation authority and store ownership enabler; not runtime authorization or contract freeze',
    runtimeEnforcementChanged: false, proposedAuthorityImplemented: false,
    inventoryRules: ['Controller registration is current source evidence; all other proposed grants require implementation and acceptance.', 'UI groups retain dated checkpoint metadata only; their state is not current runtime/provider acceptance.', 'Source fingerprints normalize CRLF to LF; drift requires renewed semantic review. Regeneration is not approval.', 'No client UID/role/workspace/consent flag, preview guard, signed URL, queue event, payer status or ML output independently grants authority.'],
    stores: storeDefinitions, profiles,
    registered: registered.sort((a,b) => a.route < b.route ? -1 : a.route > b.route ? 1 : 0),
    infrastructure: bounds.infrastructureSurfaces.routes.map(route => ({ route, profile: 'public', sourceFile: backend + 'platform/production-http.ts', exposure: 'production-public-fixed-shape' })),
    proposed,
    future: futureOperations.map(([operation, profileId]) => ({ operation, profile: profileId, exposure: 'unregistered-required-boundary' })),
    productGroups: surface.operations.map(group => ({ id: group.id, profile: groupProfiles[group.id], datedCheckpointClassification: group.state, currentAuthorityNotEstablishedByCheckpoint: true, summaryOnly: 'Route entries govern observed operations; future families separately distinguish end-user requests, worker execution, private downloads and scoped staff access. Public groups describe navigation only, not delivered forms/distribution/installers.', registeredRoutes: (group.endpoints ?? []).filter(route => assigned.includes(route)), followUpSourceIds: group.followUp ?? [] })),
    gaps: [
      { id: 'membership-source', gates: ['KAN-29', 'KAN-30', 'KAN-32'], detail: 'Current learning UID ownership and workspace/source/criteria consistency do not establish verified workspace membership, published-source rights or withdrawal/relationship/consent enforcement.' },
      { id: 'criteria-provenance', gates: ['KAN-29', 'KAN-33'], detail: 'Current present-check DTO accepts bounded authored prompt/options/answerIndex; storing/scoring that input is not authoritative source/rubric provenance or assessed educational validity.' },
      { id: 'future-authority', gates: ['KAN-30', 'KAN-32'], detail: 'New domain/read/list/file/export/support/voice/offline/stage operations need current action-specific authority, owning-store transactions and hosted/two-device negative evidence; none is registered by this inventory.' },
      { id: 'staff-and-policy', gates: ['KAN-110', 'KAN-114', 'KAN-116', 'KAN-129', 'KAN-151'], detail: 'Human ownership, retention/deletion, provider purpose, staff step-up/audit, safeguarding and incident/release acceptance stay separately gated.' },
    ],
    sourceEvidence: provenanceFiles.map(file => ({ file, sha256Lf: createHash('sha256').update(readSource(file)).digest('hex') })),
  };
}

export function verifyMapping(mapping, expected = generateMapping()) {
  if (JSON.stringify(mapping) !== JSON.stringify(expected)) throw new Error('Authority inventory drift: review source/route/profile/store/gate changes, then explicitly regenerate');
  return { registered: mapping.registered.length, infrastructure: mapping.infrastructure.length, proposed: mapping.proposed.length, future: mapping.future.length, productGroups: mapping.productGroups.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const generated = generateMapping();
  if (process.argv.includes('--write')) fs.writeFileSync(path.join(root, target), `${JSON.stringify(generated, null, 2)}\n`);
  const result = verifyMapping(JSON.parse(read(target)), generated);
  console.log(`KAN-31 authority inventory ${process.argv.includes('--write') ? 'generated' : 'verified'}: ${JSON.stringify(result)}; runtime changes=false`);
}
