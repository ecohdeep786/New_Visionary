BEGIN;

ALTER TABLE "local_migration_items" DROP CONSTRAINT "local_migration_items_kind_check";
ALTER TABLE "local_migration_items" ADD CONSTRAINT "local_migration_items_kind_check"
  CHECK ("kind" IN ('learningUnits', 'projectDrafts', 'guideConversations', 'classworkDrafts', 'classworkStudies', 'reviewDrafts', 'seatRequests', 'preparationDrafts'));

COMMIT;
