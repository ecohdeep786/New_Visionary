import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { firebaseAdminSettings } from '../auth/firebase/firebase-admin.service';
import { assertCloudSqlUrl, assertSyntheticUrl, quoteIdentifier } from '../data/migration-identities';

// Projection reads and membership commands must resolve the same account realm.
function workspaceRuntimeTarget(config: ConfigService) {
  if (config.get('DATA_OVERVIEW_ENABLED') !== 'true') throw Error();
  const firebase = firebaseAdminSettings(config), environment = config.get('NODE_ENV');
  const firestore = config.get<string>('FIRESTORE_DATABASE_ID') || '(default)';
  const synthetic = config.get('DATA_WORKSPACE_DATABASE_MODE') === 'synthetic';
  const test = config.get('DATA_OVERVIEW_TEST_ENABLED') === 'true';
  const schema = config.get<string>('DATA_WORKSPACE_SCHEMA') || '';
  const role = config.get<string>('DATA_WORKSPACE_RUNTIME_ROLE') || '';
  quoteIdentifier(schema); quoteIdentifier(role);
  if (!['test', 'development', 'production'].includes(environment)) throw Error();
  if (test) {
    // No emulator realm may reuse the live bare-UID schema. This exception
    // is fenced to this task's disposable database + generated test schema.
    if (environment !== 'test' || !synthetic || firebase.kind !== 'emulator' || firebase.projectId !== 'demo-visionary-kan42' ||
        firestore !== '(default)' || !/^data02_[a-f0-9]{32}$/.test(schema) ||
        !/^127\.0\.0\.1:[0-9]{1,5}$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw Error();
  } else if (firebase.kind === 'emulator' || firebase.projectId !== 'visionary-research' || firestore !== 'default' ||
      process.env.FIRESTORE_EMULATOR_HOST) throw Error();
  const mode = config.get('DATA_WORKSPACE_DATABASE_MODE');
  if (!['synthetic', 'cloud-sql'].includes(mode) || synthetic && environment === 'production') throw Error();
  if (!config.get<string>('DATA_WORKSPACE_ENVIRONMENT_ID') && environment !== 'production') throw Error();
  const raw = config.get<string>('DATA_WORKSPACE_RUNTIME_URL') || '';
  const url = synthetic ? assertSyntheticUrl(raw) : assertCloudSqlUrl(raw, {
    environment: environment === 'production' ? 'production' : 'staging', project: 'visionary-research', region: 'asia-south1',
    instance: config.get<string>('DATA_WORKSPACE_SQL_INSTANCE') || '', database: config.get<string>('DATA_WORKSPACE_DATABASE_NAME') || '',
  });
  if (test && url.pathname !== '/visionary_data_test_kan42') throw Error();
  for (const [key, maximum] of [['connection_limit', 3], ['pool_timeout', 15], ['connect_timeout', 15]] as const) {
    const value = Number(url.searchParams.get(key)); if (!Number.isInteger(value) || value < 1 || value > maximum) throw Error();
  }
  if (url.hash || decodeURIComponent(url.username) !== role || url.searchParams.get('schema') !== schema) throw Error();
  const binding = createHash('sha256').update(JSON.stringify([firebase.kind, firebase.projectId, firestore, environment,
    config.get('DATA_WORKSPACE_ENVIRONMENT_ID'), mode, test, schema, role, String(url)])).digest('hex');
  return { binding, url: String(url), identity: { role, schema, database: url.pathname.slice(1) } };
}

/** One lazy pool for the selected realm. Authorization stays in the owning service. */
@Injectable()
export class WorkspaceRuntimeConnection implements OnModuleDestroy {
  private client?: PrismaClient;
  private binding?: string;
  constructor(private readonly config: ConfigService) {}

  connect() {
    const { binding, url, identity } = workspaceRuntimeTarget(this.config);
    if (this.client && this.binding !== binding) throw Error('Workspace runtime binding changed.');
    if (!this.client) {
      this.client = new PrismaClient({ datasources: { db: { url } } });
      this.binding = binding;
    }
    return { client: this.client, identity };
  }

  async onModuleDestroy() { await this.client?.$disconnect(); }
}
