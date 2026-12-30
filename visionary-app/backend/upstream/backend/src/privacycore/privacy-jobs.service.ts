import { BadRequestException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { GoogleAuth } from 'google-auth-library';
import { displayNameDraftView } from '../auth/firebase-product/display-name-draft';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { LearningService } from '../learning/learning.service';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { personalVoiceExport } from '../voice/voice-state';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { workspaceCloudSqlTarget } from '../workspaces/workspace-sql-target';
import { GcsPrivacyExports, maxPrivacyExportBytes, type PrivacyExportStorage } from './privacy-export.gcs';
import { PrivacyJobsStore, archiveVersionOf, privacyJobId, privacyJobView, type ArchiveVersion, type ExportArtifact, type PrivacyJob } from './privacy-jobs.store';
import { PrivacyPolicyService } from './privacy-policy.service';
import { readSavedWork, verifySavedWorkReader } from './privacy-work-export';

class ArchiveLimit extends Error {}

@Injectable()
export class PrivacyJobsService {
  private storage?: PrivacyExportStorage;

  constructor(private readonly accounts: FirebaseProductService, private readonly config: ConfigService,
    private readonly policy: PrivacyPolicyService, private readonly learning: LearningService,
    private readonly access: LearningWorkspaceAccess, private readonly connection: WorkspaceRuntimeConnection) {}

  get exportsEnabled() { return this.config.get('DATA_PRIVACY_EXPORTS_ENABLED') === 'true'; }
  get deletionsEnabled() { return this.config.get('DATA_PRIVACY_DELETION_REQUESTS_ENABLED') === 'true'; }

  exportStorage() {
    if (this.storage) return this.storage;
    const target = workspaceCloudSqlTarget(this.config);
    const bucket = this.config.get<string>('DATA_PRIVACY_EXPORT_BUCKET');
    if (bucket !== target.project + '-privacy-exports') throw Error('Invalid personal export bucket binding.');
    const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
    return this.storage = new GcsPrivacyExports(bucket, () => auth.getAccessToken());
  }

  private async run<T>(operation: (store: PrivacyJobsStore) => Promise<T>) {
    try {
      await this.accounts.confirmDatabaseIdentity();
      return await operation(new PrivacyJobsStore(this.accounts.getDatabase()));
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Your privacy requests could not be loaded. Try again in a moment.');
    }
  }

  private matchesCurrentPolicy(job: PrivacyJob) {
    const policy = this.policy.view(job.uid);
    return policy.policyDigest === job.policyDigest && policy.policyVersion === job.policyVersion;
  }

  async status(uid: string, version: ArchiveVersion = 1) {
    if (!this.exportsEnabled && !this.deletionsEnabled) throw new NotFoundException();
    return this.run(async store => {
      const { exportJob, deletionJob } = await store.status(uid, version);
      return { version: 1, uid,
        exportJob: this.exportsEnabled && exportJob && this.matchesCurrentPolicy(exportJob) ? privacyJobView(exportJob) : null,
        deletionJob: this.deletionsEnabled && deletionJob ? privacyJobView(deletionJob) : null,
      };
    });
  }

  async detail(uid: string, id: string) {
    if (!this.exportsEnabled || !privacyJobId.test(id)) throw new NotFoundException();
    return this.run(async store => {
      const job = await store.export(uid, id);
      if (!job || !this.matchesCurrentPolicy(job)) throw new NotFoundException();
      return { version: 1, uid, job: privacyJobView(job) };
    });
  }

  async request(uid: string, kind: 'export' | 'deletion', body: unknown) {
    if (!(kind === 'export' ? this.exportsEnabled : this.deletionsEnabled)) throw new NotFoundException();
    const { version, commandId, confirmation } = (body ?? {}) as Record<string, unknown>;
    const expected = kind === 'export' ? ['version', 'commandId'] : ['version', 'commandId', 'confirmation'];
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !expected.includes(key)) ||
        (version !== 1 && !(kind === 'export' && version === 2)) ||
        typeof commandId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(commandId) ||
        kind === 'deletion' && confirmation !== 'DELETE') throw new BadRequestException('Confirm the privacy request before continuing.');
    return this.run(async store => {
      const { policyVersion, policyDigest } = this.policy.view(uid);
      if (kind === 'export') {
        this.exportStorage();
        const { client, identity } = this.connection.connect();
        const owner = await client.$transaction(async tx => {
          await assertWorkspaceRuntimeIdentity(tx, identity);
          return tx.workspace.findFirst({
            where: { uid, isPersonal: true, memberships: { some: { uid, role: 'OWNER' } } },
            select: { id: true },
          });
        });
        if (!owner) throw new NotFoundException('Your personal workspace is unavailable.');
        return this.access.withOwner(uid, owner.id, async () => {
          const result = await store.request(uid, kind, commandId, { policyVersion, policyDigest }, owner.id, version === 2 ? 2 : 1);
          return { version: 1, uid, created: result.created, job: privacyJobView(result.job) };
        });
      }
      const result = await store.request(uid, kind, commandId, { policyVersion, policyDigest });
      return { version: 1, uid, created: result.created, job: privacyJobView(result.job) };
    });
  }

  private validateArchive(job: PrivacyJob, bytes: Buffer) {
    const version = archiveVersionOf(job);
    const archive = JSON.parse(bytes.toString('utf-8'));
    if (archive?.version !== version || archive.exportId !== job.id || archive.uid !== job.uid ||
        archive.workspaceId !== job.workspaceId || !Array.isArray(archive.savedLessons) ||
        (version === 2 && (
          !['projects', 'versions', 'drafts', 'sourceDrafts', 'versionSources', 'sourceSnapshots', 'attachmentNames']
            .every(key => Array.isArray(archive.savedBuild?.[key])) ||
          !['conversations', 'drafts', 'messages', 'importedMessages'].every(key => Array.isArray(archive.savedAsk?.[key])) ||
          archive.savedAsk?.clipTranscripts !== undefined && !Array.isArray(archive.savedAsk.clipTranscripts) ||
          archive.savedVoice !== undefined && !Array.isArray(archive.savedVoice?.sessions) ||
          archive.savedPreparation !== undefined && !Array.isArray(archive.savedPreparation?.drafts) ||
          archive.savedGrowth !== undefined && !['goals', 'evidence', 'selfReviews', 'shares'].every(key => Array.isArray(archive.savedGrowth?.[key])) ||
          archive.savedGrowth?.selfReviewVersions !== undefined && !Array.isArray(archive.savedGrowth.selfReviewVersions) ||
          archive.savedContinuity !== undefined && !['planDeferrals', 'earlierClassroomStudies', 'stageDrafts', 'stageTransitions']
            .every(key => Array.isArray(archive.savedContinuity?.[key])) ||
          archive.savedContinuity?.earlierMentorHistory !== undefined && !Array.isArray(archive.savedContinuity.earlierMentorHistory) ||
          archive.savedContinuity?.curriculumDrafts !== undefined && !Array.isArray(archive.savedContinuity.curriculumDrafts) ||
          archive.savedProfile != null && (typeof archive.savedProfile.displayName !== 'string' ||
            !Number.isSafeInteger(archive.savedProfile.displayNameRevision) ||
            !Number.isSafeInteger(archive.savedProfile.displayNameDraft?.revision))
        ))) throw Error('Export content could not be confirmed.');
    return archive.exportedAt as unknown;
  }

  private async preparedExport(storage: PrivacyExportStorage, job: PrivacyJob, artifact: ExportArtifact) {
    // A create-only upload can return the winner of an earlier attempt. Use the
    // actual, generation-pinned bytes in both paths, never the attempted upload time.
    const stamp = this.validateArchive(job, await storage.read(job.id, artifact));
    const preparedAt = typeof stamp === 'string' ? Date.parse(stamp) : NaN;
    if (!Number.isSafeInteger(preparedAt) || new Date(preparedAt).toISOString() !== stamp) {
      throw Error('Export preparation time could not be confirmed.');
    }
    return { artifact, preparedAt };
  }

  private withSavedWorkGrants<T>(read: (tx: Prisma.TransactionClient, includeClips: boolean) => Promise<T>) {
    const { client, identity } = this.connection.connect();
    const includeClips = this.config.get('DATA_GUIDE_CLIPS_ENABLED') === 'true';
    return client.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('statement_timeout','4500',true), set_config('TimeZone','UTC',true)`;
      await assertWorkspaceRuntimeIdentity(tx, identity);
      await verifySavedWorkReader(tx, includeClips);
      return read(tx, includeClips);
    }, { isolationLevel: 'RepeatableRead', maxWait: 3000, timeout: 6000 });
  }

  checkWorkerGrants() { return this.withSavedWorkGrants(async () => undefined); }

  private savedWork(uid: string, workspaceId: string) {
    return this.withSavedWorkGrants((tx, includeClips) => readSavedWork(tx, uid, workspaceId, includeClips));
  }

  private async savedProfile(uid: string) {
    const account = (await this.accounts.getDatabase().collection('visionary_accounts').doc(uid).get()).data();
    return account?.onboarding?.status === 'complete' ? {
      displayName: account.full_name ?? '',
      displayNameRevision: account.displayNameRevision ?? 0,
      displayNameDraft: displayNameDraftView(account.displayNameDraft),
    } : null;
  }

  async download(uid: string, id: string, verifySession: () => Promise<unknown>) {
    if (!this.exportsEnabled || !privacyJobId.test(id)) throw new NotFoundException();
    return this.run(async store => {
      const job = await store.export(uid, id);
      if (!job || !job.workspaceId || !job.artifact || privacyJobView(job).state !== 'ready') throw new NotFoundException();
      if (!this.matchesCurrentPolicy(job)) throw new NotFoundException();
      const { artifact } = job;
      return this.access.withOwner(uid, job.workspaceId, async () => {
        const bytes = await this.exportStorage().read(id, artifact);
        this.validateArchive(job, bytes);
        await verifySession();
        if (!this.matchesCurrentPolicy(job) || !await store.confirmDownload(uid, id, job)) throw new NotFoundException();
        return { bytes, archiveVersion: archiveVersionOf(job) };
      });
    });
  }

  /** Called by the private job. Its lease is durable across process exits. */
  async processOne(): Promise<boolean> {
    if (!this.exportsEnabled) throw Error('Personal exports are disabled.');
    const storage = this.exportStorage();
    return this.run(async store => {
      const claim = await store.claim();
      if (!claim) return false;
      try {
        const prepared = await this.access.withOwner(claim.uid, claim.workspaceId, async () => {
          if (!this.matchesCurrentPolicy(claim)) return null;
          const prior = await storage.find(claim.id);
          if (prior) return this.preparedExport(storage, claim, prior);
          const version = archiveVersionOf(claim);
          const work = version === 2 ? await this.savedWork(claim.uid, claim.workspaceId) : undefined;
          if (work === null) throw new ArchiveLimit();
          const savedVoice = version === 2 ? await personalVoiceExport(this.accounts.getDatabase(),
            { uid: claim.uid, workspaceId: claim.workspaceId }) : undefined;
          if (savedVoice === null) throw new ArchiveLimit();
          const savedProfile = version === 2 ? await this.savedProfile(claim.uid) : undefined;
          const lessons = await this.learning.personalExport(claim.uid, claim.workspaceId, maxPrivacyExportBytes);
          if (!lessons) throw new ArchiveLimit();
          const bytes = Buffer.from(JSON.stringify({
            version, exportId: claim.id, uid: claim.uid, workspaceId: claim.workspaceId,
            exportedAt: new Date().toISOString(), savedLessons: lessons, ...work, savedVoice, savedProfile,
          }));
          if (bytes.length > maxPrivacyExportBytes) throw new ArchiveLimit();
          const saved = await storage.put(claim.id, bytes);
          return this.preparedExport(storage, claim, saved);
        });
        await store.settle(claim, prepared, false);
      } catch (error) {
        const limit = error instanceof ArchiveLimit;
        await store.settle(claim, null, !limit && !(error instanceof NotFoundException), limit ? 'size_limit' : undefined);
      }
      return true;
    });
  }
}
