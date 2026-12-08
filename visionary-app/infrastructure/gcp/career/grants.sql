-- Apply with the reviewed, quoted WORKSPACE_ROLE in an authorized environment.
GRANT SELECT, INSERT ON product.career_goals, product.career_evidence, product.self_reviews,
  product.portfolio_shares, product.career_commands TO WORKSPACE_ROLE;
GRANT UPDATE (data,revision,updated_at) ON product.career_goals TO WORKSPACE_ROLE;
GRANT UPDATE (body,revision,updated_at) ON product.self_reviews TO WORKSPACE_ROLE;
GRANT UPDATE (revoked_at) ON product.portfolio_shares TO WORKSPACE_ROLE;
