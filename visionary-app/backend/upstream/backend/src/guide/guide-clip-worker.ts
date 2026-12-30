import { Prisma, type PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { assertWorkspaceRuntimeIdentity } from '../workspaces/workspace-runtime-identity';
import { guideWorkerScope } from './ask-run-worker';
import type { GuideClipAdapter } from './guide-clip-adapter';
import { guideClipModelContext, guideClipResult, type ClipAvailability, type ClipProfile } from './guide-clip.contract';

type Tx = Prisma.TransactionClient;
type Identity = Parameters<typeof assertWorkspaceRuntimeIdentity>[1];
type Adapter = Pick<GuideClipAdapter, 'capability' | 'transcribe'>;
const maximumAttempts = 2;
const select = Prisma.sql`t.id::text,t.conversation_id AS "conversationId",t.request_id::text AS "requestId",
  t.source_revision AS "sourceRevision",t.adapter_version AS "adapterVersion",t.attempt,t.audio,t.audio_digest AS "audioDigest",
  t.model_profile AS profile,t.created_at<=clock_timestamp()-INTERVAL '5 minutes' AS expired,
  g.uid,g."workspaceId",g."contextKind",g."contextId",g."archivedAt" IS NOT NULL AS archived,
  g."sourceRevision" AS "conversationSource"`;

type Row = {
  id: string; conversationId: string; requestId: string; sourceRevision: string | null;
  adapterVersion: string; attempt: number; audio: Buffer; audioDigest: string; profile: ClipProfile; expired: boolean;
  uid: string; workspaceId: string; contextKind: string | null; contextId: string | null; archived: boolean; conversationSource: string | null;
};
type Claim = { clip: Row; token: string; context: ReturnType<typeof guideClipModelContext> };

// A missing transcript can still trigger a retry. Bind both paths to the
// original job, including the language and role used for transcription.
function matchesClaim(row: Row, context: Claim['context']) {
  return row.uid === context.uid && row.workspaceId === context.workspaceId &&
    row.conversationId === context.target.id && row.requestId === context.requestId &&
    row.sourceRevision === context.sourceRevision && row.profile?.locale === context.locale &&
    row.profile.category === context.category && row.profile.subcategory === context.subcategory;
}

export class GuideClipWorker {
  constructor(private readonly db: PrismaClient, private readonly identity: Identity,
    private readonly adapter: Adapter, private readonly classroomEnabled: boolean, private readonly careerEnabled = false) {}

  private async transaction<T>(run: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config('statement_timeout','3500',true)`;
      await assertWorkspaceRuntimeIdentity(tx, this.identity);
      return run(tx);
    }, { maxWait: 1000, timeout: 5000 });
  }

  async probe(signal?: AbortSignal) {
    const status: ClipAvailability = await this.adapter.capability(signal)
      .catch(() => ({ state: 'degraded', adapterVersion: null } as const));
    await this.transaction(tx => tx.$executeRaw`INSERT INTO guide_transcription_worker_health (id,state,adapter_version,checked_at)
      VALUES (true,${status.state},${status.adapterVersion},clock_timestamp())
      ON CONFLICT(id) DO UPDATE SET state=EXCLUDED.state,adapter_version=EXCLUDED.adapter_version,checked_at=EXCLUDED.checked_at`);
    return status.adapterVersion;
  }

  private allowed(tx: Tx, row: Row) {
    return row.conversationSource === row.sourceRevision && guideWorkerScope(tx, row, this.classroomEnabled, this.careerEnabled);
  }

  private async terminal(tx: Tx, row: Row, state: 'ready' | 'failed' | 'discarded', transcript: string | null = null) {
    await tx.$executeRaw`UPDATE guide_transcriptions SET status=${state},audio=NULL,model_profile=NULL,transcript=${transcript},
      lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp() WHERE conversation_id=${row.conversationId} AND id=${row.id}::uuid`;
  }

  async claim(version: string | null): Promise<Claim | null> {
    return this.transaction(async tx => {
      const [row] = await tx.$queryRaw<Row[]>`SELECT ${select}
        FROM guide_transcriptions t JOIN guide_conversations g ON g.id=t.conversation_id
        WHERE t.status IN ('queued','running') AND (t.lease_until IS NULL OR t.lease_until<=clock_timestamp()) AND
          (t.created_at<=clock_timestamp()-INTERVAL '5 minutes' OR g."archivedAt" IS NOT NULL OR
            t.attempt>=${maximumAttempts} OR t.adapter_version=${version}::text)
        ORDER BY t.created_at,t.conversation_id,t.id LIMIT 1 FOR UPDATE OF t SKIP LOCKED`;
      if (!row) return null;
      if (!await this.allowed(tx, row)) {
        await this.terminal(tx, row, 'discarded');
        return null;
      }
      if (row.expired || row.attempt >= maximumAttempts) {
        await this.terminal(tx, row, 'failed');
        return null;
      }
      let context: Claim['context'];
      try {
        context = guideClipModelContext({ uid: row.uid, workspaceId: row.workspaceId }, row.conversationId,
          row.requestId, row.sourceRevision, row.profile);
        if (createHash('sha256').update(row.audio).digest('hex') !== row.audioDigest) throw Error('Invalid audio receipt.');
      } catch {
        await this.terminal(tx, row, 'failed');
        return null;
      }
      const token = randomUUID();
      await tx.$executeRaw`UPDATE guide_transcriptions SET status='running',attempt=attempt+1,lease_token=${token}::uuid,
        lease_until=clock_timestamp()+INTERVAL '24 seconds',updated_at=clock_timestamp()
        WHERE conversation_id=${row.conversationId} AND id=${row.id}::uuid`;
      return { clip: row, token, context };
    });
  }

  async finish(claim: Claim, transcript: string | null) {
    return this.transaction(async tx => {
      const { conversationId, id, audioDigest, adapterVersion } = claim.clip;
      const [row] = await tx.$queryRaw<Row[]>`SELECT ${select}
        FROM guide_transcriptions t JOIN guide_conversations g ON g.id=t.conversation_id
        WHERE t.conversation_id=${conversationId} AND t.id=${id}::uuid AND t.status='running'
          AND t.lease_token=${claim.token}::uuid AND t.lease_until>clock_timestamp() FOR UPDATE OF t`;
      if (!row) return;
      // Different lessons can share a release. Keep the transcript with the context that was claimed.
      if (row.audioDigest !== audioDigest || row.adapterVersion !== adapterVersion ||
          row.contextKind !== claim.clip.contextKind || row.contextId !== claim.clip.contextId ||
          !await this.allowed(tx, row) || !matchesClaim(row, claim.context)) {
        await this.terminal(tx, row, 'discarded');
        return;
      }
      let verified: string | null = null;
      if (transcript) {
        try {
          verified = guideClipResult({ version: 1, requestId: row.requestId, uid: row.uid, workspaceId: row.workspaceId,
            conversationId, sourceRevision: row.sourceRevision, adapterVersion, transcript }, claim.context, adapterVersion);
        } catch { /* The lease allows another attempt after an invalid response. */ }
      }
      if (row.expired || (!verified && row.attempt >= maximumAttempts)) {
        await this.terminal(tx, row, 'failed');
        return;
      }
      if (verified) await this.terminal(tx, row, 'ready', verified);
    });
  }

  async runOne(version: string | null, signal: AbortSignal) {
    const claim = await this.claim(version);
    if (!claim) return false;
    const text = await this.adapter.transcribe(claim.context, Buffer.from(claim.clip.audio), claim.clip.adapterVersion, signal).catch(() => null);
    await this.finish(claim, text);
    return true;
  }
}
