export type ManifestState = 'reserved' | 'ready' | 'collecting' | 'collected';
export type ManifestKey = { objectId: string; generation: number };
export interface ObjectManifest extends ManifestKey {
  uploadId: string;
  uploadRevision: number;
  ownerUid: string;
  workspaceId: string | null;
  bucket: string;
  objectName: string;
  storageGeneration: string | null;
  digest: string;
  size: number;
  type: string;
  scannedAt: Date | null;
  scannerId: string | null;
  state: ManifestState;
}
export interface FileReference {
  kind: 'revision' | 'submission' | 'source' | 'hold';
  id: string;
}
export class ManifestError extends Error {
  constructor(
    readonly code: 'not_found' | 'conflict' | 'not_ready' | 'invalid_reference' | 'missing_original',
  ) {
    super(code);
  }
}
export const originalObjectName = (uploadId: string, digest: string) =>
  'file-02/originals/' + uploadId + '/' + digest;
