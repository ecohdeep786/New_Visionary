import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { FirebaseProductModule } from '../auth/firebase-product/firebase-product.module';
import { PrivacyJobsService } from './privacy-jobs.service';

/** Run as a private scheduled Cloud Run Job using the reviewed product image. */
async function main() {
  const context = await NestFactory.createApplicationContext(FirebaseProductModule, { logger: ['error'] });
  try {
    const config = context.get(ConfigService);
    if (config.get('NODE_ENV') !== 'production' || config.get('FIREBASE_PROJECT_KIND') === 'emulator') {
      throw Error('The privacy job requires the reviewed cloud realm.');
    }
    const jobs = context.get(PrivacyJobsService);
    let processed = 0;
    const deadline = Date.now() + 45000;
    while (processed < 8 && Date.now() < deadline && await jobs.processOne()) processed += 1;
    console.info(JSON.stringify({ privacyExportsProcessed: processed }));
  } finally {
    await context.close();
  }
}

if (require.main === module) void main().catch(() => {
  console.error('The privacy worker could not process the export queue.');
  process.exitCode = 1;
});
