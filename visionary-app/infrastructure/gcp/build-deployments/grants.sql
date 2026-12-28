-- Substitute the quoted project API role in the approved product schema.
GRANT SELECT ON product.build_deployment_reviews, product.build_deployments TO PROJECT_ROLE;
GRANT INSERT (project_id,review_id,run_id,revision_no,head_revision,revision_title,source_digest,
  content_digest,artifact_digest,expected_deployment_id,rollback_of) ON product.build_deployment_reviews TO PROJECT_ROLE;
GRANT INSERT (project_id,deployment_id,review_id,ordinal,artifact_html) ON product.build_deployments TO PROJECT_ROLE;
