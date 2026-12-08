const movedLessonAccounts = new Set<string>();

export function quarantineDeviceLessons(accountId: string) {
 movedLessonAccounts.add(accountId);
}

export function assertLegacyLearningAvailable(accountId: string) {
 if (!movedLessonAccounts.has(accountId)) return;
 if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('visionary:legacy-learning-blocked'));
 throw new Error('Open the lessons saved to your account in Learn.');
}
