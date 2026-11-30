// CONTENT-02 (KAN-61) — public surface for the bounded ingestion pipeline.
export * from './ingestion-types';
export * from './ingestion-bounds';
export * from './ingestion-errors';
export * from './ingestion-store';
export * from './ingestion-stages';
export * from './embedding-adapter';
export * from './ingestion.service';
export * from './curriculum-inbox';
export type { CurriculumInboxOwners } from './curriculum-authority';
export { PostgresIngestionStore } from './ingestion-store.sql';
export { GcsIngestionArtifactStorage } from './ingestion-artifacts.gcs';
