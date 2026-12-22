import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { copyFile, mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/**
 * Local/test object store for the Files slice. Bytes live outside PostgreSQL
 * and outside the browser in a content-addressed folder under the operating
 * system's private temporary directory. Production refuses this adapter until
 * a reviewed GCS implementation is bound.
 */
@Injectable()
export class WorkspaceFileStorage {
  private readonly root: string;
  constructor(private readonly config: ConfigService) {
    const configured = this.config.get<string>('DATA_WORKSPACE_FILES_STORAGE_ROOT');
    this.root = resolve(configured || join(tmpdir(), 'visionary-workspace-files-objects'));
  }
  available() {
    const mode = this.config.get<string>('DATA_WORKSPACE_FILES_STORAGE_MODE') || 'local';
    return mode === 'local' && this.config.get('NODE_ENV') !== 'production';
  }
  private part(uploadId: string) {
    if (!/^[a-f0-9-]{36}$/.test(uploadId)) throw Error('Invalid local upload identity.');
    return join(this.root, 'uploads', uploadId + '.part');
  }
  private object(storageKey: string) {
    if (!/^[a-f0-9]{2}\/[a-f0-9]{64}$/.test(storageKey)) throw Error('Invalid object key.');
    return join(this.root, 'objects', storageKey.slice(0, 2), storageKey.slice(3));
  }
  async prepareRoot() { await mkdir(join(this.root, 'uploads'), { recursive: true }); await mkdir(join(this.root, 'objects'), { recursive: true }); }
  async appendChunk(uploadId: string, offset: number, bytes: Buffer) {
    await this.prepareRoot();
    const path = this.part(uploadId);
    let handle;
    try { handle = await open(path, 'r+'); }
    catch { handle = await open(path, 'w+'); }
    try {
      const info = await handle.stat();
      if (info.size !== offset) {
        // An interrupted previous request may have extended the file after its
        // database transaction rolled back. Truncate to the confirmed offset.
        await handle.truncate(offset);
      }
      await handle.write(bytes, 0, bytes.length, offset);
    } finally { await handle.close(); }
  }
  async readUpload(uploadId: string): Promise<Buffer> {
    return await readFile(this.part(uploadId));
  }
  async discardUpload(uploadId: string) {
    await rm(this.part(uploadId), { force: true });
  }
  async promote(uploadId: string, digest: string): Promise<string> {
    await this.prepareRoot();
    const key = digest.slice(0, 2) + '/' + digest;
    const target = this.object(key);
    await mkdir(dirname(target), { recursive: true });
    try { await stat(target); }
    catch {
      // Copy rather than move: if the surrounding database transaction rolls
      // back, the temporary upload can still be completed or cancelled.
      await copyFile(this.part(uploadId), target);
    }
    return key;
  }
  async read(storageKey: string): Promise<Buffer> {
    return await readFile(this.object(storageKey));
  }
  async remove(storageKey: string) {
    const path = this.object(storageKey);
    // Never remove outside the configured object root even if a key was corrupt.
    if (!resolve(path).startsWith(resolve(this.root))) return;
    await rm(path, { force: true });
  }
}
