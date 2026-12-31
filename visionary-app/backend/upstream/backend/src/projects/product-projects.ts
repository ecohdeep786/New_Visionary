import { isConsentVersion } from '../consent/consent-types';
import { OriginalStorage } from '../file/original-storage.gcs';
import { inspectionWakeup } from './inspection-wakeup';
import { GoogleAuth } from 'google-auth-library';
import { pairedIdentity } from '../auth/firebase/paired-identity';
import { GcsQuarantineStorage } from '../file/quarantine-storage.gcs';
import { verifyProjectUploadAuthority } from './project-upload-authority';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { assertSyntheticUrl, quoteIdentifier } from '../data/migration-identities';
import { workspaceCloudSqlTarget, workspaceDatabaseUrl } from '../workspaces/workspace-sql-target';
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
  private developmentScan?: () => Promise<void>;
  setDevelopmentScanner(wake: () => Promise<void>) {
    if (this.config.get('DATA_WORKSPACE_DATABASE_MODE') !== 'worktree-postgres' ||
        this.config.get('NODE_ENV') !== 'development' || this.developmentScan)
      throw Error('Development scanner unavailable.');
    workspaceCloudSqlTarget(this.config);
    this.developmentScan = wake;
  }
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
        this.config.get('DATA_CONSENT_ENABLED') !== 'true' ||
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
    const local = this.config.get('DATA_WORKSPACE_DATABASE_MODE') === 'worktree-postgres';
    const wake = local ? this.developmentScan : inspectionWakeup(target, this.config.get<string>('DATA_PROJECT_UPLOAD_WORKER'));
    if (!wake) throw Error('Development scanner unavailable.');
    const token = pairedIdentity(this.config)?.storageToken ?? (() => auth.getAccessToken());
    return new PrivateProjectService(db, new GcsQuarantineStorage(bucket, token), wake);
  }
  // open() owns the connection promise and disconnects the client on failure.
  // Both environments validate their own target before creating this one pool.
  private createClient(url: URL): PrismaClient {
    this.client = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    return this.client;
  }

  private async connect() {
    if (this.config.get('DATA_PROJECTS_DATABASE_MODE') === 'synthetic') return this.connectSynthetic();
    const target = workspaceCloudSqlTarget(this.config);
    const user = target.environment === 'staging' ? 'visionary_staging_projects' : 'visionary_prod_projects';
    const url = workspaceDatabaseUrl(this.config, this.config.get<string>('DATA_PROJECTS_RUNTIME_URL') ?? '', 'projects');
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
    const db = this.createClient(url);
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
    const token = pairedIdentity(this.config)?.storageToken ?? (() => auth.getAccessToken());
    const originals = new OriginalStorage(target.project + '-file-originals', token);
    // This connection outlives a single request. Resolve the active policy at each permission check.
    const policy = () => this.config.get('DATA_PROJECT_DOWNLOADS_ENABLED') === 'true' &&
      this.config.get('DATA_CONSENT_ENABLED') === 'true' && this.config.get('DATA_PROJECT_UPLOADS_ENABLED') === 'true' &&
      this.config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true'
      ? this.config.get<string>('DATA_PROJECT_DOWNLOAD_CONSENT_VERSION') : undefined;
    return new PrivateProjectService(db, undefined, undefined, originals, policy, sources, runs, deployments, copilot, apps);
  }
  /**
   * Disposable local realm only. The production and isolated-staging images
   * continue to require a Cloud SQL socket + dedicated project role. The
   * synthetic path is fenced to the emulator project, the disposable test
   * database and a generated data02 schema so it cannot become a deployment
   * bypass. It exists because the local test realm already provisions the real
   * project/continuity tables but has no Cloud SQL socket to bind them to.
   */
  private syntheticTarget() {
    const testRealm = this.config.get('NODE_ENV') === 'test' &&
      this.config.get('DATA_WORKSPACE_DATABASE_MODE') === 'synthetic' &&
      this.config.get('FIREBASE_PROJECT_KIND') === 'emulator' &&
      this.config.get('FIREBASE_PROJECT_ID') === 'demo-visionary-kan42' &&
      this.config.get('FIRESTORE_DATABASE_ID') === '(default)' &&
      /^127\.0\.0\.1:[0-9]{1,5}$/.test(process.env.FIRESTORE_EMULATOR_HOST || '');
    if (!testRealm) throw Error('Synthetic project binding is restricted to the disposable test realm.');
    const raw = this.config.get<string>('DATA_PROJECTS_RUNTIME_URL') ?? '';
    const role = this.config.get<string>('DATA_PROJECTS_RUNTIME_ROLE') ||
      this.config.get<string>('DATA_WORKSPACE_RUNTIME_ROLE') || '';
    const schema = this.config.get<string>('DATA_PROJECTS_SCHEMA') ||
      this.config.get<string>('DATA_WORKSPACE_SCHEMA') || '';
    quoteIdentifier(role); quoteIdentifier(schema);
    const url = assertSyntheticUrl(raw);
    if (url.pathname !== '/visionary_data_test_kan42' || url.hash ||
        decodeURIComponent(url.username) !== role || url.searchParams.get('schema') !== schema)
      throw Error('Synthetic project target mismatch.');
    for (const [key, maximum] of [['connection_limit', 3], ['pool_timeout', 15], ['connect_timeout', 15]] as const) {
      const value = Number(url.searchParams.get(key));
      if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw Error('Synthetic project pool configuration unavailable.');
    }
    return { url, role, schema };
  }

  private async connectSynthetic() {
    const { url, role, schema } = this.syntheticTarget();
    const db = this.createClient(url);
    await verifySyntheticProjectAuthority(db, role, url.pathname.slice(1), schema);
    const sources = this.config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true' ? new ProjectSources() : undefined;
    const interactive = buildAppsEnabled(this.config);
    const runs = sources && this.config.get('DATA_BUILD_RUNS_ENABLED') === 'true' ? new ProjectRuns(interactive) : undefined;
    const deployments = runs && this.config.get('DATA_BUILD_DEPLOYMENTS_ENABLED') === 'true' ? new ProjectDeployments() : undefined;
    const copilot = buildCopilotEnabled(this.config) ? new ProjectCopilot() : undefined;
    const apps = runs && interactive ? new ProjectApps(this.buildAppRuntime(), runs, deployments) : undefined;
    return new PrivateProjectService(db, undefined, undefined, undefined, undefined, sources, runs, deployments, copilot, apps);
  }

  async onModuleDestroy() {
    await this.client?.$disconnect();
  }
}

