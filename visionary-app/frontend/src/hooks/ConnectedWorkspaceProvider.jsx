import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { onboardingLearningContext } from '@/lib/onboardingLearningContext';
import { presentationForPerson } from '@/lib/stageProfile';
import { useAuth } from '@/lib/AuthContext';
import { createConnectedWorkspaceContext } from '@/services/connectedWorkspaceContext';
import { createConnectedWorkspaces } from '@/services/connectedWorkspaces';
import { workspaceSettingsKey } from '@/services/settingsPreferences';
import { readFailure } from '@/lib/readRecovery';

/**
 * Production workspace context (FHE-05). Mounted by the connected composition
 * root inside the dashboard shell. All state is derived from server-owned
 * records through connectedWorkspaceContext; nothing is read from or written
 * to a browser-local store. Each device retains its live selection while
 * new sessions restore the last workspace confirmed by the server.
 */
const ConnectedWorkspaceContext = createContext(null);

const languageCodes = { English: 'en', Hindi: 'hi', Bengali: 'bn', বাংলা: 'bn' };

export function accountLocale(account, preference) {
	return preference?.settings?.interfaceLocale ?? (languageCodes[account?.preferred_language] || 'en');
}

const initial = { status: 'loading', workspaces: [], activeId: null, error: '' };

export function workspaceErrorKey(status) {
  if (status === 401) return 'expired';
  if (status === 403) return 'denied';
  if (status === 409) return 'changed';
  if (status === 429) return 'limited';
  return [503, 504, 404].includes(status) ? 'unavailable' : 'failed';
}

export function workspaceErrorCopy(error) {
	if (error?.status === 401) return 'Your session has ended. Sign in again to continue.';
	if (error?.status === 403) return 'This account cannot open that workspace.';
	if (error?.status === 409) return 'Your workspace selection changed on another device. Refresh your workspaces and try again.';
	if (error?.status === 429) return 'Too many requests. Wait a moment, then retry.';
	if (error?.status === 503 || error?.status === 504 || error?.status === 404) return 'Workspace setup is temporarily unavailable.';
	return 'Your workspaces could not be loaded. Check your connection and retry.';
}

export function ConnectedWorkspaceProvider({ children }) {
  const { account } = useAuth();
  return <AccountWorkspaces key={account?.id || 'signed-out'}>{children}</AccountWorkspaces>;
}

