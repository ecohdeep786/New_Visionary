-- Apply after migration 50 and the existing Guide and transfer ledger grants.
GRANT INSERT ("conversationId", "deviceFingerprint", "sequence", "role", "text", "createdAt")
  ON product.guide_device_turns TO WORKSPACE_ROLE;
