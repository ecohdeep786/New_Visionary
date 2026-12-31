import type { ConfigService } from '@nestjs/config';
import { firebaseAdminSettings } from '../auth/firebase/firebase-admin.service';
import { assertCloudSqlUrl, CloudSqlTarget, isolatedWorkspaceAccess, isolatedWorkspaceSql } from '../data/migration-identities';

// The physical database can move while the existing Firebase ownership records
// keep the same logical development target. Never accept local URLs in a deployment.
function localPair(config: ConfigService) {
  return config.get('DATA_WORKSPACE_DATABASE_MODE') === 'worktree-postgres' &&
    config.get('DATA_PROJECTS_DATABASE_MODE') === 'worktree-postgres' &&
    config.get('NODE_ENV') === 'development' && process.env.NODE_ENV === 'development' &&
    process.env.VISIONARY_PAIRED_POSTGRES === '1' && !process.env.K_SERVICE && !process.env.CLOUD_RUN_JOB;
}

export function workspaceDatabaseUrl(config: ConfigService, raw: string, database: 'workspace' | 'projects') {
  const target = workspaceCloudSqlTarget(config);
  if (!localPair(config)) return assertCloudSqlUrl(raw, target);
  const role = database === 'projects' ? 'visionary_staging_projects' : isolatedWorkspaceAccess.runtimeRole;
  const url = new URL(raw);
  const allowed = ['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'];
  if (target.project !== isolatedWorkspaceSql.project || url.protocol !== 'postgresql:' ||
      url.hostname !== '127.0.0.1' || url.port !== '5433' || url.username !== role ||
      !/^[A-Za-z0-9_-]{40,80}$/.test(url.password) || url.hash || url.pathname !== '/' + target.database ||
      url.searchParams.get('schema') !== isolatedWorkspaceAccess.schema ||
      [...url.searchParams.keys()].length !== allowed.length ||
      allowed.some(key => url.searchParams.getAll(key).length !== 1)) throw Error('WORKTREE_DATABASE_INVALID');
  for (const [name, maximum] of [['connection_limit', 3], ['pool_timeout', 15], ['connect_timeout', 15]] as const) {
    const value = Number(url.searchParams.get(name));
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw Error('WORKTREE_POOL_INVALID');
  }
  return url;
}

/** Bind bare Firebase UIDs to the SQL project before creating a database client. */
export function workspaceCloudSqlTarget(config: ConfigService): CloudSqlTarget {
  const firebase = firebaseAdminSettings(config);
  if (config.get('FIRESTORE_DATABASE_ID') !== 'default' || config.get('FIRESTORE_EMULATOR_HOST') || process.env.FIRESTORE_EMULATOR_HOST) {
    throw Error('WORKSPACE_REALM_INVALID');
  }
  const nodeEnvironment = config.get<string>('NODE_ENV');
  const instance = config.get<string>('DATA_WORKSPACE_SQL_INSTANCE') || '';
  const database = config.get<string>('DATA_WORKSPACE_DATABASE_NAME') || '';
  const local = localPair(config);
  if ((config.get('DATA_WORKSPACE_DATABASE_MODE') === 'worktree-postgres' ||
       config.get('DATA_PROJECTS_DATABASE_MODE') === 'worktree-postgres') &&
      (!local || firebase.kind !== 'staging' || firebase.projectId !== isolatedWorkspaceSql.project))
    throw Error('WORKSPACE_REALM_INVALID');
  if (firebase.kind === 'staging' && firebase.projectId === isolatedWorkspaceSql.project) {
    if ((!local && nodeEnvironment !== 'production') || config.get('DATA_WORKSPACE_ENVIRONMENT_ID') !== firebase.projectId ||
        instance !== isolatedWorkspaceSql.instance || database !== isolatedWorkspaceSql.database ||
        config.get('DATA_WORKSPACE_SCHEMA') !== isolatedWorkspaceAccess.schema ||
        config.get('DATA_WORKSPACE_RUNTIME_ROLE') !== isolatedWorkspaceAccess.runtimeRole) throw Error('WORKSPACE_REALM_INVALID');
    return { ...isolatedWorkspaceSql };
  }
  if (firebase.kind !== 'production' || firebase.projectId !== 'visionary-research' ||
      !['test', 'development', 'production'].includes(nodeEnvironment)) throw Error('WORKSPACE_REALM_INVALID');
  return { project: 'visionary-research', region: 'asia-south1', environment: nodeEnvironment === 'production' ? 'production' : 'staging', instance, database };
}
