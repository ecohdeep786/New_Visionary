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
import { ProjectSources } from './project-sources';
import { verifyProjectSourceAccess } from './project-source-authority';
import { buildRunWorkerReady, ProjectRuns } from './project-runs';
import { verifyProjectRunAccess } from './project-run-authority';
import { ProjectDeployments } from './project-deployments';
import { verifyProjectDeploymentAccess } from './project-deployment-authority';
import { buildCopilotEnabled } from './build-copilot.contract';
import { ProjectCopilot, readyBuildCopilot } from './project-copilot';
import { verifyProjectCopilotAccess } from './project-copilot-authority';
import { buildAppsEnabled } from './project-app.contract';
import { BuildAppRuntime } from './project-app-runtime';
import { ProjectApps } from './project-apps';
import { verifyProjectAppAccess } from './project-app-authority';

@Injectable()
export class ProductProjects implements OnModuleDestroy {
  private client?: PrismaClient;
  private uploads?: Promise<PrivateProjectService>;
  private downloads?: Promise<PrivateProjectService>;
  private service?: Promise<PrivateProjectService>;
  private copilotAccess?: Promise<PrivateProjectService>;
  private appsAccess?: Promise<PrivateProjectService>;
  private appRuntime?: BuildAppRuntime;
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
  async continuityConnection() {
    if (this.config.get('DATA_CONTINUITY_ENABLED') !== 'true') throw Error('Project continuity unavailable.');
    await this.open();
    if (!this.client) throw Error('Project database binding unavailable.');
    return this.client;
  }
  async checkSourceAccess() {
    await this.open();
    if (!this.client) throw Error('Project database binding unavailable.');
    await this.client.$transaction(verifyProjectSourceAccess, { maxWait: 1500, timeout: 3000 });
  }
  async checkRunAccess() {
    if (this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') !== 'true') throw Error('Build runs require the source editor.');
    await this.open();
    if (!this.client) throw Error('Project database binding unavailable.');
    await this.client.$transaction(async tx => {
      await verifyProjectRunAccess(tx);
      if (!await buildRunWorkerReady(tx) || buildAppsEnabled(this.config) && !await buildRunWorkerReady(tx, 'interactive-v1')) {
        throw Error('The Build worker has not confirmed availability.');
      }
    }, { maxWait: 1500, timeout: 3000 });
  }
  async checkDeploymentAccess() {
    if (this.config.get('DATA_BUILD_RUNS_ENABLED') !== 'true' || this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') !== 'true')
      throw Error('Build deployments require saved sources and runs.');
    await this.open();
    if (!this.client) throw Error('Project database binding unavailable.');
    await this.client.$transaction(verifyProjectDeploymentAccess, { maxWait: 1500, timeout: 3000 });
  }
  async openCopilot() {
    if (!buildCopilotEnabled(this.config)) throw Error('Build Copilot is unavailable.');
    const service = await this.open();
    if (!this.copilotAccess) {
      this.copilotAccess = this.client!.$transaction(verifyProjectCopilotAccess, { maxWait: 1000, timeout: 2500 })
        .then(() => service).catch(error => { this.copilotAccess = undefined; throw error; });
    }
    return this.copilotAccess;
  }
  async copilotVersion() {
    await this.openCopilot();
    return this.client!.$transaction(readyBuildCopilot, { maxWait: 1000, timeout: 2000 });
  }
  async openBuildApps() {
    if (!buildAppsEnabled(this.config)) throw Error('Interactive Build is unavailable.');
    const service = await this.open();
    if (!this.appsAccess) {
      this.appsAccess = this.client!.$transaction(verifyProjectAppAccess, { maxWait: 1200, timeout: 2600 })
        .then(() => service).catch(error => { this.appsAccess = undefined; throw error; });
    }
    return this.appsAccess;
  }
  async checkBuildAppRuntime(signal: AbortSignal) {
    await this.openBuildApps();
    await this.buildAppRuntime().verifyReady(signal);
  }
  private buildAppRuntime() {
    return this.appRuntime ??= new BuildAppRuntime(this.config.get('BUILD_APP_SANDBOX_ORIGIN'));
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
    const sources = this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true' ? new ProjectSources() : undefined;
    if (sources) await db.$transaction(verifyProjectSourceAccess, { maxWait: 1500, timeout: 3000 });
    const interactive = buildAppsEnabled(this.config);
    const runs = sources && this.config.get('DATA_BUILD_RUNS_ENABLED') === 'true' ? new ProjectRuns(interactive) : undefined;
    if (runs) await db.$transaction(verifyProjectRunAccess, { maxWait: 1500, timeout: 3000 });
    const deployments = runs && this.config.get('DATA_BUILD_DEPLOYMENTS_ENABLED') === 'true' ? new ProjectDeployments() : undefined;
    const copilot = buildCopilotEnabled(this.config) ? new ProjectCopilot() : undefined;
    const apps = runs && interactive ? new ProjectApps(this.buildAppRuntime(), runs, deployments) : undefined;
    if (deployments) await db.$transaction(verifyProjectDeploymentAccess, { maxWait: 1500, timeout: 3000 });
    if (this.config.get('DATA_PROJECT_UPLOADS_ENABLED') !== 'true')
      return new PrivateProjectService(db, undefined, undefined, undefined, undefined, sources, runs, deployments, copilot, apps);
    // Existing versions still verify their original files when new file selection is switched off.
    await verifyProjectUploadAuthority(db);
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_only'] });
    const originals = new OriginalStorage(target.project + '-file-originals', () => auth.getAccessToken());
    const policy = this.config.get<string>('DATA_PROJECT_DOWNLOAD_CONSENT_VERSION');
    return new PrivateProjectService(db, undefined, undefined, originals, policy, sources, runs, deployments, copilot, apps);
  }
  async onModuleDestroy() {
    await this.client?.$disconnect();
  }
}

export async function verifyDownloadReader(db: PrismaClient) {
  const [grant] = await db.$queryRaw<Array<{ safe: boolean }>>`
    WITH permitted(column_name) AS (
      VALUES ('id'), ('uid'), ('purpose'), ('resourceId'), ('consentVersion'),
             ('grantedAt'), ('expiresAt'), ('revokedAt')
    ), target AS (
      SELECT c.oid, c.relowner, n.oid AS schema_id
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relname='consent_grants' AND n.nspname=current_schema() AND c.relkind='r'
    ), accessible_roles AS (
      SELECT r.* FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER')
    )
    SELECT (SELECT bool_and(has_column_privilege(current_user,t.oid,p.column_name,'SELECT'))
              FROM target t CROSS JOIN permitted p)
      AND NOT EXISTS (
        SELECT 1 FROM target t CROSS JOIN accessible_roles r
        WHERE r.rolsuper OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication
          OR r.oid=t.relowner OR has_schema_privilege(r.oid,t.schema_id,'CREATE')
          OR has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(r.oid,t.oid,'INSERT,UPDATE,REFERENCES,SELECT WITH GRANT OPTION')
          OR EXISTS (
            SELECT 1 FROM pg_attribute a WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
              AND NOT EXISTS (SELECT 1 FROM permitted p WHERE p.column_name=a.attname)
              AND has_column_privilege(r.oid,t.oid,a.attnum,'SELECT')
          )
      ) AS safe`;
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
      has_column_privilege(current_user,'build_projects','learning_origin','SELECT')
      AND has_column_privilege(current_user,'build_projects','learning_origin','INSERT')
      AND NOT has_any_column_privilege(current_user,'build_revisions','UPDATE')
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
