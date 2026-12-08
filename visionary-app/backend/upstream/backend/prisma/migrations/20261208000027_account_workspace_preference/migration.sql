BEGIN;

CREATE TABLE "account_preferences" (
    "uid" TEXT NOT NULL PRIMARY KEY REFERENCES "persons"("uid") ON DELETE CASCADE ON UPDATE CASCADE,
    "lastWorkspaceId" TEXT REFERENCES "workspaces"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "account_preferences_lastWorkspaceId_idx" ON "account_preferences"("lastWorkspaceId");

COMMIT;
