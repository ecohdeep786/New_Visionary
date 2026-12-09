BEGIN;

ALTER TABLE "local_migrations" DROP CONSTRAINT "local_migrations_role_check";
ALTER TABLE "local_migrations" ADD CONSTRAINT "local_migrations_role_check"
  CHECK ("role" IN ('student', 'professional', 'teacher'));
ALTER TABLE "local_migration_items" DROP CONSTRAINT "local_migration_items_kind_check";
ALTER TABLE "local_migration_items" ADD CONSTRAINT "local_migration_items_kind_check"
  CHECK ("kind" IN ('learningUnits', 'projectDrafts', 'guideConversations', 'classworkDrafts', 'classworkStudies', 'reviewDrafts'));

COMMIT;
