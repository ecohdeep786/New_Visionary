# Workspace membership actions

## FHE-06 handoff to the workspace and identity service owners

The Workspaces page can list memberships, recheck a selected workspace and submit an invitation to the registered acceptance endpoint. Switching back to the personal workspace preserves the shared grant. Permanent self-removal requires a separate write. The contracts below describe the requested service work for this milestone.

### Invitation availability

Today `POST /api/account/invitations/accept` accepts `{ token: string }` and returns `{ workspaceId: string, invitationId: string, role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST', replay: boolean }`. The server requires the authenticated intended recipient, verifies admission and issuing authority, and enforces expiry, revocation and replay. The ordinary build displays an availability message when someone opens the invitation section. It asks for a code only in the configured local identity emulator. The synthetic development service exercises the real transaction. The registered server decides each submission.

For hosted integration, expose an account-scoped `workspace_features: { accept_invitation: boolean }` on the authenticated profile response. A positive capability indicates that the server can process a submission for this account. The endpoint must still verify the particular invitation on each attempt. Absent capability information must never grant access. The owner must resolve the hosted admission gate before enabling this capability. [Admission gate](https://visionary-team.atlassian.net/browse/KAN-110)

### Proposed self-leave contract

Return an opaque `membershipRevision: string` and account-specific `canLeave: boolean` on each shared row of `GET /api/overview/workspaces`. Rotate the revision whenever the grant changes, including revocation followed by re-admission. Omit the leave action on a personal workspace or where the user must transfer ownership first.

```ts
type LeaveWorkspaceRequest = {
  commandId: string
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

The proposed route is `POST /api/account/workspaces/leave`. Derive the actor from the current authenticated session. Require the existing CSRF and account-binding checks. Accept only a current eligible shared membership held by that actor, and compare its revision inside the write transaction. Prevent orphaned ownership. The transaction must revoke the grant, append the audit event and persist the command result together. An identical retry by the same actor can return the same receipt. A reused command with different arguments must fail. Replaying a command must preserve any later re-admission.

| Status | Meaning |
| --- | --- |
| 200 | The requested grant ended or the same command was confirmed previously |
| 400 | Invalid command shape |
| 401 | The session expired or was revoked |
| 403 or 404 | The caller cannot perform this operation. Apply the existing resource disclosure policy |
| 409 | A valid session belongs to a different account than the account-binding header, the membership revision changed, ownership prevents leaving, or the command conflicts |
| 503 | The service cannot confirm the result yet |

When the service lands, the page should ask for confirmation using the workspace name. Retain the command ID across an uncertain response. Show success after an authoritative overview read confirms that the specified grant ended. Return to the personal workspace if the ended grant was active. Test stale roles, retry after network interruption, re-admission, a second device and account change during the command. Billing family exits and invitation revocation have different effects and cannot satisfy this contract.
