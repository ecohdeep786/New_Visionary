const movedLessonAccounts = new Set<string>();
const movedProjectAccounts = new Set<string>();
const movedGuideAccounts = new Set<string>();
const quarantinedDeviceCopies = new Set<string>();

export type DeviceCopyKind = 'learningUnits' | 'projectDrafts' | 'guideConversations' | 'classworkDrafts' | 'classworkStudies' | 'reviewDrafts' |
  'seatRequests' | 'preparationDrafts' | 'planDeferrals' | 'stageRecords' | 'mentorRecords' | 'curriculumDrafts' | 'careerDirections' | 'classworkSubmissions';

const deviceKey = (sourceWorkspaceId: string, kind: DeviceCopyKind) => `visionary:device-quarantine:${sourceWorkspaceId}:${kind}`;

/** The browser tab holds only the quarantine marker. */
export function quarantineDeviceCopy(sourceWorkspaceId: string, kind: DeviceCopyKind) {
 const key = deviceKey(sourceWorkspaceId, kind);
 quarantinedDeviceCopies.add(key);
 try { sessionStorage.setItem(key, '1'); } catch { /* The in-memory marker still protects this tab. */ }
}

export function deviceCopyQuarantined(sourceWorkspaceId: string, kind: DeviceCopyKind) {
 const key = deviceKey(sourceWorkspaceId, kind);
 if (quarantinedDeviceCopies.has(key)) return true;
 try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
}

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
