import { BadRequestException } from '@nestjs/common';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const workspace = /^[A-Za-z0-9_-]{1,128}$/;
const activity = /^c[a-z0-9]{24}$/;
const locales = ['en', 'hi', 'bn'] as const;
const themes = ['system', 'light', 'dark'] as const;
const accents = ['blue', 'green', 'amber', 'red', 'purple', 'teal'] as const;
const settingsSections = ['language', 'appearance', 'accessibility', 'workspace', 'workspace-options', 'legacy', 'security'] as const;
const profileSections = ['profile', 'language', 'learning'] as const;
const planSections = ['current', 'compare', 'invoices', 'family', 'seats'] as const;
const densities = ['comfortable', 'compact'] as const;
const digests = ['off', 'daily', 'weekly'] as const;
const invalid = () => new BadRequestException('Invalid preference change.');

export type AccountSettings = {
  interfaceLocale: typeof locales[number] | null;
  theme: typeof themes[number];
  accent: typeof accents[number] | null;
  reducedMotion: boolean;
  largerText: boolean;
  settingsSection: typeof settingsSections[number] | null;
  profileSection: typeof profileSections[number] | null;
  planSection: typeof planSections[number] | null;
  lastActivityId: string | null;
};
export type WorkspaceSettings = { density: typeof densities[number]; digest: typeof digests[number] };
export type PreferenceCommand = { commandId: string; expectedRevision: number };
export type WorkspaceSettingsChange =
  | { kind: 'save'; value: WorkspaceSettings }
  | { kind: 'draft'; value: WorkspaceSettings | null }
  | { kind: 'apply' };

export const accountDefaults: AccountSettings = { interfaceLocale: null, theme: 'system', accent: null,
  reducedMotion: false, largerText: false, settingsSection: null, profileSection: null, planSection: null, lastActivityId: null };
export const workspaceDefaults: WorkspaceSettings = { density: 'comfortable', digest: 'off' };

function record(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !allowed.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}
function option<T extends string>(options: readonly T[], value: unknown): T {
  if (!options.includes(value as T)) throw invalid();
  return value as T;
}
function nullableOption<T extends string>(options: readonly T[], value: unknown) {
  return value === null ? null : option(options, value);
}
function boolean(value: unknown) {
  if (typeof value !== 'boolean') throw invalid();
  return value;
}
function identifier(value: unknown, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value)) throw invalid();
  return value;
}
function envelope(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision', 'payload']);
  const expectedRevision = value.expectedRevision;
  if (value.version !== 1 || typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) ||
      expectedRevision < 0 || expectedRevision >= 2147483647) throw invalid();
  return { commandId: identifier(value.commandId, uuid), expectedRevision, payload: value.payload };
}

export function preferenceWorkspace(value: unknown) { return identifier(value, workspace); }

export function accountPreferenceCommand(input: unknown) {
  const { commandId, expectedRevision, payload } = envelope(input);
  const change = record(payload, ['lastWorkspaceId', ...Object.keys(accountDefaults)]);
  if (!Object.keys(change).length) throw invalid();
  if ('lastWorkspaceId' in change) {
    if (Object.keys(change).length !== 1) throw invalid();
    return { kind: 'workspace' as const, commandId, expectedRevision, workspaceId: preferenceWorkspace(change.lastWorkspaceId) };
  }
  const settings: Partial<AccountSettings> = {};
  if ('interfaceLocale' in change) settings.interfaceLocale = nullableOption(locales, change.interfaceLocale);
  if ('theme' in change) settings.theme = option(themes, change.theme);
  if ('accent' in change) settings.accent = nullableOption(accents, change.accent);
  if ('reducedMotion' in change) settings.reducedMotion = boolean(change.reducedMotion);
  if ('largerText' in change) settings.largerText = boolean(change.largerText);
  if ('settingsSection' in change) settings.settingsSection = nullableOption(settingsSections, change.settingsSection);
  if ('profileSection' in change) settings.profileSection = nullableOption(profileSections, change.profileSection);
  if ('planSection' in change) settings.planSection = nullableOption(planSections, change.planSection);
  if ('lastActivityId' in change) settings.lastActivityId = change.lastActivityId === null ? null : identifier(change.lastActivityId, activity);
  return { kind: 'settings' as const, commandId, expectedRevision, settings };
}

function workspaceSettings(value: unknown): WorkspaceSettings {
  const source = record(value, ['density', 'digest']);
  return { density: option(densities, source.density), digest: option(digests, source.digest) };
}

export function workspacePreferenceCommand(input: unknown): PreferenceCommand & { change: WorkspaceSettingsChange } {
  const { commandId, expectedRevision, payload } = envelope(input);
  const value = record(payload, ['density', 'digest', 'draft', 'applyDraft']);
  if ('draft' in value || 'applyDraft' in value) {
    if (Object.keys(value).length !== 1) throw invalid();
    if ('draft' in value) return { commandId, expectedRevision, change: { kind: 'draft', value: value.draft === null ? null : workspaceSettings(value.draft) } };
    if (value.applyDraft !== true) throw invalid();
    return { commandId, expectedRevision, change: { kind: 'apply' } };
  }
  return { commandId, expectedRevision, change: { kind: 'save', value: workspaceSettings(value) } };
}
