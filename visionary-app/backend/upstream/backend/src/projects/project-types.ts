import type { RevisionFile } from './revision-files';

export interface ProjectOwner {
  uid: string;
  workspaceId: string;
}

export interface ProjectLessonReference {
  sessionId: string;
  sourceRevision: string;
}

export interface ProjectLearningOrigin extends ProjectLessonReference {
  title: string;
  brief?: {
    objective: string;
    criteriaVersion: 'published-study-v1';
    rubric: 'apply-review-v1';
    practiceCount: number;
    evidenceDigest: string;
  };
}

export interface BuildProject {
  projectId: string;
  owner: ProjectOwner;
  title: string;
  status: 'draft' | 'in-progress' | 'completed';
  currentRevision: number;
  createdAt: string;
  learningOrigin?: ProjectLearningOrigin;
}

export interface RevisionManifest {
  contentDigest: string;
  byteSize: number;
  filesDigest?: string;
  sourceFilesDigest?: string;
  restoredFrom: number | null;
}

export interface ProjectRevision {
  projectId: string;
  revisionNo: number;
  payload: unknown;
  manifest: RevisionManifest;
  files?: RevisionFile[];
  savedBy: ProjectOwner;
  saveId: string;
  savedAt: string;
}

export interface SaveResult {
  outcome: 'committed' | 'duplicate';
  projectId: string;
  revisionNo: number;
  manifest: RevisionManifest;
}

export interface SaveRefusal {
  ok: false;
  reason: 'not_owner' | 'unknown_project' | 'revision_conflict';
  preservedLocal: true;
  currentRevision?: number;
}

export class ProjectError extends Error {
  constructor(
    readonly code: 'unavailable' | 'invalid_project' | 'command_conflict' | 'unknown_revision' | 'file_unavailable' | 'download_permission' | 'integrity' |
      'draft_conflict' | 'source_path_conflict' | 'source_path_unavailable' | 'source_file_limit',
  ) {
    super(code);
  }
}

/** Construct only after confirming the file belongs to the authorized project. */
export class UnavailableRevisionFile extends ProjectError {
  constructor(readonly file: Pick<RevisionFile, 'uploadId' | 'name'>) {
    super('file_unavailable');
  }
}

/** Matches the current server onboarding policy until guardian-mediated activation ships. */
export function activeProjectAccount(profile: { onboarding_complete?: boolean; age_band?: string }) {
  return profile?.onboarding_complete === true && profile.age_band === 'adult';
}
