BEGIN;

ALTER TABLE account_preferences
  ADD COLUMN "interfaceLocale" TEXT CHECK ("interfaceLocale" IN ('en', 'hi', 'bn')),
  ADD COLUMN theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  ADD COLUMN accent TEXT CHECK (accent IN ('blue', 'green', 'amber', 'red', 'purple', 'teal')),
  ADD COLUMN "reducedMotion" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "largerText" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "settingsSection" TEXT CHECK ("settingsSection" IN ('language', 'appearance', 'accessibility', 'workspace', 'workspace-options', 'legacy', 'security')),
  ADD COLUMN "profileSection" TEXT CHECK ("profileSection" IN ('profile', 'language', 'learning')),
  ADD COLUMN "planSection" TEXT CHECK ("planSection" IN ('current', 'compare', 'invoices', 'family', 'seats')),
  ADD COLUMN "lastActivityId" TEXT REFERENCES activities(id) ON DELETE SET NULL;

CREATE TABLE workspace_preferences (
  "membershipId" TEXT PRIMARY KEY REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  density TEXT NOT NULL DEFAULT 'comfortable' CHECK (density IN ('comfortable', 'compact')),
  digest TEXT NOT NULL DEFAULT 'off' CHECK (digest IN ('off', 'daily', 'weekly')),
  "draftDensity" TEXT CHECK ("draftDensity" IN ('comfortable', 'compact')),
  "draftDigest" TEXT CHECK ("draftDigest" IN ('off', 'daily', 'weekly')),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("draftDensity" IS NULL) = ("draftDigest" IS NULL))
);

COMMIT;
