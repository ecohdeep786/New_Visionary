-- Apply only to the private project download reader.
GRANT SELECT(id,uid,purpose,"resourceId","consentVersion","grantedAt","expiresAt","revokedAt") ON product.consent_grants TO PROJECT_ROLE;
