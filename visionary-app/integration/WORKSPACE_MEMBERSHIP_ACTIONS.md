# Workspace membership actions

Workspaces reads the signed-in account’s current memberships. Opening a workspace rechecks access. Switching to the personal workspace preserves the shared membership. Choosing **Leave** ends the selected shared membership after confirmation.

## Invitation availability

The invitation disclosure reads `GET /api/auth/me?passive=1&workspaceFeatures=1` with the signed-in account in `X-Visionary-Account`. The response uses `Cache-Control: no-store`. The form opens when the returned profile matches that account and `workspace_features.accept_invitation` is exactly `true`. Older responses and disabled services show the availability message. A failed check can be retried.

`POST /api/account/invitations/accept` verifies the current recipient's provider email, adult admission, issuing authority and invitation state. The connected endpoint uses the bound workspace SQL runtime. The recipient’s reviewed age proof is checked again in the transaction that creates the membership. The existing privacy policy and recorded acknowledgement remain required. The hosted acceptance gate remains tracked in [KAN-110](https://visionary-team.atlassian.net/browse/KAN-110).

Organization People renders the first pending invitation page from `GET /api/account/invitations?workspaceId=…` with the expected account header and private no-store caching. The read checks the account, administrator membership and current institution approval. The initial issue response carries the code in memory. People confirms the pending record before showing the code. If the issue response is lost, the administrator can see the pending delivery and withdraw it before creating another one. A returning session can manage the delivery using the recipient and expiry. The recipient enters the code on Workspaces and the browser confirms the membership through an independent read.

## Leaving a shared workspace

With `DATA_WORKSPACE_SELF_LEAVE_ENABLED=true`, the configured overview can return `canLeave: true` and an opaque `membershipRevision` for the account’s current non-owner shared memberships. The overview and membership command share one bounded connection pool. Each operation revalidates the identity realm and SQL target. The read adapter exposes projections, and the separate membership service owns grant removal. The flag defaults to off. Enabling the write requires a reviewed target and an appropriately privileged DML runtime role.

`POST /api/account/workspaces/leave` requires the current session, account-binding header, allowed origin and CSRF token. The body has three fields.

```ts
type LeaveWorkspaceRequest = {
  commandId: string // UUID
  workspaceId: string
  expectedMembershipRevision: string
}

type LeaveWorkspaceReceipt = {
  commandId: string
  workspaceId: string
  membershipRevision: string
  state: 'left'
  replay: boolean
}
```

Within one PostgreSQL transaction the service locks the actor, workspace and grant, checks ownership, tombstones and revision, removes the grant, and records the receipt, audit event and outbox event. A repeat command for the same actor and arguments returns the receipt, including after re-admission. Changed arguments or a stale grant return 409. An inaccessible membership returns 404. The endpoint returns 503 when it cannot confirm the transaction.

The page names the workspace and initially focuses Cancel. On an uncertain response it retains the command for a retry within the open page. It checks the account’s list and refreshes the active workspace before displaying the outcome. An active shared workspace falls back to personal when the account no longer has access.
