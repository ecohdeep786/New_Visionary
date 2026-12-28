export const appearanceModes = ['system', 'light', 'dark'];
export const interfaceLanguages = ['en', 'hi', 'bn'];
export const accentColors = ['blue', 'green', 'amber', 'red', 'purple', 'teal'];
export const settingsSections = ['language', 'appearance', 'accessibility', 'workspace', 'workspace-options', 'legacy', 'security'];
export const profileSections = ['profile', 'language', 'learning'];
export const planSections = ['current', 'compare', 'invoices', 'family', 'seats'];
export const workspaceDensities = ['comfortable', 'compact'];
export const workspaceDigests = ['off', 'daily', 'weekly'];

const hasOption = (options, value) => value === null || options.includes(value);
const revision = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;
const activity = /^c[a-z0-9]{24}$/;
const unavailable = () => Object.assign(new Error('Your saved preferences could not be confirmed.'), { status: 503 });

export function verifiedAccountSettings(settings) {
  if (!settings || !hasOption(interfaceLanguages, settings.interfaceLocale) ||
      !appearanceModes.includes(settings.theme) || !hasOption(accentColors, settings.accent) ||
      typeof settings.reducedMotion !== 'boolean' || typeof settings.largerText !== 'boolean' ||
      !hasOption(settingsSections, settings.settingsSection) || !hasOption(profileSections, settings.profileSection) ||
      !hasOption(planSections, settings.planSection) ||
      !(settings.lastActivityId === null || typeof settings.lastActivityId === 'string' && activity.test(settings.lastActivityId))) throw unavailable();
  const { interfaceLocale, theme, accent, reducedMotion, largerText, settingsSection, profileSection, planSection, lastActivityId } = settings;
  return { interfaceLocale, theme, accent, reducedMotion, largerText, settingsSection, profileSection, planSection, lastActivityId };
}

function options(value) {
  if (!workspaceDensities.includes(value?.density) || !workspaceDigests.includes(value?.digest)) throw unavailable();
  return { density: value.density, digest: value.digest };
}

export function verifiedWorkspaceSettings(source, uid, workspaceId) {
  if (source?.version !== 1 || source.uid !== uid || source.workspaceId !== workspaceId || !revision(source.revision)) throw unavailable();
  return { revision: source.revision, settings: options(source.settings), draft: source.draft === null ? null : options(source.draft) };
}

export function settingsReceipt(result, uid, command, workspaceId) {
  if (result?.version !== 1 || result.uid !== uid || result.workspaceId !== workspaceId ||
      result.commandId !== command.commandId || typeof result.replayed !== 'boolean' ||
      !revision(result.revision) || result.revision !== command.expectedRevision + 1) throw unavailable();
  return result.revision;
}

export const workspaceSettingsKey = (uid, id) => ['account', uid, 'workspace-preferences', id];
