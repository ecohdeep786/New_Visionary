# Learning library

The signed-in library opens at `/dashboard/learn/sources`. Learning history links to it. The saved section uses the existing account-owned `GET /api/account/learning/sessions?workspaceId=…` and `GET /api/account/learning/sessions/:sessionId` reads. Saved sessions follow the server cursor in pages of 20. Opening a detail preserves the return page. A detail response must match the current account, workspace and requested session. These are references recorded at the time of learning. They establish no publication or translation rights.

## Signed-in catalog service

The registered catalog endpoint is opt-in. Without `DATA_PUBLISHED_LIBRARY_ENABLED=true` and the configured DATA-07 overview store, the signed-in profile omits or disables the capability and the frontend sends no catalog request. Both the passive capability read and the catalog read verify the session and expected account. The catalog reuses the overview SQL pool. Each request verifies workspace membership, role, tombstones and release eligibility in one read snapshot.

`GET /api/account/learning/library` takes `workspaceId`, `locale`, optional `limit` (1–30), `node`, `after`, and an `edition` fingerprint on book/chapter/topic reads. Responses are private, no-store. Unavailable storage returns 503, an undisclosed or withdrawn selection returns 404, a disallowed workspace returns 403, an account mismatch returns 409, and an edition mismatch returns 412. Source material retains its authored language.

## Publisher ownership and storage

Migration 12 adds edition-specific catalog snapshots, a single publication selection per node and actor-scoped command receipts. Applying it to an existing library creates zero selections and preserves the legacy rows for publisher review. A withdrawal can clear the selection while keeping its revision. A publisher can use `retireLegacyPublication` with the record ID and expected revision before submitting a fresh review. Retirement keeps the previous record in the private audit. Command responses belong to the publisher transaction. The web runtime has no grant on the command table.

For an existing workspace database, the migration runner recognizes the exact reviewed SQL for versions 10–14. Versions 10 and 12 create tables and indexes. Version 11 locks the library entry table and requires it to be empty before adding reading order. Version 13 pins each entry to its reviewed catalog revision. Existing entries require new reviewed navigation before they can be returned. Version 14 stores the workspace curriculum authority’s reviewed stage, board, grade, source and subject entries. Existing editions need a verified workspace navigation mapping before browsing. A populated version-10 library needs an independently reviewed ordering migration. Other pending migrations retain the existing empty-domain requirement. The ordinary migration receipt, drift checks and deployment identity requirements apply.

Canonical migrations 10 and 11 create empty catalog, publication, navigation, grant and audit tables. The HTTP runtime needs SELECT on `library_content_nodes`, `library_publications`, `library_entries`, `library_grants`, `library_catalog_releases`, `library_publication_heads` and `library_navigation`. Give it no mutation privileges on these tables and no privileges on publisher events or commands. The reader refuses a misconfigured write-capable role. The migration and hosted flag require the ordinary deployment process.

The trusted publisher binding `withLibraryPublisher` takes a publisher-owned Prisma client and the service-owner bindings for ingestion, review, retrieval and workspace distribution rights. The workspace curriculum authority supplies the shared outline independently of each publisher. `syncLibraryNavigation` accepts its workspace-scoped IDs, parent relationships, titles, positions and approval references. A higher revision can correct or retire an entry. Shared labels and order come from this reviewed outline. Book, chapter and topic order comes from the reviewed edition manifest. The publisher transaction runs one command in a serializable transaction. It binds the catalog and publication service candidates to SQL, including revision checks and event append. On a serialization conflict, the caller retries the whole command from current state. The host must verify publisher and reviewer authority before invoking their private commands. The HTTP product module contains only the read path.

The catalog issues stable node IDs. The publication service hashes the reviewed node, edition, ingestion job, publisher, workspace, head revision and evidence in canonical key order. A library request examines up to eight edition candidates in reading order. An opaque continuation is scoped to the learner, workspace, role, parent and edition. It can resume inside a shared navigation row after denied editions. The server returns a title only after a current edition authorizes it. A checking response contains an empty trail and no source metadata.

Trusted publisher tooling calls `grantLibraryEdition` inside the publisher transaction with the source owner’s verified UID. It supplies the reviewed navigation entries for one exact pointer digest and an explicit workspace/role rights grant for that digest. Supply a rights reference and any expiry. Entries can specify a nonnegative sibling position. Otherwise the writer takes sibling order from the manifest. Equal positions use title and then ID. A cursor resumes in that same order. Repeating the same grant is idempotent. An altered manifest requires a new release. The owner can call `revokeLibraryGrant` for one workspace without withdrawing the edition for other licensed workspaces. Replaying an old grant cannot restore revoked rights. Every prefix references its authorized curriculum. Each book, chapter and topic references a released revision from the same original. The reader checks the current publication selection, recomputes its digest and rechecks service-owned evidence, learner access and workspace rights. A workspace with no applicable grants returns an empty page. An edition that requires unavailable verification services returns a temporary failure. A missing license, pending ancestor, rejected review, changed ingestion receipt, source withdrawal, revoked grant or role change removes access on subsequent reads. A new release revision requires newly bound navigation and rights. Compiling or enabling the reader creates no rights or content.

```ts
type Kind = 'stage' | 'board' | 'grade' | 'source' | 'subject' | 'book' | 'chapter' | 'topic'
type Entry = { id: string; kind: Kind; title: string; publication?: LibraryPage['publication'] }
type LibraryPage = {
  version: 1
  uid: string
  workspaceId: string
  locale: string
  node: string | null
  after: string | null
  checking: boolean // another bounded read is needed before showing any source
  trail: Entry[] // root to selected node
  items: Entry[] // up to 30 direct children; a board can offer grades and direct sources
  nextCursor: string | null
  publication: null | {
    sourceId: string
    provider: string
    edition: string
    language: string // actual source language, independent of interface locale
    revision: string
  }
}
```

Grades may be omitted when the publisher groups material directly by board. Every book in a list carries publication metadata so readers can distinguish editions and source languages before choosing. A selected book, chapter or topic also requires publication metadata. Node IDs must stay scoped to an immutable edition across navigation. Links pin the edition selected from the list using the lowercase hex SHA-256 of the UTF-8 JSON array `[bookId, sourceId, revision, provider, edition, language]`. The service must honor that selection. On each response the client independently recomputes the pin from the authorized trail and metadata. Missing or changed pins on book descendants require a fresh selection. This comparison also applies on reload, pagination and Back. An empty 200 response means no eligible children. The frontend rechecks on focus, reconnect and while a published view is open. Hosted acceptance requires approved rights and released editions in the target environment.
