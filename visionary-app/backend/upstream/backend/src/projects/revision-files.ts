import { Prisma } from '@prisma/client';
import { recognizedUploadScanner } from '../file/cloud-run-inspection';
import { ManifestError } from '../file/manifest-types';
import type { OriginalStorage } from '../file/original-storage.gcs';
import { contentDigest } from './project-lookups';
import { ProjectError, UnavailableRevisionFile, type ProjectOwner } from './project-types';

type Tx = Prisma.TransactionClient;
export type GenerationReader = Pick<OriginalStorage, 'generation'> & Partial<Pick<OriginalStorage, 'read'>>;
export interface RevisionFile {
  uploadId: string;
  name: string;
  objectId: string;
  generation: number;
  storageGeneration: string;
  digest: string;
  size: number;
  type: string;
}
type Candidate = RevisionFile & { bucket: string; objectName: string; scanner: string };

const columns = Prisma.sql`m.upload_id AS "uploadId",m.object_id AS "objectId",m.generation,
  m.storage_generation AS "storageGeneration",m.digest,m.size,m.content_type AS type`;

export function selectedFileIds(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > 100 ||
      input.some(id => typeof id !== 'string' || !/^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) ||
      new Set(input).size !== input.length) throw new ProjectError('invalid_project');
  return [...input].sort();
}

// This encoding also covers filenames and exact 64-bit storage generations.
export function filesDigest(files: readonly RevisionFile[]): string | null {
  return files.length ? contentDigest(JSON.stringify(files.map(f =>
    [f.uploadId, f.name, f.objectId, f.generation, f.storageGeneration, f.digest, f.size, f.type]))) : null;
}

export async function readRevisionFiles(tx: Tx, projectId: string, versions: readonly number[]) {
  const result = new Map<number, RevisionFile[]>();
  if (!versions.length) return result;
  const rows = await tx.$queryRaw<(RevisionFile & { version: number })[]>`
    SELECT rf.revision_no AS version,rf.file_name AS name,${columns}
    FROM build_revision_files rf JOIN file_original_manifests m ON
      (m.object_id,m.generation,m.storage_generation)=(rf.object_id,rf.generation,rf.storage_generation)
    WHERE rf.project_id=${projectId} AND rf.revision_no IN (${Prisma.join(versions)})
    ORDER BY rf.revision_no,m.upload_id COLLATE "C"`;
  for (const {version, ...file} of rows) {
    if (!result.has(version)) result.set(version, []);
    result.get(version)!.push(file);
  }
  return result;
}

export async function resolveRevisionFiles(tx: Tx, owner: ProjectOwner, projectId: string, ids: readonly string[]) {
  if (!ids.length) return [];
  const rows = await tx.$queryRaw<Candidate[]>`
    SELECT f.name,${columns},m.bucket,m.object_name AS "objectName",m.scanner_id AS scanner
    FROM file_uploads f JOIN file_original_manifests m ON m.upload_id=f.id
    JOIN file_original_objects o ON o.id=m.object_id
    WHERE f.id IN (${Prisma.join(ids)}) AND f.uid=${owner.uid} AND f."workspaceId"=${owner.workspaceId}
      AND o.uid=f.uid AND o.workspace_id=f."workspaceId"
      AND (EXISTS (SELECT 1 FROM project_file_uploads a WHERE a.project_id=${projectId}
        AND a.upload_id=f.id AND a.owner_uid=f.uid AND a.workspace_id=f."workspaceId")
        OR EXISTS (SELECT 1 FROM build_revision_files rf WHERE rf.project_id=${projectId}
          AND (rf.object_id,rf.generation,rf.storage_generation)=(m.object_id,m.generation,m.storage_generation)))
      AND f.state='READY' AND f."scanResult"='clean' AND m.state='ready'
      AND m.upload_revision=f.revision AND m.digest=f.digest AND m.size=f."declaredSize"
      AND m.content_type=f."sniffedType" AND m.storage_generation IS NOT NULL AND m.scanned_at IS NOT NULL
    ORDER BY m.upload_id COLLATE "C"`;
  if (rows.length !== ids.length || rows.some(row => !recognizedUploadScanner(row.scanner)))
    throw new ProjectError('file_unavailable');
  return rows;
}

/** The version owns this pin even after its working upload is detached. */
export async function savedFileForDownload(tx: Tx, owner: ProjectOwner, projectId: string, version: number, uploadId: string) {
  const [file] = await tx.$queryRaw<Candidate[]>`
    SELECT rf.file_name AS name,${columns},m.bucket,m.object_name AS "objectName",m.scanner_id AS scanner
    FROM build_revision_files rf
    JOIN build_projects p ON p.id=rf.project_id
    JOIN file_original_manifests m ON
      (m.object_id,m.generation,m.storage_generation)=(rf.object_id,rf.generation,rf.storage_generation)
    JOIN file_original_objects o ON o.id=m.object_id
    JOIN file_uploads f ON f.id=m.upload_id
    WHERE rf.project_id=${projectId} AND rf.revision_no=${version} AND m.upload_id=${uploadId}
      AND p.owner_uid=${owner.uid} AND p.workspace_id=${owner.workspaceId}
      AND o.uid=p.owner_uid AND o.workspace_id=p.workspace_id
      AND f.uid=p.owner_uid AND f."workspaceId"=p.workspace_id
      AND m.state='ready' AND m.scanned_at IS NOT NULL AND f.state='READY' AND f."scanResult"='clean'
      AND m.upload_revision=f.revision AND m.digest=f.digest AND m.size=f."declaredSize"
      AND m.content_type=f."sniffedType"`;
  if (!file || !recognizedUploadScanner(file.scanner)) throw new ProjectError('unavailable');
  return file;
}

export async function retainRevisionFiles(tx: Tx, projectId: string, version: number, files: readonly Candidate[]) {
  if (!files.length) return;
  const values = files.map(f => Prisma.sql`(${projectId},${version}::int,${f.objectId},${f.generation}::int,${f.storageGeneration},${f.name})`);
  await tx.$executeRaw`INSERT INTO build_revision_files(project_id,revision_no,object_id,generation,storage_generation,file_name)
    VALUES ${Prisma.join(values)}`;
}

export async function verifyStoredFiles(files: readonly Candidate[], originals?: GenerationReader) {
  if (!files.length) return;
  if (!originals) throw Error('Private original verification unavailable.');
  const deadline = AbortSignal.timeout(15_000);
  for (let start = 0; start < files.length; start += 8) {
    await Promise.all(files.slice(start, start + 8).map(async file => {
      const selection = { uploadId: file.uploadId, name: file.name };
      try {
        if (await originals.generation(file, file.storageGeneration, deadline) !== file.storageGeneration)
          throw new UnavailableRevisionFile(selection);
      } catch (error) {
        if (error instanceof ManifestError) throw new UnavailableRevisionFile(selection);
        throw error;
      }
    }));
  }
}
