# Guide history and reading position

Ask saves conversation titles, the history filter, selected conversation, message page and reading anchor for the signed-in account and workspace. The initial Ask document restores the saved view. A specific conversation link opens that conversation after the current access check. A search uses the account's saved title query, so the address contains a search marker. The authenticated save request carries the search text.

The Guide service checks the current workspace role and conversation owner before reading or saving a view. A linked Classroom conversation also requires active enrollment. The title and saved view have their own revisions. A stale save offers a recovery action while the current view stays open. Existing questions, published curriculum links, and earlier archived messages use the same owning records.

## Release checks

- Apply migration 52 through the existing data job after the Guide and device history migrations. It adds a saved-view table and an independent title revision.
- Apply [Guide grants](grants.sql) to the workspace runtime role. The optional device importer uses the [separate device insert grant](device-transfer-grants.sql).
- Use the existing staging jobs to verify the scoped grants. Then sign in twice with the disposable account, save a title filter, open an earlier message page and scroll to a specific message. Confirm that opening Ask on the second sign-in restores the filter, thread, page and reading anchor. Check that a different account receives its own view and that revoking enrollment removes the saved Classroom conversation.
- The [browser rehearsal](../../../frontend/scripts/qa-guide-continuity.mjs) uses independent signed-in browser contexts, disposable PostgreSQL and Firebase emulators, and the compiled SSR application. It also checks replay, draft conflict recovery and the unavailable model state.
