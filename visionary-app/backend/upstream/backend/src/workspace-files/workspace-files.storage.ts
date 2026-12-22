import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { sha256Hex } from '../file/file-types';
import { connectWorkspaceObjects, type StoredFile, type WorkspaceCloudObjects } from './workspace-files.gcs';

/** Workspace SQL owns access, revisions and the final object reference.
 * Hosted processes must never substitute their own temporary disk for private storage.
 */
@Injectable()
export class WorkspaceFileStorage {
  private readonly root: string;
  private readonly cloud: WorkspaceCloudObjects | null;
  private readonly local: boolean;
  constructor(config: ConfigService) {
    const mode = config.get<string>('DATA_WORKSPACE_FILES_STORAGE_MODE') || 'local';
    this.root = resolve(config.get<string>('DATA_WORKSPACE_FILES_STORAGE_ROOT') || join(tmpdir(), 'visionary-workspace-files-objects'));
    this.local = mode === 'local' && config.get('NODE_ENV') !== 'production' &&
      config.get('DATA_WORKSPACE_DATABASE_MODE') !== 'cloud-sql';
    this.cloud = null;
    if (mode === 'gcs' && config.get('DATA_WORKSPACE_FILES_ENABLED') === 'true') {
      try { this.cloud = connectWorkspaceObjects(config); }
      catch { /* Invalid realm or storage binding. Leave the rest of the workspace accessible. */ }
    }
  }
  available() { return this.local || Boolean(this.cloud); }
  backend(): 'local' | 'gcs' {
    if (this.local) return 'local';
    if (this.cloud) return 'gcs';
    throw Error('Workspace storage unavailable.');
  }
  // Hosted originals are per-upload and generation-pinned. A local original
  // can be reused by a later revision with the same verified contents.
  localKey(digest: string) {
    return this.local ? digest.slice(0, 2) + '/' + digest : null;
  }
  supports(type: string) { return this.local || Boolean(this.cloud?.supports(type)); }
  private part(uploadId: string) {
    if (!this.local || !/^[a-f0-9-]{36}$/.test(uploadId)) throw Error('Invalid local upload identity.');
    return join(this.root, 'uploads', uploadId + '.part');
  }
  private object(storageKey: string) {
    if (!this.local || !/^[a-f0-9]{2}\/[a-f0-9]{64}$/.test(storageKey)) throw Error('Invalid local object key.');
    return join(this.root, 'objects', storageKey.slice(0, 2), storageKey.slice(3));
  }
  async appendChunk(uploadId: string, offset: number, bytes: Buffer) {
    if (this.cloud) return this.cloud.appendChunk(uploadId, offset, bytes);
    const path = this.part(uploadId);
    await mkdir(dirname(path), { recursive: true });
    let handle;
    try { handle = await open(path, 'r+'); }
    catch (error) {
      if (offset !== 0 || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      handle = await open(path, 'wx+');
    }
    try {
      const info = await handle.stat();
      if (info.size < offset) throw Error('Missing upload part.');
      // A previous write may have completed just before its SQL transaction failed.
      if (info.size > offset) await handle.truncate(offset);
      const { bytesWritten } = await handle.write(bytes, 0, bytes.length, offset);
      if (bytesWritten !== bytes.length) throw Error('Incomplete part write.');
    } finally { await handle.close(); }
  }
  async readUpload(uploadId: string, size: number): Promise<Buffer> {
    if (this.cloud) return this.cloud.readUpload(uploadId, size);
    return readFile(this.part(uploadId));
  }
  async discardUpload(uploadId: string, size: number) {
    if (this.cloud) return this.cloud.discardUpload(uploadId, size);
    await rm(this.part(uploadId), { force: true });
  }
  async promote(uploadId: string, digest: string, type: string, bytes: Buffer): Promise<string> {
    if (this.cloud) return this.cloud.promote(uploadId, digest, type, bytes);
    const key = this.localKey(digest);
    if (!key) throw Error('Invalid local object key.');
    const target = this.object(key);
    if (sha256Hex(bytes) !== digest) throw Error('Upload changed.');
    await mkdir(dirname(target), { recursive: true });
    // Publish only the exact bytes that passed validation. Do not reopen the mutable part.
    try { await writeFile(target, bytes, { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || sha256Hex(await readFile(target)) !== digest) throw error;
    }
    return key;
  }
  async read(storageKey: string, file: StoredFile): Promise<Buffer> {
    if (this.cloud) return this.cloud.read(storageKey, file);
    const data = await readFile(this.object(storageKey));
    if (data.length !== file.size_bytes || sha256Hex(data) !== file.digest) throw Error('Stored file integrity failure.');
    return data;
  }
  async remove(storageKey: string) {
    // Shared originals are immutable. Purging one reference must never remove another.
    await rm(this.object(storageKey), { force: true });
  }
}
