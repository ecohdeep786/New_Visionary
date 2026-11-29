# Learning library

The signed-in library opens at `/dashboard/learn/sources`. Learning history links to it. The saved section uses the existing account-owned `GET /api/account/learning/sessions?workspaceId=…` and `GET /api/account/learning/sessions/:sessionId` reads. Saved sessions follow the server cursor in pages of 20. Opening a detail preserves the return page. A detail response must match the current account, workspace and requested session. These are references recorded at the time of learning. They establish no publication or translation rights.

## Publication service handoff

The content owners for [KAN-60](https://visionary-team.atlassian.net/browse/KAN-60), [KAN-62](https://visionary-team.atlassian.net/browse/KAN-62) and [KAN-63](https://visionary-team.atlassian.net/browse/KAN-63) own source eligibility, release/withdrawal and the catalog adapter. On the current dev backend the signed-in profile does not advertise published browsing. The library therefore makes no catalog request. Neither development samples nor historical session references populate published choices.

To enable the proposed integration, the signed-in profile read `GET /api/auth/me?passive=1&libraryFeatures=1` must return the current account ID and `workspace_features.published_library: true`. The proposed `GET /api/account/learning/library` takes `workspaceId`, `locale`, `limit=30`, and optional opaque `node` and `after`, plus `edition` on every book, chapter and topic read. Both reads send `X-Visionary-Account` and require no-store responses. A capability permits attempting a read. Every catalog read must independently verify the live session, current membership, audience, rights, published revision and all ancestors before returning even a title. Withdrawal must invalidate descendants and pagination. The service owns filtering and stable cursor ordering.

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
  trail: Entry[] // root to selected node
  items: Entry[] // up to 30 direct children, one kind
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

Grades may be omitted when the publisher groups material directly by board. Every book in a list carries publication metadata so readers can distinguish editions and source languages before choosing. A selected book, chapter or topic also requires publication metadata. Node IDs must stay scoped to an immutable edition across navigation. Links pin the edition selected from the list using the lowercase hex SHA-256 of the UTF-8 JSON array `[bookId, sourceId, revision, provider, edition, language]`. The service must honor that selection. On each response the client independently recomputes the pin from the authorized trail and metadata. Missing or changed pins on book descendants require a fresh selection. This comparison also applies on reload, pagination and Back. An empty 200 response means no released items for that selection. Return 401/403/409 for invalid session, denied access or account mismatch, 404 for undisclosed or missing selections, 410 when withdrawal may be disclosed and 503 for service failure. Reading and retrying are side-effect free. The page hides failed or withdrawn results and rechecks open published views on focus, reconnect and while the view is visible.

Hosted acceptance requires independently verified source rights and approved editions, plus live published, missing, denied, withdrawn, locale and second-device cases. Contract fixtures exercise the prospective browsing UI only.