function AccountWorkspaces({ children }) {
	const { account, isAuthenticated, serverSession } = useAuth();
	const accountId = isAuthenticated && account?.id ? account.id : null;
	const [state, setState] = useState(serverSession?.workspace ?? initial);
	const revision = useRef(0);
	const limitedUntil = useRef(state.failure?.retryAt);
	const selecting = useRef(false);
	const getAccountId = useCallback(() => firebaseAuth.currentProfile?.()?.id === accountId ? accountId : null, [accountId]);
	const workspacesClient = useMemo(() => createConnectedWorkspaces(getAccountId), [getAccountId]);
	const context = useMemo(() => accountId ? createConnectedWorkspaceContext({ getAccountId, workspaces: workspacesClient }) : null,
		[accountId, getAccountId, workspacesClient]);
	const load = useCallback(async (requestedId, quiet = false, expectedRevision) => {
		if (!context || selecting.current || (!requestedId && limitedUntil.current > Date.now())) return null;
		if (requestedId) selecting.current = true;
		const request = ++revision.current;
		if (!quiet) setState(current => ({ ...current, status: 'loading', error: '' }));
		try {
			const { workspaces, personal, preference } = requestedId
				? await context.choose(requestedId, expectedRevision) : await context.load();
			if (request !== revision.current) return null;
			limitedUntil.current = undefined;
			setState(current => {
				const latest = (current.preference?.revision ?? -1) > preference.revision ? current.preference : preference;
				const preferred = requestedId || current.activeId || latest.lastWorkspaceId;
				const confirmed = workspaces.find(row => row.id === preferred);
				return { status: 'ready', workspaces, activeId: confirmed?.id || personal.id, error: '',
					preference: latest, selectionLost: Boolean(preferred && !confirmed) };
			});
			return !requestedId || workspaces.some(row => row.id === requestedId) ? workspaces : null;
		} catch (error) {
			if (request !== revision.current) return null;
			const failure = readFailure(error);
			limitedUntil.current = failure.retryAt;
			// A failed passive read must not discard an already confirmed view.
			// Explicit switches, changed membership and authorization failures fail closed.
			const transient = error instanceof TypeError || [429, 502, 503, 504].includes(error?.status);
			setState(current => {
				if (quiet && !requestedId && transient && current.status === 'ready') {
					return { ...current, stale: true, failure, requestId: failure.requestId };
				}
				return { ...initial, status: 'unavailable', error: workspaceErrorCopy(error),
					preference: current.preference, failure, errorKey: workspaceErrorKey(error?.status), requestId: failure.requestId,
					activeId: [401, 403].includes(error?.status) ? null : current.activeId };
			});
			return null;
		} finally {
			if (requestedId) selecting.current = false;
		}
	}, [context]);
	const refreshMemberships = useCallback(() => load(null, true), [load]);
	const refresh = useCallback(async () => Boolean(await refreshMemberships()), [refreshMemberships]);
	useEffect(() => {
		// The initial document already completed the authenticated membership read.
		// Every later mount, explicit retry, workspace switch and return from a hidden tab rechecks it.
		if (!serverSession?.workspace) load(null);
		// Recheck membership on return to this tab. Popup/window focus changes
		// alone do not interrupt the open workspace controls.
		const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
		document.addEventListener('visibilitychange', onVisible);
		window.addEventListener('online', refresh);
		return () => {
			revision.current++;
			context?.reset();
			document.removeEventListener('visibilitychange', onVisible);
			window.removeEventListener('online', refresh);
		};
	}, [context, load, refresh]);
	const active = useMemo(() => state.workspaces.find(row => row.id === state.activeId) || null, [state.workspaces, state.activeId]);
	const preference = state.preference;
	const settingFeature = account?.account_features?.workspace_settings === true;
	// Some servers expose only workspace selection. Keep their display choices
	// in this keyed provider, separate from durable preferences and membership.
	const [temporaryDisplay, setTemporaryDisplay] = useState({});
	const appearance = useMemo(() => ({
		theme: 'system', reducedMotion: false, ...(preference?.settings ?? temporaryDisplay),
	}), [preference?.settings, temporaryDisplay]);
	const locale = appearance.interfaceLocale ?? accountLocale(account, preference);
	const workspaceOptions = useQuery({ queryKey: workspaceSettingsKey(accountId, active?.id ?? null),
		enabled: Boolean(settingFeature && accountId && active?.id), staleTime: 15000, retry: false, retryOnMount: false,
		queryFn: ({ signal }) => workspacesClient.workspaceSettings(accountId, active.id, signal) });
	const acceptPreference = useCallback(latest => {
		setState(current => current.status !== 'ready' || (current.preference?.revision ?? -1) > latest.revision
			? current : { ...current, preference: latest });
	}, []);
	const refreshPreference = useCallback(async () => {
		const latest = await workspacesClient.preferences(accountId);
		acceptPreference(latest);
		return latest;
	}, [workspacesClient, accountId, acceptPreference]);
	const saveAccountSettings = useCallback(async command => {
		try {
			const confirmedRevision = await workspacesClient.saveAccountSettings(accountId, command);
			const latest = await refreshPreference();
			if (latest.revision < confirmedRevision || Object.entries(command.payload).some(([key, value]) => latest.settings?.[key] !== value)) {
				throw Object.assign(new Error('Your saved preferences changed.'), { status: 409 });
			}
			return latest;
		} catch (failure) {
			if (failure?.status === 409) await refreshPreference().catch(() => {});
			throw failure;
		}
	}, [workspacesClient, accountId, refreshPreference]);
	const updateDisplaySettings = useCallback(async command => {
		if (preference?.settings) return saveAccountSettings(command);
		if (!accountId || getAccountId() !== accountId || state.status !== 'ready') {
			throw Object.assign(new Error('Your signed-in account changed.'), { status: 401 });
		}
		const { theme, reducedMotion, interfaceLocale } = command.payload;
		setTemporaryDisplay(current => ({
			...current,
			...(theme !== undefined && { theme }),
			...(interfaceLocale !== undefined && { interfaceLocale }),
			...(reducedMotion !== undefined && { reducedMotion }),
		}));
	}, [accountId, getAccountId, preference?.settings, saveAccountSettings, state.status]);
	const selectWorkspace = useCallback(id => state.status === 'ready'
		? load(id, true, preference?.revision).then(Boolean) : Promise.resolve(false), [load, state.status, preference?.revision]);
	const value = useMemo(() => {
		const ctx = state.status === 'ready' && active && accountId
			? { personId: accountId, workspaceId: active.id, role: account?.identity, locale }
			: null;
		return {
			// Composition-root API
			status: state.status,
			workspaces: state.workspaces,
			active,
			selectWorkspace,
			retry: () => load().then(Boolean),
			refresh,
			refreshMemberships,
			preference,
			saveAccountSettings,
			displaySettings: appearance,
			updateDisplaySettings,
			workspaceOptions,
			workspaceSettingsClient: workspacesClient,
			selectionLost: state.selectionLost,
			error: state.error,
			stale: state.stale,
			failure: state.failure,
			errorKey: state.errorKey,
			requestId: state.requestId,
			// useWorkspace projection (same shape as the development preview)
			ctx,
			data: { preferences: { interfaceLocale: locale, locale, ...appearance && {
				theme: appearance.theme, accent: appearance.accent, reducedMotion: appearance.reducedMotion,
			} } },
			presentation: ctx ? presentationForPerson(ctx.role, { ageBand: account.age_band, learningContext: onboardingLearningContext(account) }) : null,
			workspace: active,
		};
	}, [state, active, accountId, account, locale, selectWorkspace, load, refresh, refreshMemberships, preference, appearance, saveAccountSettings, updateDisplaySettings, workspaceOptions, workspacesClient]);
	return <ConnectedWorkspaceContext.Provider value={value}>{children}</ConnectedWorkspaceContext.Provider>;
}

/** The connected projection, or the preview's no-workspace shape when no provider is mounted. */
export function useConnectedWorkspace() {
	const value = useContext(ConnectedWorkspaceContext);
	if (!value) return { data: null, error: '', ctx: null, revision: 0, refresh: () => {}, person: null, workspace: null };
	return value;
}
