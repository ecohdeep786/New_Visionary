import type { Credential } from 'firebase-admin/app';
import type { Firestore } from 'firebase-admin/firestore';
import type { ConfigService } from '@nestjs/config';

type DevelopmentIdentity = {
  credential: Credential;
  firestore: Firestore;
  storageToken: () => Promise<string>;
};

// Process-local dependency supplied only by the paired development launcher.
// Firebase still verifies every session and reads the same device and account records.
let identity: DevelopmentIdentity | undefined;
export function registerPairedIdentity(value: DevelopmentIdentity) {
  if (identity || process.env.NODE_ENV !== 'development' || process.env.VISIONARY_PAIRED_POSTGRES !== '1' ||
      !process.send || process.env.K_SERVICE || process.env.CLOUD_RUN_JOB ||
      process.env.FIREBASE_PROJECT_ID !== 'visionary-product-dev-174851' ||
      process.env.FIREBASE_PROJECT_KIND !== 'staging' || process.env.FIRESTORE_DATABASE_ID !== 'default' ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) throw Error('Invalid development identity');
  identity = value;
}

export function pairedIdentity(config: ConfigService) {
  if (!identity) return undefined;
  if (config.get('NODE_ENV') !== 'development' || config.get('FIREBASE_PROJECT_KIND') !== 'staging' ||
      config.get('FIREBASE_PROJECT_ID') !== 'visionary-product-dev-174851' ||
      config.get('DATA_WORKSPACE_DATABASE_MODE') !== 'worktree-postgres' ||
      config.get('FIRESTORE_DATABASE_ID') !== 'default') throw Error('Development identity changed');
  return identity;
}
