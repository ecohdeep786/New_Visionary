BEGIN;
-- Additive field supporting Calendar custom event colors.
ALTER TABLE "workspace_calendar_events" ADD COLUMN "color" TEXT;
COMMIT;
