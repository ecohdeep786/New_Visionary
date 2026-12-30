# DATA-01 · Domain schema and index review

On 29 December 2026 Codex continued [KAN-36](https://visionary-team.atlassian.net/browse/KAN-36)
on `codex/deepseek-kan-36-data-ddl` from published dev
`3cf8eb81452821bb47b559847cd231e5e9fe8e37`. The earlier approved repository and UID
linkage are ancestors of this revision. The candidate is the commit containing
this note. Jira records the exact commit, independent decision and integrated CI.

## Review scope

The requested enabler is the schema, authority and index review. The new
DATA-01 test uses the existing disposable PostgreSQL fixture, real migration
registry, generated Prisma model and physical PostgreSQL catalog. It runs
under `npm run data:check`. No feature route, migration, shared data, dependency,
gateway or permission is changed. Reverting the test has no data effect.

The registry contains 106 domain versions through 108. The curriculum history
is separate. Across the domain, 179 physical tables match modeled names and
262 validated foreign keys match their exact ordered columns and targets.
Person owns the UID. No relationship points into the legacy User domain.
The comparison covers workspaces, memberships, consent, releases, evidence,
classrooms, projects and operational records. This checks referential integrity.
Each caller still needs server authorization at execution time.

77 referencing field sets lack a valid, ready, unconditional index with those
fields first. Partial indexes are excluded from that count. Foreign keys
ensure validity without requiring an independent index on every child.
The two examples raised in Jira use composite access paths during normal reads.

| Synthetic query | Rows in table | Matching rows | Plan observed during local replay |
| --- | ---: | ---: | --- |
| Active children in one workspace and folder | 13,312 | 12 | workspace_items_tree_idx |
| Children of one published node at an exact digest | 12,416 | 96 | library_entries_pkey |
| Current account grant for one UID, purpose and version | 4,096 | 1 | consent_grants_account_scope_key |

The folder query follows the traversal in `workspace-files.search.ts`.
The library query isolates the publication, digest and hierarchy part of the
read. It does not measure the entire learner page. Different valid selective
index plans are acceptable. A foreign workspace, unrelated membership, stale
edition digest and stale consent version each returned no rows. The fixtures
also exercise an unknown UID after an attempted revocation. The failed
transaction preserved the prior state. A retry revoked just the matching
version and a second retry changed nothing.

## Evidence and limits

At 12:42 UTC, the Node 24 guarded TypeScript data build and the in-process
PostgreSQL replay with PGlite 0.6.1 exited zero. The replay ran all registered
statements and the catalog, workload and recovery checks. It returned 104
retained workspace rows for the selected owner. The local engine is temporary
and outside this repository. Native PostgreSQL CI additionally verifies the
Prisma transport, registry receipts, replay with zero outstanding migrations,
and retained counts. [Prior CI](https://github.com/ecohdeep786/New_Visionary/actions/runs/52518444818/job/162481484847)
also exercised earlier populated versions and rollback refusal.

No measured scoped lookup here warrants a new standalone parent or content
index. Review bulk maintenance separately if an authorized operation needs it.
These checks establish no production throughput or deletion permission.
[Capacity](https://visionary-team.atlassian.net/browse/KAN-125),
[connected consent](https://visionary-team.atlassian.net/browse/KAN-40),
[command delivery](https://visionary-team.atlassian.net/browse/KAN-41),
[recovery rehearsal](https://visionary-team.atlassian.net/browse/KAN-123)
and [foundation acceptance](https://visionary-team.atlassian.net/browse/KAN-169)
retain their own integration criteria. The review makes no new release decision.
