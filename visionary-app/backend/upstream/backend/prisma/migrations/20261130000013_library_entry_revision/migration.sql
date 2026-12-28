-- Existing navigation has no reviewed node revision. Only fresh, pinned entries can be served.
ALTER TABLE library_entries ADD COLUMN content_revision integer CHECK (content_revision >= 0);
