BEGIN;

-- The inbox projects committed audit facts so every supported writer makes
-- its activity visible in the same commit, including the invitation runtime.
CREATE VIEW organization_notifications WITH (security_invoker=true) AS
SELECT a.id,a."workspaceId" AS workspace_id,a.operation,k.section,a."resourceId" AS target_id,
  a."createdAt" AS created_at
FROM audit_events a
JOIN (VALUES
  ('invitation.issued','invitation','people'),
  ('invitation.accepted','invitation','people'),
  ('invitation.revoked','invitation','people'),
  ('invitation.expired','invitation','people'),
  ('workspace.membership.left','membership','people'),
  ('organization.cohort.created','organizationCohort','cohorts'),
  ('organization.cohort.updated','organizationCohort','cohorts'),
  ('organization.cohort.archived','organizationCohort','cohorts'),
  ('organization.cohort.restored','organizationCohort','cohorts'),
  ('organization.cohort.member_added','organizationCohort','cohorts'),
  ('organization.cohort.member_removed','organizationCohort','cohorts'),
  ('organization.curriculum.assigned','organizationCurriculum','curriculum'),
  ('organization.curriculum.withdrawn','organizationCurriculum','curriculum'),
  ('organization.analytics.captured','organizationAnalytics','analytics'),
  ('organization.seats.submitted','billingSeatRequest','billing'),
  ('organization.seats.withdrawn','billingSeatRequest','billing')
) k(operation,resource,section) ON k.operation=a.operation AND k.resource=a."resourceType"
WHERE a.outcome='SUCCESS' AND a."workspaceId" IS NOT NULL
  AND a."resourceId" ~ '^[A-Za-z0-9_-]{1,128}$';

CREATE TABLE organization_notification_reads (
  membership_id TEXT NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES audit_events(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (membership_id,approval_id,event_id)
);
CREATE INDEX organization_notification_reads_event ON organization_notification_reads (event_id);
CREATE INDEX organization_notification_reads_approval ON organization_notification_reads (approval_id);

CREATE TABLE organization_notification_positions (
  membership_id TEXT NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  approval_id TEXT NOT NULL REFERENCES institution_approvals(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision>=1),
  filter TEXT NOT NULL CHECK (filter IN ('all','unread')),
  after_id TEXT REFERENCES audit_events(id) ON DELETE SET NULL,
  selected_id TEXT REFERENCES audit_events(id) ON DELETE SET NULL,
  scroll_top INTEGER NOT NULL DEFAULT 0 CHECK (scroll_top BETWEEN 0 AND 1000000),
  PRIMARY KEY (membership_id,approval_id)
);
CREATE INDEX organization_notification_positions_approval ON organization_notification_positions (approval_id);
CREATE INDEX organization_notification_positions_after ON organization_notification_positions (after_id);
CREATE INDEX organization_notification_positions_selected ON organization_notification_positions (selected_id);

COMMIT;
