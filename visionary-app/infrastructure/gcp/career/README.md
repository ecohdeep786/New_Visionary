# Career workspace release

Migration 38 creates the goal, evidence, self-review, portfolio and receipt tables. The existing data job applies the registry. Apply [the Career grants](grants.sql) to the reviewed workspace runtime role for that environment. Build evidence and portfolio previews use the existing project runtime account and saved source editor.

Apply migration 70 before enabling this revision. It assigns earlier goals to the professional namespace and enables adult teachers to use Teacher Growth in their personal workspaces. The workspace role uses the existing Career grants. Apply the updated [Ask worker Career grants](../guide/ask-worker-career-grants.sql) to the dedicated Ask worker role before it serves goal mentoring.

Migration 78 stores earlier personal goal drafts and their original source. Apply the updated Career grants to the workspace runtime role and the [saved-work grants](../privacy/saved-work-grants.sql) to the account export worker. With `DATA_LOCAL_MIGRATION_ENABLED=true`, Settings can restore eligible earlier drafts to Career and Teacher Growth. Only confirmed drafts appear in the owning account.

Enable `DATA_CAREER_ENABLED=true` after the migrations and grants pass verification. Service readiness checks the Career tables, the goal kind and the allowed update columns. Personal Learn evidence uses the existing lesson service. Company evidence uses project revisions in the current company workspace.

For staging acceptance, use two verified accounts in separate authenticated sessions. Create a goal with a Build revision and private reflection. Check that Home returns to the saved step on a second sign-in. Preview and share the chosen revision, then save a newer project revision. The recipient should still see the earlier revision. Revoke the link and confirm the recipient receives an unavailable response on the next read. Check company and personal scope before and after leaving the company.

For earlier drafts, verify a compatible saved goal and editor backup for each role. Interrupt the receipt response, edit the restored draft from a fresh sign-in and retry the original transfer. The retry should retain the newer draft and clear only the reviewed local copy. Add a category and skill and create the goal from the earlier draft. Check the personal export for the original text, updated draft and conversion date. Check that another account cannot open the draft.
