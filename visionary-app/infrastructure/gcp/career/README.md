# Career workspace release

Migration 38 creates the goal, evidence, self-review, portfolio and receipt tables. The existing data job applies the registry. Apply [the Career grants](grants.sql) to the reviewed workspace runtime role for that environment. Build evidence and portfolio previews use the existing project runtime account and saved source editor.

Apply migration 70 before enabling this revision. It assigns earlier goals to the professional namespace and enables adult teachers to use Teacher Growth in their personal workspaces. The workspace role uses the existing Career grants. Apply the updated [Ask worker Career grants](../guide/ask-worker-career-grants.sql) to the dedicated Ask worker role before it serves goal mentoring.

Enable `DATA_CAREER_ENABLED=true` after the migration and grants pass verification. Service readiness checks the Career tables, the goal kind and the allowed update columns. Personal Learn evidence uses the existing lesson service. Company evidence uses project revisions in the current company workspace.

For staging acceptance, use two verified accounts in separate authenticated sessions. Create a goal with a Build revision and private reflection. Check that Home returns to the saved step on a second sign-in. Preview and share the chosen revision, then save a newer project revision. The recipient should still see the earlier revision. Revoke the link and confirm the recipient receives an unavailable response on the next read. Check company and personal scope before and after leaving the company.
