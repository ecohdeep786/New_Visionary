BEGIN;

CREATE OR REPLACE VIEW organization_notifications WITH (security_invoker=true) AS
SELECT a.id,a."workspaceId" AS workspace_id,a.operation,k.section,a."resourceId" AS target_id,
  a."createdAt" AS created_at
FROM audit_events a
JOIN (VALUES
  ('invitation.issued','invitation','people'),
  ('invitation.accepted','invitation','people'),
  ('invitation.revoked','invitation','people'),
  ('invitation.expired','invitation','people'),
  ('workspace.membership.left','membership','people'),
  ('workspace.membership.revoked','membership','people'),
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

COMMIT;
