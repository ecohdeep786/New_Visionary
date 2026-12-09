import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { FirebaseProductModule } from '../auth/firebase-product/firebase-product.module';
import { PrivacyJobsService } from './privacy-jobs.service';
import { OrganizationExportService } from '../organization/organization-export.service';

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
    let accountDue = jobs.exportsEnabled;
    let organizationDue = config.get('DATA_ORGANIZATION_EXPORT_WORKER_ENABLED') === 'true';
    if (!accountDue && !organizationDue) throw Error('The export queues are disabled.');
    if (organizationDue) await organization.checkWorkerGrants();
    let accountCount = 0, organizationCount = 0;
    const deadline = Date.now() + 45000;
    const canWork = () => accountCount + organizationCount < 8 && Date.now() < deadline;
    while (canWork() && (accountDue || organizationDue)) {
      if (accountDue) {
        accountDue = await jobs.processOne();
        if (accountDue) accountCount++;
      }
      if (organizationDue && canWork()) {
        organizationDue = await organization.processOne();
        if (organizationDue) organizationCount++;
      }
    }
    console.info(JSON.stringify({ privacyExportsProcessed: accountCount, organizationExportsProcessed: organizationCount }));
  } finally {
    await context.close();
  }
}

if (require.main === module) void main().catch(() => {
  console.error('The privacy worker could not process the export queue.');
  process.exitCode = 1;
});
