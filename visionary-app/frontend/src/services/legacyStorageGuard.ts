const movedLessonAccounts = new Set<string>();
const movedProjectAccounts = new Set<string>();
const movedGuideAccounts = new Set<string>();

export function quarantineDeviceGuide(accountId: string) {
 movedGuideAccounts.add(accountId);
}

export function deviceGuideQuarantined(accountId: string) {
 return movedGuideAccounts.has(accountId);
}

export function quarantineDeviceProjects(accountId: string) {
 movedProjectAccounts.add(accountId);
}

export function assertLegacyProjectDraftAvailable(accountId: string) {
 if (movedProjectAccounts.has(accountId)) throw new Error('Open the project drafts saved to your account in Build.');
}

export function quarantineDeviceLessons(accountId: string) {
 movedLessonAccounts.add(accountId);
}

export function assertLegacyLearningAvailable(accountId: string) {
 if (!movedLessonAccounts.has(accountId)) return;
 if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('visionary:legacy-learning-blocked'));
 throw new Error('Open the lessons saved to your account in Learn.');
}
