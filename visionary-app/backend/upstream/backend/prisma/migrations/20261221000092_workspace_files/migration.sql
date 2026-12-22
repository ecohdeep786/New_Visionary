BEGIN;
-- CreateTable
CREATE TABLE "workspace_items" (
    "id" UUID NOT NULL,
    "owner_uid" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "parent_id" UUID,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime_type" TEXT,
    "size_bytes" INTEGER NOT NULL DEFAULT 0,
    "current_revision" INTEGER NOT NULL DEFAULT 1,
    "digest" TEXT,
    "storage_key" TEXT,
    "trashed_at" TIMESTAMPTZ(6),
    "trashed_by" TEXT,
    "trash_token" UUID,
    "origin_kind" TEXT,
    "origin_id" TEXT,
    "created_by" TEXT NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "workspace_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_item_revisions" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime_type" TEXT,
    "size_bytes" INTEGER NOT NULL DEFAULT 0,
    "digest" TEXT,
    "storage_key" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "workspace_item_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_item_stars" (
    "item_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "workspace_item_stars_pkey" PRIMARY KEY ("item_id","uid")
);

-- CreateTable
CREATE TABLE "workspace_item_shares" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "recipient_uid" TEXT NOT NULL,
    "recipient_email" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" TEXT,

    CONSTRAINT "workspace_item_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_item_links" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" TEXT,

    CONSTRAINT "workspace_item_links_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "workspace_item_shares" ADD COLUMN "link_id" UUID;

-- CreateTable
CREATE TABLE "workspace_file_uploads" (
    "id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "parent_id" UUID,
    "target_item_id" UUID,
    "name" TEXT NOT NULL,
    "declared_type" TEXT NOT NULL,
    "declared_size" INTEGER NOT NULL,
    "bytes_received" INTEGER NOT NULL DEFAULT 0,
    "chunk_bytes" INTEGER NOT NULL,
    "expected_digest" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'uploading',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "workspace_file_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workspace_items_tree_idx" ON "workspace_items"("workspace_id", "parent_id", "trashed_at", "kind", "name");

-- CreateIndex
CREATE INDEX "workspace_items_recent_idx" ON "workspace_items"("workspace_id", "updated_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "workspace_items_owner_scope_idx" ON "workspace_items"("owner_uid", "workspace_id", "trashed_at");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_item_revisions_item_revision_key" ON "workspace_item_revisions"("item_id", "revision");

-- CreateIndex
CREATE INDEX "workspace_item_stars_user_idx" ON "workspace_item_stars"("uid", "created_at" DESC);

-- CreateIndex
CREATE INDEX "workspace_item_shares_item_idx" ON "workspace_item_shares"("item_id", "revoked_at");

-- CreateIndex
CREATE INDEX "workspace_item_shares_recipient_idx" ON "workspace_item_shares"("recipient_uid", "revoked_at");

-- CreateIndex
CREATE INDEX "workspace_item_shares_link_idx" ON "workspace_item_shares"("link_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_item_links_token_hash_key" ON "workspace_item_links"("token_hash");

-- CreateIndex
CREATE INDEX "workspace_item_links_item_idx" ON "workspace_item_links"("item_id", "revoked_at");

-- CreateIndex
CREATE INDEX "workspace_item_links_expiry_idx" ON "workspace_item_links"("expires_at");

-- CreateIndex
CREATE INDEX "workspace_file_uploads_user_state_idx" ON "workspace_file_uploads"("uid", "state");

-- CreateIndex
CREATE INDEX "workspace_file_uploads_expiry_idx" ON "workspace_file_uploads"("workspace_id", "expires_at");

-- AddForeignKey
ALTER TABLE "workspace_items" ADD CONSTRAINT "workspace_items_owner_uid_fkey" FOREIGN KEY ("owner_uid") REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_items" ADD CONSTRAINT "workspace_items_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_items" ADD CONSTRAINT "workspace_items_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_revisions" ADD CONSTRAINT "workspace_item_revisions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_stars" ADD CONSTRAINT "workspace_item_stars_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_stars" ADD CONSTRAINT "workspace_item_stars_uid_fkey" FOREIGN KEY ("uid") REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_shares" ADD CONSTRAINT "workspace_item_shares_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_shares" ADD CONSTRAINT "workspace_item_shares_recipient_uid_fkey" FOREIGN KEY ("recipient_uid") REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_shares" ADD CONSTRAINT "workspace_item_shares_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "workspace_item_links"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_item_links" ADD CONSTRAINT "workspace_item_links_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_file_uploads" ADD CONSTRAINT "workspace_file_uploads_uid_fkey" FOREIGN KEY ("uid") REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "workspace_file_uploads" ADD CONSTRAINT "workspace_file_uploads_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
COMMIT;

