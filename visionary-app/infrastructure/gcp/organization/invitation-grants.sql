-- Apply with the schema owner alongside the organization and admission grants.
GRANT SELECT ON product.invitations, product.institution_approvals TO WORKSPACE_ROLE;
GRANT INSERT (id, "workspaceId", email, role, "tokenHash", status, "expiresAt", "issuedAt", "createdAt", "institutionApprovalId")
  ON product.invitations TO WORKSPACE_ROLE;
GRANT UPDATE (status, "acceptedAt", "acceptedByUid", "revokedAt")
  ON product.invitations TO WORKSPACE_ROLE;
GRANT INSERT (id, "workspaceId", "administratorUid", "reviewerUid", "evidenceRef", policy, "approvedAt", "expiresAt")
  ON product.institution_approvals TO WORKSPACE_ROLE;
GRANT UPDATE ("revokedAt", "revokedByUid") ON product.institution_approvals TO WORKSPACE_ROLE;
GRANT INSERT (id, uid, "workspaceId", role, source, "sourceVersion", "joinedAt", "updatedAt")
  ON product.workspace_memberships TO WORKSPACE_ROLE;
GRANT SELECT ("resourceId") ON product.deletion_tombstones TO WORKSPACE_ROLE;
