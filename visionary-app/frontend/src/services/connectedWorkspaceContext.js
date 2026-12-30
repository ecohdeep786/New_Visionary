import { createConnectedWorkspaces, workspacePages } from './connectedWorkspaces.js';


/**
 * Production workspace-context orchestration (FHE-05/FHE-06).
 *
 * The connected workspace context is derived only from server-owned records:
 * the owner-scoped overview list, the idempotent personal-workspace provision
 * and the same readback confirmation the Workspaces page already uses. No
 * browser-local store participates; membership, role and identity come back
 * from the server on every load, so a stale or revoked membership can never
 * be reconstructed locally.
 *
 * New sessions restore the account's confirmed workspace preference. A tab
 * that already has a workspace keeps it while the membership remains valid.
 */
export function createConnectedWorkspaceContext({ getAccountId, workspaces = createConnectedWorkspaces(getAccountId) } = {}) {
	// The provision command ID is held across retries of the same uncertain
	// write and cleared once the server has confirmed the workspace in a
	// readback — the same replay-safe pattern the Workspaces page uses.
	let provisioningCommand = null;
	let pendingSelection = null;
	let session = 0;

	async function collectPages(accountId, check) {
		const rows = new Map();
		for await (const { items } of workspacePages(workspaces.list, accountId)) {
			check();
			for (const row of items) rows.set(row.id, row);
		}
		return [...rows.values()];
	}

	async function load() {
		const started = session;
		const accountId = getAccountId();
		if (!accountId) throw Object.assign(new Error('Your session has ended. Sign in again.'), { status: 401 });
		const check = () => {
			if (started !== session || !accountId || getAccountId() !== accountId) {
				throw Object.assign(new Error('Your signed-in account changed.'), { status: 401 });
			}
		};
		check();
		let items;
		try {
			items = await collectPages(accountId, check);
		} catch (error) {
			check();
			// A brand-new account may be refused by the overview until provisioning
			// creates its person row; only the provisioning endpoint decides whether
			// this account may be set up (same law as the Workspaces page).
			if (error?.status !== 403) throw error;
			items = null;
		}
		check();
		let personal = items ? items.find(row => row.isPersonal && row.role === 'OWNER') || null : null;
		if (!personal) {
			provisioningCommand ??= crypto.randomUUID();
			const workspaceId = await workspaces.provision(accountId, provisioningCommand);
			check();
			const confirmed = await workspaces.find(accountId, workspaceId, { personal: true });
			check();
			if (!confirmed) throw Object.assign(new Error('Your workspace is being prepared. Refresh in a moment.'), { status: 503 });
			items = await collectPages(accountId, check);
			check();
			personal = items.find(row => row.id === confirmed.id && row.isPersonal && row.role === 'OWNER');
			if (!personal) throw Object.assign(new Error('Your workspace is being prepared. Refresh in a moment.'), { status: 503 });
			provisioningCommand = null;
		}
		const preference = await workspaces.preferences(accountId);
		check();
		return { workspaces: items, personal, preference };
	}

	function select(id, context) {
		if (!context?.workspaces?.some(row => row.id === id)) {
			throw new Error('That workspace is not currently part of your account.');
		}
		return id;
	}

	async function choose(id, expectedRevision) {
		const started = session;
		const accountId = getAccountId();
		if (!accountId) throw Object.assign(new Error('Your session has ended.'), { status: 401 });
		if (!pendingSelection || pendingSelection.accountId !== accountId || pendingSelection.command.payload.lastWorkspaceId !== id) {
			pendingSelection = { accountId, command: { version: 1, commandId: crypto.randomUUID(), expectedRevision, payload: { lastWorkspaceId: id } } };
		}
		const pending = pendingSelection;
		try {
			const revision = await workspaces.saveSelection(accountId, pending.command);
			if (started !== session || getAccountId() !== accountId) throw Object.assign(new Error('Your signed-in account changed.'), { status: 401 });
			const saved = await load();
			if (started !== session || getAccountId() !== accountId) throw Object.assign(new Error('Your signed-in account changed.'), { status: 401 });
			if (saved.preference.revision < revision || saved.preference.lastWorkspaceId !== id || !saved.workspaces.some(row => row.id === id)) {
				throw Object.assign(new Error('Your saved workspace changed.'), { status: 409 });
			}
			if (pendingSelection === pending) pendingSelection = null;
			return saved;
		} catch (error) {
			if (pendingSelection === pending && [400, 401, 403, 404, 409].includes(error?.status)) pendingSelection = null;
			throw error;
		}
	}

	function reset() { session++; provisioningCommand = null; pendingSelection = null; }

	return { load, select, choose, reset };
}
