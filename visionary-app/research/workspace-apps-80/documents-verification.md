# Visionary Documents verification

**Latest check** — [Live Classroom documents and synchronization](live-classroom-sync-verification.md) covers live assignment text, recovery and three independent browser sessions. The [earlier classroom check](classroom-collaboration-verification.md) covers named editing and access reduction. The observations below predate the integrated local provider.

**Earlier follow-up.** The [suite review](workspace-integration-verification.md) established that the computer File store and online editor service are separate. This corrects the earlier disconnected-storage diagnosis below.

**Decision — keep Documents open for integration testing.** Student and Teacher can create and resume a writing task. They could not share it through Files in the running environment. No production changes were made.

## What was compared

The in-app browser review covered Google Docs home, template and sort controls, the open editor's File, Edit, View, Insert, Format, Tools, Extensions and Help menus, and the citation source form. No Google file content was changed. Menu inspection establishes what the reference offers. It does not establish functional equivalence.

Visionary keeps the product navigation and account controls. The Documents library owns templates, document search and sorting. Search and folder views offer New when the template strip is absent. The editor keeps Back in the title row and a single outline toggle beside File. A separate menu row prevents Share from covering writing commands. The tools panel gives the page priority over the outline and stacks below the page at phone width.

## Browser evidence

The tests used a private QA document in each existing session at [Student 5197](http://student.localhost:5197/dashboard/documents) and [Teacher 5198](http://teacher.localhost:5198/dashboard/documents).

| Workflow | Observed result |
| --- | --- |
| Create, rename, type immediately and reopen | The test initially lost text and reverted the title. Both roles retained the corrected title and body after the write queue change. The names were present in Documents search. |
| Sources and references | Student inserted an MLA citation and changed to Chicago author–date. Teacher used APA. The sample source, page locator and reference text survived a reload. |
| Variables | Two Lesson values changed together. Undo restored both previous values. Redo and reload retained both replacements. |
| Linked Sheets chart | Both roles selected a chart, saved it, refreshed it in Linked objects and reopened it. The running service rejected native chart blocks. The compatibility representation restored the chart from table data. |
| History and viewing | Both histories showed saved revisions. Switching to Viewing disabled citation style changes and hid editing actions. This checks the UI mode only. |
| Export | Both roles triggered a Word download and opened a PDF print preview. The Teacher preview showed the citation, bibliography, variables and chart. No physical printing, saved PDF inspection or Word round-trip was performed. |
| Library and phone | Search found each test title. Last edited here could be selected. New appeared in search and the blank starter appeared on the main library screen. At 390 × 844 the Teacher editor, source panel, chart caption and preview fit without the outline toggle covering text. |
| Sharing and cleanup | Both Share dialogs and both Move to trash attempts reported disconnected workspace Files storage. No sharing grants, messages or permanent deletions were made. |

## Integration work before sign-off

1. Connect a compatible Files and Documents service in the approved test environment. Confirm matching names in Files, Documents and shared views, then check folder moves, stars, Trash and restore. The fallback name lives in document content. The older service may show a stale title outside the first 16 document previews.
2. Use authorized test accounts to verify viewer, commenter and editor grants, revocation, simultaneous edits, reconnect and version restore. Test a Teacher lesson shared with a Student through the product and check access again after revocation.
3. Repeat native chart and drawing saves against the current server. Compatibility retries only the specific unsupported-block response. It does not retry a conflict, permission denial or ambiguous network failure.
4. Verify citation rules against university examples before recommending the generated references for assessed work. Source details are manually entered. The current formatter handles basic single-author examples. Automatic metadata lookup, exhaustive style rules and multi-author handling remain open. Refresh a generated list with Update bibliography after changing sources.
5. Verify keyboard and screen-reader flows, further phone sizes, offline recovery, large documents and export fidelity across readers. Last opened here and Last edited here use in-memory account and workspace history for this session.
6. Decide which advanced workflows need a Visionary service or provider. Approvals, signing, translation, dictionary lookup, add-ons and activity reporting were outside the verified implementation. Check against the existing product before adding any second navigation or activity surface.

## Test artifacts

The running service left **QA Documents 5197 · Source check** and **QA Documents 5198 · Lesson check** in their respective libraries. Move only these test documents to recoverable Trash once storage works. Test Word downloads may remain in the browser's download location.

Focused checks cover field binding, preserving authored text, safe rendering, reference regeneration and compatibility writes in `frontend/tests/document-fields.test.mjs`. The compiled server validator is exercised by `backend/tests/contracts/workspace-apps/document-fields.test.mjs`. These tests do not require or prove a hosted deployment.
