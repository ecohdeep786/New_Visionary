BEGIN;

CREATE TABLE stage_transition_confirmations (
  transition_id uuid PRIMARY KEY REFERENCES stage_transitions(id) ON DELETE CASCADE,
  confirmed_at timestamptz(3) NOT NULL
);

INSERT INTO stage_transition_confirmations(transition_id,confirmed_at)
SELECT t.id,min(m."completedAt") AT TIME ZONE 'UTC'
FROM stage_transitions t
JOIN local_migrations m ON m.uid=t.uid AND m."workspaceId"=t.workspace_id
JOIN local_migration_items i ON i."migrationId"=m.id AND i."objectId"=t.id::text
JOIN local_migration_batches b ON b."migrationId"=m.id AND b."batchIndex"=i."batchIndex"
WHERE i.kind='stageRecords' AND i."sourceId"=t.original->>'id'
  AND m."completedAt" IS NOT NULL AND b."appliedAt" IS NOT NULL
GROUP BY t.id;

COMMIT;
