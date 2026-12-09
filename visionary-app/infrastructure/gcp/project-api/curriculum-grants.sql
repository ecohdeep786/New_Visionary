-- Applied by the migration identity after verified curriculum publication.
-- The runtime can browse released content and save preparation requests only.
GRANT SELECT ON product.curriculum_releases TO PROJECT_ROLE;
GRANT SELECT ON product.curriculum_sources TO PROJECT_ROLE;
GRANT SELECT ON product.curriculum_exam_rules TO PROJECT_ROLE;
GRANT SELECT ON product.concept_prerequisites TO PROJECT_ROLE;
GRANT SELECT ON product.board_master TO PROJECT_ROLE;
GRANT SELECT ON product.grade_master TO PROJECT_ROLE;
GRANT SELECT ON product.subject_master TO PROJECT_ROLE;
GRANT SELECT ON product.book_master TO PROJECT_ROLE;
GRANT SELECT ON product.chapter_master TO PROJECT_ROLE;
GRANT SELECT ON product.topic_master TO PROJECT_ROLE;
GRANT SELECT ON product.subtopic_master TO PROJECT_ROLE;
GRANT SELECT ON product.published_topic_studies TO PROJECT_ROLE;
GRANT SELECT, INSERT, UPDATE ON product.curriculum_preparation_requests TO PROJECT_ROLE;
