BEGIN;
-- Additive fields supporting the Files end-to-end flows:
-- folder colour labels and shortcut items (shortcuts reuse origin_kind/origin_id).
ALTER TABLE "workspace_items" ADD COLUMN "color" TEXT;

CREATE INDEX "workspace_items_shortcut_idx" ON "workspace_items"("workspace_id", "kind", "origin_id")
  WHERE "kind" = 'shortcut';
COMMIT;
