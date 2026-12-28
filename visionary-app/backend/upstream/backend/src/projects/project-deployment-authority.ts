import type { Prisma } from '@prisma/client';

export async function verifyProjectDeploymentAccess(tx: Prisma.TransactionClient) {
  const [binding] = await tx.$queryRaw<{ allowed: boolean }[]>`
    WITH relations(name) AS (VALUES ('build_deployment_reviews'), ('build_deployments')),
      required(name,col) AS (
        VALUES ('build_deployment_reviews','project_id'), ('build_deployment_reviews','review_id'),
          ('build_deployment_reviews','run_id'), ('build_deployment_reviews','revision_no'),
          ('build_deployment_reviews','head_revision'), ('build_deployment_reviews','revision_title'),
          ('build_deployment_reviews','source_digest'), ('build_deployment_reviews','content_digest'),
          ('build_deployment_reviews','artifact_digest'), ('build_deployment_reviews','expected_deployment_id'),
          ('build_deployment_reviews','rollback_of'), ('build_deployments','project_id'),
          ('build_deployments','deployment_id'), ('build_deployments','review_id'),
          ('build_deployments','ordinal'), ('build_deployments','artifact_html')
      )
    SELECT (SELECT bool_and(has_table_privilege(name,'SELECT')
        AND NOT has_table_privilege(name,'DELETE,TRUNCATE,TRIGGER')
        AND NOT has_any_column_privilege(name,'UPDATE')) FROM relations)
      AND (SELECT bool_and(has_column_privilege(name,col,'INSERT')) FROM required)
      AND NOT EXISTS (SELECT 1 FROM relations rel JOIN pg_attribute a ON a.attrelid=rel.name::regclass
        WHERE a.attnum>0 AND NOT a.attisdropped AND has_column_privilege(a.attrelid,a.attnum,'INSERT')
          AND NOT EXISTS (SELECT 1 FROM required r WHERE r.name=rel.name AND r.col=a.attname)) AS allowed`;
  if (!binding?.allowed) throw Error('Build deployment permissions are unavailable.');
}
