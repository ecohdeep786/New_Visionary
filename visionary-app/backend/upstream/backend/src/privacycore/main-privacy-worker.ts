import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { FirebaseProductModule } from '../auth/firebase-product/firebase-product.module';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { PrivacyJobsService } from './privacy-jobs.service';
import { OrganizationExportService } from '../organization/organization-export.service';
import { recordExportPoll, runExportQueues, type ExportLane } from './export-worker';

/** Run as a private scheduled Cloud Run Job using the reviewed product image. */
async function main() {
  const context = await NestFactory.createApplicationContext(FirebaseProductModule, { logger: ['error'] });
  try {
    const config = context.get(ConfigService);
    if (config.get('NODE_ENV') !== 'production' || config.get('FIREBASE_PROJECT_KIND') === 'emulator') {
      throw Error('The privacy job requires the reviewed cloud realm.');
    }
    const jobs = context.get(PrivacyJobsService);
    const organization = context.get(OrganizationExportService);
    const lanes: ExportLane[] = [];
    if (jobs.exportsEnabled) {
      lanes.push({ queue: 'account', check: () => jobs.checkWorkerGrants(), processOne: () => jobs.processOne() });
    }
    if (config.get('DATA_ORGANIZATION_EXPORT_WORKER_ENABLED') === 'true') {
      lanes.push({ queue: 'organization', check: () => organization.checkWorkerGrants(),
        processOne: () => organization.processOne() });
    }
    if (!lanes.length) throw Error('The export queues are disabled.');
    const accounts = context.get(FirebaseProductService);
    await accounts.confirmDatabaseIdentity();
    const db = accounts.getDatabase();
    const outcomes = await runExportQueues(lanes, queue => recordExportPoll(db, queue));
    const failedQueues = outcomes.filter(lane => lane.failed).map(lane => lane.queue);
    console.info(JSON.stringify({
      privacyExportsProcessed: outcomes.find(lane => lane.queue === 'account')?.processed ?? 0,
      organizationExportsProcessed: outcomes.find(lane => lane.queue === 'organization')?.processed ?? 0,
      failedQueues,
    }));
    if (failedQueues.length) throw Error('An export queue could not be polled.');
  } finally {
    await context.close();
  }
}

if (require.main === module) void main().catch(() => {
  console.error('The privacy worker could not process the export queue.');
  process.exitCode = 1;
});
