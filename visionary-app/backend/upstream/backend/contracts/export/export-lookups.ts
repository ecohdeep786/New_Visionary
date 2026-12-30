// BUILD-05 (KAN-79) — the document-export domain's typed state seams.
// The owning stores (saved revisions from BUILD-01, private artifacts from the
// P03 file lifecycle) implement these at integration; the in-memory
// implementation is contract-true and fails closed.
import type {
  ExportArtifact,
  SavedRevision,
} from './export-types';

export interface ExportStore {
  /** SAVED revisions only (BUILD-01 owning store) — previews never appear. */
  savedRevision(revisionId: string): Promise<SavedRevision | undefined>;
  artifact(exportId: string): Promise<ExportArtifact | undefined>;
  revokeArtifact(exportId: string): Promise<void>;
  /** Commit command and artifact together. A replay returns the first ID,
   * never a pending claim or a second artifact. A changed payload refuses. */
  commitExport(commandKey: string, payloadHash: string, artifact: ExportArtifact): Promise<string | null>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Contract-true in-memory store; tests drive the full domain without a DB. */
export class InMemoryExportStore implements ExportStore {
  private revisions = new Map<string, SavedRevision>();
  private artifacts = new Map<string, ExportArtifact>();
  private commands = new Map<string, { hash: string; resultRef: string }>();

  /** Test/ingestion helper: seed a SAVED revision (as BUILD-01 would have). */
  seedSavedRevision(revision: SavedRevision): void {
    this.revisions.set(revision.revisionId, clone(revision));
  }

  async savedRevision(revisionId: string): Promise<SavedRevision | undefined> {
    const found = this.revisions.get(revisionId);
    return found ? clone(found) : undefined;
  }
  async artifact(exportId: string): Promise<ExportArtifact | undefined> {
    const found = this.artifacts.get(exportId);
    return found ? clone(found) : undefined;
  }
  async revokeArtifact(exportId: string): Promise<void> {
    const found = this.artifacts.get(exportId);
    if (found) {
      found.status = 'revoked';
      this.artifacts.set(exportId, clone(found));
    }
  }
  async commitExport(commandKey: string, payloadHash: string, artifact: ExportArtifact): Promise<string | null> {
    const prior = this.commands.get(commandKey);
    if (prior) return prior.hash === payloadHash ? prior.resultRef : null;
    // No await between the uniqueness check and either write.
    this.artifacts.set(artifact.exportId, clone(artifact));
    this.commands.set(commandKey, { hash: payloadHash, resultRef: artifact.exportId });
    return artifact.exportId;
  }
}
