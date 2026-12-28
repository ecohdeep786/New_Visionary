BEGIN;

CREATE TABLE guardian_report_views (
  link_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  section text NOT NULL CHECK (section IN ('learning','practice','updates')),
  scroll_top integer NOT NULL CHECK (scroll_top BETWEEN 0 AND 12000),
  prompt text CHECK (prompt IS NULL OR prompt IN ('learning','practice','updates')),
  question_id uuid,
  PRIMARY KEY (link_id, snapshot_id),
  FOREIGN KEY (link_id, snapshot_id) REFERENCES guardian_report_snapshots(link_id, id) ON DELETE CASCADE,
  FOREIGN KEY (link_id, snapshot_id, question_id) REFERENCES guardian_questions(link_id, snapshot_id, id) ON DELETE CASCADE
);

INSERT INTO guardian_report_views (link_id, snapshot_id, section, scroll_top, prompt, question_id)
SELECT p.link_id, p.snapshot_id, p.section, p.scroll_top, p.prompt, p.question_id
FROM guardian_report_positions p
JOIN guardian_links l ON l.id=p.link_id AND l.guardian_uid=p.uid AND l.guardian_workspace=p.workspace_id;

COMMIT;
