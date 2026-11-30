import { isConsentVersion } from '../consent/consent-types';
import { OriginalStorage } from '../file/original-storage.gcs';
import { inspectionWakeup } from './inspection-wakeup';
import { GoogleAuth } from 'google-auth-library';
import { GcsQuarantineStorage } from '../file/quarantine-storage.gcs';
import { verifyProjectUploadAuthority } from './project-upload-authority';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { assertCloudSqlUrl } from '../data/migration-identities';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { PrivateProjectService } from './project-service';

@Injectable()
export class ProductProjects implements OnModuleDestroy {
  private client?: PrismaClient;
  private uploads?: Promise<PrivateProjectService>;
  private downloads?: Promise<PrivateProjectService>;
  private service?: Promise<PrivateProjectService>;
  constructor(private readonly config: ConfigService) {}
  open(): Promise<PrivateProjectService> {
    if (this.config.get('DATA_BUILD_PROJECTS_ENABLED') !== 'true') throw Error('Projects unavailable');
    if (!this.service)
      this.service = this.connect().catch(async (error) => {
        const client = this.client;
        this.client = undefined;
        await client?.$disconnect();
        this.service = undefined;
        throw error;
      });
    return this.service;
  }
  async openUploads(): Promise<PrivateProjectService> {
    if (this.config.get('DATA_PROJECT_UPLOADS_ENABLED') !== 'true') throw Error('Project uploads unavailable.');
    await this.open();
    if (!this.uploads) {
      this.uploads = this.connectUploads(this.client!).catch((error) => {
        this.uploads = undefined;
        throw error;
      });
    }
    return this.uploads;
  }
  async openDownloads() {
    if (this.config.get('DATA_PROJECT_DOWNLOADS_ENABLED') !== 'true' ||
        !isConsentVersion(this.config.get('DATA_PROJECT_DOWNLOAD_CONSENT_VERSION'))) throw Error('Downloads unavailable.');
    const service = await this.open();
    if (!this.downloads) {
      this.downloads = verifyDownloadReader(this.client!).then(() => service).catch(error => {
        this.downloads = undefined;
        throw error;
      });
    }
    return this.downloads;
  }
  private async connectUploads(db: PrismaClient) {
    const target = workspaceCloudSqlTarget(this.config);
    const bucket = this.config.get<string>('DATA_PROJECT_UPLOAD_BUCKET');
    if (bucket !== target.project + '-file-quarantine') throw Error('Invalid project quarantine binding.');
    await verifyProjectUploadAuthority(db);
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
    return new PrivateProjectService(db, new GcsQuarantineStorage(bucket, () => auth.getAccessToken()),
      inspectionWakeup(target, this.config.get<string>('DATA_PROJECT_UPLOAD_WORKER')));
  }
  private async connect() {
    const target = workspaceCloudSqlTarget(this.config);
    const user = target.environment === 'staging' ? 'visionary_staging_projects' : 'visionary_prod_projects';
    const url = assertCloudSqlUrl(this.config.get<string>('DATA_PROJECTS_RUNTIME_URL') ?? '', target);
    if (decodeURIComponent(url.username) !== user || url.searchParams.get('schema') !== 'product')
      throw Error('Project database binding unavailable');
    for (const [key, max] of [
      ['connection_limit', 3],
      ['pool_timeout', 15],
      ['connect_timeout', 15],
    ] as const) {
      const n = Number(url.searchParams.get(key));
      if (!Number.isSafeInteger(n) || n < 1 || n > max) throw Error('Project pool configuration unavailable');
    }
    const db = (this.client = new PrismaClient({ datasources: { db: { url: url.toString() } } }));
    await verifyProjectAuthority(db, user, target.database, 'product');
    if (this.config.get('DATA_PROJECT_UPLOADS_ENABLED') !== 'true') return new PrivateProjectService(db);
    // Existing versions still verify their original files when new file selection is switched off.
    await verifyProjectUploadAuthority(db);
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_only'] });
    const originals = new OriginalStorage(target.project + '-file-originals', () => auth.getAccessToken());
    const policy = this.config.get<string>('DATA_PROJECT_DOWNLOAD_CONSENT_VERSION');
    return new PrivateProjectService(db, undefined, undefined, originals, policy);
  }
  async onModuleDestroy() {
    await this.client?.$disconnect();
  }
}

export async function verifyDownloadReader(db: PrismaClient) {
  const [grant] = await db.$queryRaw<Array<{ safe: boolean }>>`SELECT
    (SELECT bool_and(has_column_privilege(current_user,'consent_grants',col,'SELECT'))
       FROM unnest(ARRAY['id','uid','purpose','resourceId','consentVersion','grantedAt','expiresAt','revokedAt']) AS col)
    AND NOT has_any_column_privilege(current_user,'consent_grants','INSERT,UPDATE')
    AND NOT has_table_privilege(current_user,'consent_grants','DELETE,TRUNCATE,TRIGGER') AS safe`;
  if (!grant?.safe) throw Error('Download permission binding unavailable.');
}

export async function verifyProjectAuthority(
  db: PrismaClient,
  user: string,
  database: string,
  schema: string,
) {
  const [row] = await db.$queryRaw<Array<{ name: string; database: string; schema: string; safe: boolean }>>`
    SELECT current_user AS name, current_database() AS database, current_schema() AS schema,
      NOT has_any_column_privilege(current_user,'build_revisions','UPDATE')
      AND NOT has_table_privilege(current_user,'build_revisions','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_any_column_privilege(current_user,'build_revision_files','UPDATE')
      AND NOT has_table_privilege(current_user,'build_revision_files','DELETE,TRUNCATE,TRIGGER')
      AND NOT has_table_privilege(current_user,'build_projects','DELETE,TRUNCATE,TRIGGER')
      AND NOT EXISTS (SELECT 1 FROM pg_attribute a
        WHERE a.attrelid='build_projects'::regclass AND a.attnum>0 AND NOT a.attisdropped
        AND a.attname NOT IN ('current_revision','title','status')
        AND has_column_privilege(current_user, a.attrelid, a.attnum, 'UPDATE')) AS safe`;
  if (!row?.safe || row.name !== user || row.database !== database || row.schema !== schema)
    throw Error('Invalid project database authority');
}
