FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY infrastructure/gcp/data-job/package.json infrastructure/gcp/data-job/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY backend/upstream/backend/prisma/schema.prisma ./prisma/schema.prisma
COPY backend/upstream/backend/prisma/migrations/20261024000001_data_01_workspaces/ ./prisma/migrations/20261024000001_data_01_workspaces/
COPY backend/upstream/backend/prisma/migrations/20261102000002_data_04_invitation_reissue/ ./prisma/migrations/20261102000002_data_04_invitation_reissue/
COPY backend/upstream/backend/prisma/migrations/20261103000003_data_04_institution_approval/ ./prisma/migrations/20261103000003_data_04_institution_approval/
COPY backend/upstream/backend/prisma/migrations/20261106000004_file_03_downloads/ ./prisma/migrations/20261106000004_file_03_downloads/
COPY backend/upstream/backend/prisma/migrations/20261106000005_data_06_command_revision/ ./prisma/migrations/20261106000005_data_06_command_revision/
COPY backend/upstream/backend/prisma/migrations/20261108000006_data_09_admission/ ./prisma/migrations/20261108000006_data_09_admission/
COPY backend/upstream/backend/prisma/migrations/20261120000007_job_01_outbox_delivery/ ./prisma/migrations/20261120000007_job_01_outbox_delivery/
COPY backend/upstream/backend/prisma/migrations/20261121000008_job_02_workload_jobs/ ./prisma/migrations/20261121000008_job_02_workload_jobs/
COPY backend/upstream/backend/prisma/migrations/20261121000009_job_03_admission_events/ ./prisma/migrations/20261121000009_job_03_admission_events/
COPY backend/upstream/backend/prisma/migrations/20261129000010_learning_library/ ./prisma/migrations/20261129000010_learning_library/
COPY backend/upstream/backend/prisma/migrations/20261129000011_library_reading_order/ ./prisma/migrations/20261129000011_library_reading_order/
COPY backend/upstream/backend/prisma/migrations/20261130000012_publication_revisions/ ./prisma/migrations/20261130000012_publication_revisions/
COPY backend/upstream/backend/prisma/migrations/20261130000013_library_entry_revision/ ./prisma/migrations/20261130000013_library_entry_revision/
COPY backend/upstream/backend/prisma/migrations/20261130000014_library_navigation/ ./prisma/migrations/20261130000014_library_navigation/
COPY backend/upstream/backend/prisma/migrations/20261130000015_library_topic_readings/ ./prisma/migrations/20261130000015_library_topic_readings/
COPY backend/upstream/backend/prisma/migrations/20261130000016_file_01_private_upload/ ./prisma/migrations/20261130000016_file_01_private_upload/
COPY backend/upstream/backend/prisma/migrations/20261130000017_file_02_originals/ ./prisma/migrations/20261130000017_file_02_originals/
COPY backend/upstream/backend/prisma/migrations/20261130000018_build_private_projects/ ./prisma/migrations/20261130000018_build_private_projects/
COPY backend/upstream/backend/prisma/migrations/20261130000019_project_file_uploads/ ./prisma/migrations/20261130000019_project_file_uploads/
COPY backend/upstream/backend/prisma/migrations/20261130000020_project_upload_inspections/ ./prisma/migrations/20261130000020_project_upload_inspections/
COPY backend/upstream/backend/prisma/migrations/20261130000021_build_revision_files/ ./prisma/migrations/20261130000021_build_revision_files/
COPY backend/upstream/backend/prisma/migrations/20261130000022_curriculum_ingestion/ ./prisma/migrations/20261130000022_curriculum_ingestion/
COPY backend/upstream/backend/prisma/migrations/20261207000025_continuity_kernel/ ./prisma/migrations/20261207000025_continuity_kernel/
COPY backend/upstream/backend/prisma/migrations/20261208000026_library_reading_positions/ ./prisma/migrations/20261208000026_library_reading_positions/
COPY backend/upstream/backend/prisma/migrations/20261208000027_account_workspace_preference/ ./prisma/migrations/20261208000027_account_workspace_preference/
COPY backend/upstream/backend/prisma/migrations/20261209000028_local_learning_migration/ ./prisma/migrations/20261209000028_local_learning_migration/
COPY backend/upstream/backend/prisma/migrations/20261209000029_guide_continuity/ ./prisma/migrations/20261209000029_guide_continuity/
COPY backend/upstream/backend/prisma/migrations/20261209000030_project_source_drafts/ ./prisma/migrations/20261209000030_project_source_drafts/
COPY backend/upstream/backend/prisma/migrations/20261209000031_build_runs/ ./prisma/migrations/20261209000031_build_runs/
COPY backend/upstream/backend/prisma/migrations/20261209000032_build_deployments/ ./prisma/migrations/20261209000032_build_deployments/
COPY backend/upstream/backend/prisma/migrations/20261209000033_classroom_classwork/ ./prisma/migrations/20261209000033_classroom_classwork/
COPY backend/upstream/backend/prisma/migrations/20261209000034_classroom_study_gradebook/ ./prisma/migrations/20261209000034_classroom_study_gradebook/
COPY backend/upstream/backend/prisma/migrations/20261209000035_classroom_curriculum/ ./prisma/migrations/20261209000035_classroom_curriculum/
COPY backend/upstream/backend/prisma/migrations/20261209000036_classroom_assessment/ ./prisma/migrations/20261209000036_classroom_assessment/
COPY backend/upstream/backend/prisma/migrations/20261209000037_classroom_guide/ ./prisma/migrations/20261209000037_classroom_guide/
COPY backend/upstream/backend/prisma/migrations/20261209000038_career_workspace/ ./prisma/migrations/20261209000038_career_workspace/
COPY backend/upstream/backend/prisma/migrations/20261209000039_notifications_support/ ./prisma/migrations/20261209000039_notifications_support/
COPY backend/upstream/backend/prisma/migrations/20261209000040_workspace_settings/ ./prisma/migrations/20261209000040_workspace_settings/
COPY backend/upstream/backend/prisma/migrations/20261209000041_organization_audit/ ./prisma/migrations/20261209000041_organization_audit/
COPY backend/upstream/backend/prisma/migrations/20261209000042_organization_seat_requests/ ./prisma/migrations/20261209000042_organization_seat_requests/
COPY backend/upstream/backend/prisma/migrations/20261209000043_organization_cohorts/ ./prisma/migrations/20261209000043_organization_cohorts/
COPY backend/upstream/backend/prisma/migrations/20261209000044_organization_curriculum/ ./prisma/migrations/20261209000044_organization_curriculum/
COPY backend/upstream/backend/prisma/migrations/20261209000045_organization_analytics/ ./prisma/migrations/20261209000045_organization_analytics/
COPY backend/upstream/backend/prisma/migrations/20261209000046_organization_notifications/ ./prisma/migrations/20261209000046_organization_notifications/
COPY backend/upstream/backend/prisma/migrations/20261209000047_organization_report_exports/ ./prisma/migrations/20261209000047_organization_report_exports/
COPY backend/upstream/backend/prisma/migrations/20261209000048_guardian_reports/ ./prisma/migrations/20261209000048_guardian_reports/
COPY backend/upstream/backend/prisma/migrations/20261209000049_project_draft_transfer/ ./prisma/migrations/20261209000049_project_draft_transfer/
COPY backend/upstream/backend/prisma/migrations/20261209000050_guide_conversation_transfer/ ./prisma/migrations/20261209000050_guide_conversation_transfer/
COPY backend/upstream/backend/prisma/migrations/20261209000051_classroom_editor_positions/ ./prisma/migrations/20261209000051_classroom_editor_positions/
COPY backend/upstream/backend/prisma/migrations/20261209000052_guide_saved_view/ ./prisma/migrations/20261209000052_guide_saved_view/
COPY backend/upstream/backend/prisma/migrations/20261209000053_support_case_intakes/ ./prisma/migrations/20261209000053_support_case_intakes/
COPY backend/upstream/backend/prisma/migrations/20261209000054_role_home_timestamps/ ./prisma/migrations/20261209000054_role_home_timestamps/
COPY backend/upstream/backend/prisma/migrations/20261209000055_project_learning_origin/ ./prisma/migrations/20261209000055_project_learning_origin/
COPY backend/upstream/backend/prisma/migrations/20261209000056_guide_ask_runs/ ./prisma/migrations/20261209000056_guide_ask_runs/
COPY backend/upstream/backend/prisma/migrations/20261209000057_published_topic_studies/ ./prisma/migrations/20261209000057_published_topic_studies/
COPY backend/upstream/backend/prisma/migrations/20261209000058_build_copilot/ ./prisma/migrations/20261209000058_build_copilot/
COPY backend/upstream/backend/prisma/migrations/20261209000059_interactive_build_apps/ ./prisma/migrations/20261209000059_interactive_build_apps/
COPY backend/upstream/backend/prisma/migrations/20261209000060_guide_voice_clips/ ./prisma/migrations/20261209000060_guide_voice_clips/
COPY backend/upstream/backend/prisma/migrations/20261209000061_classwork_draft_transfer/ ./prisma/migrations/20261209000061_classwork_draft_transfer/
COPY backend/upstream/backend/prisma/migrations/20261209000062_classwork_study_transfer/ ./prisma/migrations/20261209000062_classwork_study_transfer/
COPY backend/upstream/backend/prisma/migrations/20261209000063_organization_topic_reference/ ./prisma/migrations/20261209000063_organization_topic_reference/
COPY backend/upstream/backend/prisma/migrations/20261209000064_organization_membership_events/ ./prisma/migrations/20261209000064_organization_membership_events/
COPY backend/upstream/backend/prisma/migrations/20261210000065_career_mentoring/ ./prisma/migrations/20261210000065_career_mentoring/
COPY backend/upstream/backend/prisma/migrations/20261210000066_teacher_review_transfer/ ./prisma/migrations/20261210000066_teacher_review_transfer/
COPY backend/upstream/backend/prisma/migrations/20261210000067_organization_seat_transfer/ ./prisma/migrations/20261210000067_organization_seat_transfer/
COPY backend/upstream/backend/prisma/migrations/20261210000068_teacher_preparation/ ./prisma/migrations/20261210000068_teacher_preparation/
COPY backend/upstream/backend/prisma/migrations/20261210000069_teacher_preparation_transfer/ ./prisma/migrations/20261210000069_teacher_preparation_transfer/
COPY backend/upstream/backend/prisma/migrations/20261210000070_teacher_growth/ ./prisma/migrations/20261210000070_teacher_growth/
COPY backend/upstream/backend/prisma/migrations/20261210000071_guardian_report_views/ ./prisma/migrations/20261210000071_guardian_report_views/
COPY backend/upstream/backend/prisma/migrations/20261210000072_plan_deferrals/ ./prisma/migrations/20261210000072_plan_deferrals/
COPY backend/upstream/backend/prisma/migrations/20261210000073_learning_stage_transfer/ ./prisma/migrations/20261210000073_learning_stage_transfer/
COPY backend/upstream/backend/prisma/migrations/20261210000074_earlier_mentor_history/ ./prisma/migrations/20261210000074_earlier_mentor_history/
COPY backend/upstream/backend/prisma/migrations/20261210000075_stage_transition_confirmation/ ./prisma/migrations/20261210000075_stage_transition_confirmation/
COPY backend/upstream/backend/prisma/migrations/20261210000076_earlier_curriculum_drafts/ ./prisma/migrations/20261210000076_earlier_curriculum_drafts/
COPY backend/upstream/backend/prisma/migrations/20261210000077_classroom_written_questions/ ./prisma/migrations/20261210000077_classroom_written_questions/
COPY backend/upstream/backend/prisma/migrations/20261210000078_earlier_career_directions/ ./prisma/migrations/20261210000078_earlier_career_directions/
COPY backend/upstream/backend/prisma/migrations/20261210000079_earlier_classroom_submissions/ ./prisma/migrations/20261210000079_earlier_classroom_submissions/
COPY backend/upstream/backend/prisma/migrations/20261214000080_classroom_join_requests/ ./prisma/migrations/20261214000080_classroom_join_requests/
COPY backend/upstream/backend/prisma/migrations/20261215000081_classroom_profile_photos/ ./prisma/migrations/20261215000081_classroom_profile_photos/
COPY backend/upstream/backend/prisma/migrations/20261219000082_classroom_cover/ ./prisma/migrations/20261219000082_classroom_cover/
COPY backend/upstream/backend/prisma/migrations/20261219000083_classroom_cover_photo/ ./prisma/migrations/20261219000083_classroom_cover_photo/
COPY backend/upstream/backend/prisma/migrations/20261219000084_classroom_code_revision/ ./prisma/migrations/20261219000084_classroom_code_revision/
COPY backend/upstream/backend/prisma/migrations/20261219000085_classroom_code_status/ ./prisma/migrations/20261219000085_classroom_code_status/
COPY backend/upstream/backend/prisma/migrations/20261219000086_teacher_comment_bank/ ./prisma/migrations/20261219000086_teacher_comment_bank/
COPY backend/upstream/backend/prisma/migrations/20261219000087_classroom_announcements/ ./prisma/migrations/20261219000087_classroom_announcements/
COPY backend/upstream/backend/prisma/migrations/20261220000088_classroom_assignment_materials/ ./prisma/migrations/20261220000088_classroom_assignment_materials/
COPY backend/upstream/backend/prisma/migrations/20261220000089_assignment_distribution/ ./prisma/migrations/20261220000089_assignment_distribution/
COPY backend/upstream/backend/prisma/migrations/20261220000090_unsubmitted_work_marks/ ./prisma/migrations/20261220000090_unsubmitted_work_marks/
COPY backend/upstream/backend/prisma/migrations/20261220000091_classroom_management/ ./prisma/migrations/20261220000091_classroom_management/
COPY backend/upstream/backend/prisma/migrations/20261221000092_workspace_files/ ./prisma/migrations/20261221000092_workspace_files/
COPY backend/upstream/backend/prisma/migrations/20261221000093_workspace_apps/ ./prisma/migrations/20261221000093_workspace_apps/
COPY backend/upstream/backend/prisma/migrations/20261221000094_workspace_file_flows/ ./prisma/migrations/20261221000094_workspace_file_flows/
COPY backend/upstream/backend/prisma/migrations/20261221000095_calendar_flows/ ./prisma/migrations/20261221000095_calendar_flows/
COPY backend/upstream/backend/prisma/migrations/20261221000096_task_flows/ ./prisma/migrations/20261221000096_task_flows/
COPY backend/upstream/backend/prisma/migrations/20261221000097_message_flows/ ./prisma/migrations/20261221000097_message_flows/
COPY backend/upstream/backend/prisma/migrations/20261221000098_meeting_flows/ ./prisma/migrations/20261221000098_meeting_flows/
COPY backend/upstream/backend/prisma/migrations/20261222000099_workspace_file_access/ ./prisma/migrations/20261222000099_workspace_file_access/
COPY backend/upstream/backend/prisma/migrations/20261222000100_workspace_file_cleanup/ ./prisma/migrations/20261222000100_workspace_file_cleanup/
COPY backend/upstream/backend/prisma/migrations/20261222000101_workspace_file_visibility/ ./prisma/migrations/20261222000101_workspace_file_visibility/
COPY backend/upstream/backend/prisma/migrations/20261222000102_workspace_file_share_expiry/ ./prisma/migrations/20261222000102_workspace_file_share_expiry/
COPY backend/upstream/backend/prisma/migrations/20261223000103_workspace_comment_collab/ ./prisma/migrations/20261223000103_workspace_comment_collab/
COPY backend/upstream/backend/prisma/migrations/20261224000104_task_parity_fields/ ./prisma/migrations/20261224000104_task_parity_fields/
COPY backend/upstream/backend/prisma/migrations/20261224000105_message_depth/ ./prisma/migrations/20261224000105_message_depth/
COPY backend/upstream/backend/prisma/migrations/20261224000106_form_depth/ ./prisma/migrations/20261224000106_form_depth/
COPY backend/upstream/backend/prisma/migrations/20261227000107_assignment_lifecycle/ ./prisma/migrations/20261227000107_assignment_lifecycle/
COPY backend/upstream/backend/prisma/migrations/20261227000108_self_review_versions/ ./prisma/migrations/20261227000108_self_review_versions/
COPY backend/upstream/backend/prisma/migrations/20261229000109_project_guided_brief/ ./prisma/migrations/20261229000109_project_guided_brief/
COPY backend/upstream/backend/prisma/migrations/20261229000110_ai_usage_accounting/ ./prisma/migrations/20261229000110_ai_usage_accounting/
COPY backend/upstream/backend/prisma/migrations/20261229000111_classroom_teacher_approvals/ ./prisma/migrations/20261229000111_classroom_teacher_approvals/
COPY backend/upstream/backend/src/data/ ./src/data/
COPY infrastructure/gcp/data-job/tsconfig.json ./tsconfig.json
RUN ./node_modules/.bin/prisma generate && ./node_modules/.bin/tsc -p tsconfig.json && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ARG VISIONARY_RELEASE_COMMIT
ENV NODE_ENV=production VISIONARY_RELEASE_COMMIT=$VISIONARY_RELEASE_COMMIT
LABEL org.opencontainers.image.revision=$VISIONARY_RELEASE_COMMIT
WORKDIR /app/backend
COPY infrastructure/gcp/data-job/private-sql-job.mjs ./
COPY --from=build --chown=node:node /build/node_modules ./node_modules
COPY --from=build --chown=node:node /build/dist ./dist
COPY --from=build --chown=node:node /build/prisma/migrations/20261024000001_data_01_workspaces/ ./prisma/migrations/20261024000001_data_01_workspaces/
COPY --from=build --chown=node:node /build/prisma/migrations/20261102000002_data_04_invitation_reissue/ ./prisma/migrations/20261102000002_data_04_invitation_reissue/
COPY --from=build --chown=node:node /build/prisma/migrations/20261103000003_data_04_institution_approval/ ./prisma/migrations/20261103000003_data_04_institution_approval/
COPY --from=build --chown=node:node /build/prisma/migrations/20261106000004_file_03_downloads/ ./prisma/migrations/20261106000004_file_03_downloads/
COPY --from=build --chown=node:node /build/prisma/migrations/20261106000005_data_06_command_revision/ ./prisma/migrations/20261106000005_data_06_command_revision/
COPY --from=build --chown=node:node /build/prisma/migrations/20261108000006_data_09_admission/ ./prisma/migrations/20261108000006_data_09_admission/
COPY --from=build --chown=node:node /build/prisma/migrations/20261120000007_job_01_outbox_delivery/ ./prisma/migrations/20261120000007_job_01_outbox_delivery/
COPY --from=build --chown=node:node /build/prisma/migrations/20261121000008_job_02_workload_jobs/ ./prisma/migrations/20261121000008_job_02_workload_jobs/
COPY --from=build --chown=node:node /build/prisma/migrations/20261121000009_job_03_admission_events/ ./prisma/migrations/20261121000009_job_03_admission_events/
COPY --from=build --chown=node:node /build/prisma/migrations/20261129000010_learning_library/ ./prisma/migrations/20261129000010_learning_library/
COPY --from=build --chown=node:node /build/prisma/migrations/20261129000011_library_reading_order/ ./prisma/migrations/20261129000011_library_reading_order/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000012_publication_revisions/ ./prisma/migrations/20261130000012_publication_revisions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000013_library_entry_revision/ ./prisma/migrations/20261130000013_library_entry_revision/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000014_library_navigation/ ./prisma/migrations/20261130000014_library_navigation/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000015_library_topic_readings/ ./prisma/migrations/20261130000015_library_topic_readings/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000016_file_01_private_upload/ ./prisma/migrations/20261130000016_file_01_private_upload/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000017_file_02_originals/ ./prisma/migrations/20261130000017_file_02_originals/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000018_build_private_projects/ ./prisma/migrations/20261130000018_build_private_projects/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000019_project_file_uploads/ ./prisma/migrations/20261130000019_project_file_uploads/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000020_project_upload_inspections/ ./prisma/migrations/20261130000020_project_upload_inspections/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000021_build_revision_files/ ./prisma/migrations/20261130000021_build_revision_files/
COPY --from=build --chown=node:node /build/prisma/migrations/20261130000022_curriculum_ingestion/ ./prisma/migrations/20261130000022_curriculum_ingestion/
COPY --from=build --chown=node:node /build/prisma/migrations/20261207000025_continuity_kernel/ ./prisma/migrations/20261207000025_continuity_kernel/
COPY --from=build --chown=node:node /build/prisma/migrations/20261208000026_library_reading_positions/ ./prisma/migrations/20261208000026_library_reading_positions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261208000027_account_workspace_preference/ ./prisma/migrations/20261208000027_account_workspace_preference/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000028_local_learning_migration/ ./prisma/migrations/20261209000028_local_learning_migration/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000029_guide_continuity/ ./prisma/migrations/20261209000029_guide_continuity/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000030_project_source_drafts/ ./prisma/migrations/20261209000030_project_source_drafts/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000031_build_runs/ ./prisma/migrations/20261209000031_build_runs/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000032_build_deployments/ ./prisma/migrations/20261209000032_build_deployments/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000033_classroom_classwork/ ./prisma/migrations/20261209000033_classroom_classwork/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000034_classroom_study_gradebook/ ./prisma/migrations/20261209000034_classroom_study_gradebook/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000035_classroom_curriculum/ ./prisma/migrations/20261209000035_classroom_curriculum/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000036_classroom_assessment/ ./prisma/migrations/20261209000036_classroom_assessment/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000037_classroom_guide/ ./prisma/migrations/20261209000037_classroom_guide/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000038_career_workspace/ ./prisma/migrations/20261209000038_career_workspace/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000039_notifications_support/ ./prisma/migrations/20261209000039_notifications_support/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000040_workspace_settings/ ./prisma/migrations/20261209000040_workspace_settings/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000041_organization_audit/ ./prisma/migrations/20261209000041_organization_audit/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000042_organization_seat_requests/ ./prisma/migrations/20261209000042_organization_seat_requests/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000043_organization_cohorts/ ./prisma/migrations/20261209000043_organization_cohorts/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000044_organization_curriculum/ ./prisma/migrations/20261209000044_organization_curriculum/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000045_organization_analytics/ ./prisma/migrations/20261209000045_organization_analytics/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000046_organization_notifications/ ./prisma/migrations/20261209000046_organization_notifications/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000047_organization_report_exports/ ./prisma/migrations/20261209000047_organization_report_exports/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000048_guardian_reports/ ./prisma/migrations/20261209000048_guardian_reports/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000049_project_draft_transfer/ ./prisma/migrations/20261209000049_project_draft_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000050_guide_conversation_transfer/ ./prisma/migrations/20261209000050_guide_conversation_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000051_classroom_editor_positions/ ./prisma/migrations/20261209000051_classroom_editor_positions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000052_guide_saved_view/ ./prisma/migrations/20261209000052_guide_saved_view/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000053_support_case_intakes/ ./prisma/migrations/20261209000053_support_case_intakes/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000054_role_home_timestamps/ ./prisma/migrations/20261209000054_role_home_timestamps/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000055_project_learning_origin/ ./prisma/migrations/20261209000055_project_learning_origin/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000056_guide_ask_runs/ ./prisma/migrations/20261209000056_guide_ask_runs/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000057_published_topic_studies/ ./prisma/migrations/20261209000057_published_topic_studies/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000058_build_copilot/ ./prisma/migrations/20261209000058_build_copilot/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000059_interactive_build_apps/ ./prisma/migrations/20261209000059_interactive_build_apps/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000060_guide_voice_clips/ ./prisma/migrations/20261209000060_guide_voice_clips/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000061_classwork_draft_transfer/ ./prisma/migrations/20261209000061_classwork_draft_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000062_classwork_study_transfer/ ./prisma/migrations/20261209000062_classwork_study_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000063_organization_topic_reference/ ./prisma/migrations/20261209000063_organization_topic_reference/
COPY --from=build --chown=node:node /build/prisma/migrations/20261209000064_organization_membership_events/ ./prisma/migrations/20261209000064_organization_membership_events/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000065_career_mentoring/ ./prisma/migrations/20261210000065_career_mentoring/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000066_teacher_review_transfer/ ./prisma/migrations/20261210000066_teacher_review_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000067_organization_seat_transfer/ ./prisma/migrations/20261210000067_organization_seat_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000068_teacher_preparation/ ./prisma/migrations/20261210000068_teacher_preparation/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000069_teacher_preparation_transfer/ ./prisma/migrations/20261210000069_teacher_preparation_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000070_teacher_growth/ ./prisma/migrations/20261210000070_teacher_growth/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000071_guardian_report_views/ ./prisma/migrations/20261210000071_guardian_report_views/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000072_plan_deferrals/ ./prisma/migrations/20261210000072_plan_deferrals/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000073_learning_stage_transfer/ ./prisma/migrations/20261210000073_learning_stage_transfer/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000074_earlier_mentor_history/ ./prisma/migrations/20261210000074_earlier_mentor_history/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000075_stage_transition_confirmation/ ./prisma/migrations/20261210000075_stage_transition_confirmation/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000076_earlier_curriculum_drafts/ ./prisma/migrations/20261210000076_earlier_curriculum_drafts/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000077_classroom_written_questions/ ./prisma/migrations/20261210000077_classroom_written_questions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000078_earlier_career_directions/ ./prisma/migrations/20261210000078_earlier_career_directions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261210000079_earlier_classroom_submissions/ ./prisma/migrations/20261210000079_earlier_classroom_submissions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261214000080_classroom_join_requests/ ./prisma/migrations/20261214000080_classroom_join_requests/
COPY --from=build --chown=node:node /build/prisma/migrations/20261215000081_classroom_profile_photos/ ./prisma/migrations/20261215000081_classroom_profile_photos/
COPY --from=build --chown=node:node /build/prisma/migrations/20261219000082_classroom_cover/ ./prisma/migrations/20261219000082_classroom_cover/
COPY --from=build --chown=node:node /build/prisma/migrations/20261219000083_classroom_cover_photo/ ./prisma/migrations/20261219000083_classroom_cover_photo/
COPY --from=build --chown=node:node /build/prisma/migrations/20261219000084_classroom_code_revision/ ./prisma/migrations/20261219000084_classroom_code_revision/
COPY --from=build --chown=node:node /build/prisma/migrations/20261219000085_classroom_code_status/ ./prisma/migrations/20261219000085_classroom_code_status/
COPY --from=build --chown=node:node /build/prisma/migrations/20261219000086_teacher_comment_bank/ ./prisma/migrations/20261219000086_teacher_comment_bank/
COPY --from=build --chown=node:node /build/prisma/migrations/20261219000087_classroom_announcements/ ./prisma/migrations/20261219000087_classroom_announcements/
COPY --from=build --chown=node:node /build/prisma/migrations/20261220000088_classroom_assignment_materials/ ./prisma/migrations/20261220000088_classroom_assignment_materials/
COPY --from=build --chown=node:node /build/prisma/migrations/20261220000089_assignment_distribution/ ./prisma/migrations/20261220000089_assignment_distribution/
COPY --from=build --chown=node:node /build/prisma/migrations/20261220000090_unsubmitted_work_marks/ ./prisma/migrations/20261220000090_unsubmitted_work_marks/
COPY --from=build --chown=node:node /build/prisma/migrations/20261220000091_classroom_management/ ./prisma/migrations/20261220000091_classroom_management/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000092_workspace_files/ ./prisma/migrations/20261221000092_workspace_files/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000093_workspace_apps/ ./prisma/migrations/20261221000093_workspace_apps/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000094_workspace_file_flows/ ./prisma/migrations/20261221000094_workspace_file_flows/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000095_calendar_flows/ ./prisma/migrations/20261221000095_calendar_flows/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000096_task_flows/ ./prisma/migrations/20261221000096_task_flows/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000097_message_flows/ ./prisma/migrations/20261221000097_message_flows/
COPY --from=build --chown=node:node /build/prisma/migrations/20261221000098_meeting_flows/ ./prisma/migrations/20261221000098_meeting_flows/
COPY --from=build --chown=node:node /build/prisma/migrations/20261222000099_workspace_file_access/ ./prisma/migrations/20261222000099_workspace_file_access/
COPY --from=build --chown=node:node /build/prisma/migrations/20261222000100_workspace_file_cleanup/ ./prisma/migrations/20261222000100_workspace_file_cleanup/
COPY --from=build --chown=node:node /build/prisma/migrations/20261222000101_workspace_file_visibility/ ./prisma/migrations/20261222000101_workspace_file_visibility/
COPY --from=build --chown=node:node /build/prisma/migrations/20261222000102_workspace_file_share_expiry/ ./prisma/migrations/20261222000102_workspace_file_share_expiry/
COPY --from=build --chown=node:node /build/prisma/migrations/20261223000103_workspace_comment_collab/ ./prisma/migrations/20261223000103_workspace_comment_collab/
COPY --from=build --chown=node:node /build/prisma/migrations/20261224000104_task_parity_fields/ ./prisma/migrations/20261224000104_task_parity_fields/
COPY --from=build --chown=node:node /build/prisma/migrations/20261224000105_message_depth/ ./prisma/migrations/20261224000105_message_depth/
COPY --from=build --chown=node:node /build/prisma/migrations/20261224000106_form_depth/ ./prisma/migrations/20261224000106_form_depth/
COPY --from=build --chown=node:node /build/prisma/migrations/20261227000107_assignment_lifecycle/ ./prisma/migrations/20261227000107_assignment_lifecycle/
COPY --from=build --chown=node:node /build/prisma/migrations/20261227000108_self_review_versions/ ./prisma/migrations/20261227000108_self_review_versions/
COPY --from=build --chown=node:node /build/prisma/migrations/20261229000109_project_guided_brief/ ./prisma/migrations/20261229000109_project_guided_brief/
COPY --from=build --chown=node:node /build/prisma/migrations/20261229000110_ai_usage_accounting/ ./prisma/migrations/20261229000110_ai_usage_accounting/
COPY --from=build --chown=node:node /build/prisma/migrations/20261229000111_classroom_teacher_approvals/ ./prisma/migrations/20261229000111_classroom_teacher_approvals/
USER node
ENTRYPOINT ["node", "dist/src/data/migration-command.js"]
CMD ["plan"]