/** The local role owns DML on the disposable realm, not the hosted project
 * grants. Verify identity, schema and the tables continuity actually reads
 * instead of reusing the Cloud SQL column-level authority policy. */
export async function verifySyntheticProjectAuthority(
  db: PrismaClient, role: string, database: string, schema: string,
) {
  const [row] = await db.$queryRaw<Array<{ name: string; database: string; schema: string; safe: boolean }>>`
    SELECT current_user AS name, current_database() AS database, current_schema() AS schema,
      (SELECT bool_and(has_table_privilege(current_user, name, 'SELECT'))
        FROM unnest(ARRAY['persons','workspaces','workspace_memberships','build_projects','project_drafts',
          'activities','activity_checkpoints','activity_drafts','command_results']) AS required(name))
      AND NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = current_user
        AND (r.rolsuper OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication)) AS safe`;
  if (!row?.safe || row.name !== role || row.database !== database || row.schema !== schema)
    throw Error('Invalid synthetic project database authority');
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
    SELECT EXISTS (
        SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace
        WHERE n.nspname=current_schema() AND f.proname='saved_download_once' AND f.prosecdef
          AND f.oid=to_regprocedure('saved_download_once(text,text,text,text,text)')
          AND f.prorettype='boolean'::regtype AND f.proisstrict
          AND 'search_path=pg_catalog, pg_temp'=ANY(f.proconfig)
          AND NOT pg_has_role(current_user,f.proowner,'MEMBER')
          AND has_function_privilege(current_user,f.oid,'EXECUTE')
          AND NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(f.proacl,acldefault('f',f.proowner))) a
            WHERE a.grantee=0 OR (a.is_grantable AND a.grantee<>f.proowner))
      )
      AND (SELECT bool_and(has_column_privilege(current_user,t.oid,p.column_name,'SELECT'))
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
