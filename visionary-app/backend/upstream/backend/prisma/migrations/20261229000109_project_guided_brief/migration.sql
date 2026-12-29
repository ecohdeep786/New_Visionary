BEGIN;

ALTER TABLE build_projects
  DROP CONSTRAINT build_projects_learning_origin_valid,
  ADD CONSTRAINT build_projects_learning_origin_valid CHECK (
    CASE
      WHEN learning_origin IS NULL THEN TRUE
      WHEN jsonb_typeof(learning_origin) <> 'object' THEN FALSE
      ELSE COALESCE(
        learning_origin - ARRAY['sessionId', 'sourceRevision', 'title', 'brief'] = '{}'::jsonb
        AND jsonb_typeof(learning_origin->'sessionId') = 'string'
        AND jsonb_typeof(learning_origin->'sourceRevision') = 'string'
        AND jsonb_typeof(learning_origin->'title') = 'string'
        AND learning_origin->>'sessionId' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
        AND learning_origin->>'sourceRevision' ~ '^[a-f0-9]{64}$'
        AND char_length(learning_origin->>'title') <= 240
        AND length(btrim(learning_origin->>'title')) > 0
        AND learning_origin->>'title' !~ '[[:cntrl:]]'
        AND CASE
          WHEN NOT (learning_origin ? 'brief') THEN TRUE
          WHEN jsonb_typeof(learning_origin->'brief') <> 'object' THEN FALSE
          ELSE (learning_origin->'brief') - ARRAY['objective','criteriaVersion','rubric','practiceCount','evidenceDigest'] = '{}'::jsonb
            AND learning_origin->'brief'->'objective' = learning_origin->'title'
            AND learning_origin->'brief'->>'criteriaVersion' = 'published-study-v1'
            AND learning_origin->'brief'->>'rubric' = 'apply-review-v1'
            AND jsonb_typeof(learning_origin->'brief'->'practiceCount') = 'number'
            AND learning_origin->'brief'->>'practiceCount' ~ '^[1-8]$'
            AND jsonb_typeof(learning_origin->'brief'->'evidenceDigest') = 'string'
            AND learning_origin->'brief'->>'evidenceDigest' ~ '^[a-f0-9]{64}$'
        END,
        FALSE
      )
    END
  );

COMMIT;
