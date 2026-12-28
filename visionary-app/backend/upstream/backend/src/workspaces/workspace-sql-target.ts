import type { ConfigService } from '@nestjs/config';
import { firebaseAdminSettings } from '../auth/firebase/firebase-admin.service';
import { CloudSqlTarget, isolatedWorkspaceAccess, isolatedWorkspaceSql } from '../data/migration-identities';

/** Bind bare Firebase UIDs to the SQL project before creating a database client. */
export function workspaceCloudSqlTarget(config: ConfigService): CloudSqlTarget {
  const firebase = firebaseAdminSettings(config);
  if (config.get('FIRESTORE_DATABASE_ID') !== 'default' || config.get('FIRESTORE_EMULATOR_HOST') || process.env.FIRESTORE_EMULATOR_HOST) {
    throw Error('WORKSPACE_REALM_INVALID');
  }
  const nodeEnvironment = config.get<string>('NODE_ENV');
  const instance = config.get<string>('DATA_WORKSPACE_SQL_INSTANCE') || '';
  const database = config.get<string>('DATA_WORKSPACE_DATABASE_NAME') || '';
  if (firebase.kind === 'staging' && firebase.projectId === isolatedWorkspaceSql.project) {
    if (nodeEnvironment !== 'production' || config.get('DATA_WORKSPACE_ENVIRONMENT_ID') !== firebase.projectId ||
        instance !== isolatedWorkspaceSql.instance || database !== isolatedWorkspaceSql.database ||
        config.get('DATA_WORKSPACE_SCHEMA') !== isolatedWorkspaceAccess.schema ||
        config.get('DATA_WORKSPACE_RUNTIME_ROLE') !== isolatedWorkspaceAccess.runtimeRole) throw Error('WORKSPACE_REALM_INVALID');
    return { ...isolatedWorkspaceSql };
  }
  if (firebase.kind !== 'production' || firebase.projectId !== 'visionary-research' ||
      !['test', 'development', 'production'].includes(nodeEnvironment)) throw Error('WORKSPACE_REALM_INVALID');
  return { project: 'visionary-research', region: 'asia-south1', environment: nodeEnvironment === 'production' ? 'production' : 'staging', instance, database };
}
