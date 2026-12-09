import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { guideClipConsent, type ClipAvailability, type ClipProfile, type GuideClipUpload } from './guide-clip.contract';

type Tx = Prisma.TransactionClient;
type ClipStatus = 'queued' | 'running' | 'ready' | 'failed' | 'discarded' | 'applied';
type Clip = {
  id: string; status: ClipStatus; source_revision: string | null; transcript: string | null; audio_digest: string;
  created_at: Date; updated_at: Date;
};
const clipColumns = Prisma.sql`id::text,status,source_revision,transcript,audio_digest,created_at,updated_at`;
const active = Prisma.sql`'queued','running','ready'`;
const busy = () => new ConflictException({ code: 'guide_clip_active', message: 'Review or discard the current recording first.' });

export async function verifyGuideClipAccess(tx: Tx) {
  const [grant] = await tx.$queryRaw<{ safe: boolean }[]>`SELECT
    has_table_privilege('guide_transcription_worker_health','SELECT')
    AND NOT has_any_column_privilege('guide_transcription_worker_health','INSERT,UPDATE')
    AND has_column_privilege('guide_transcriptions','transcript','SELECT')
    AND has_column_privilege('guide_transcriptions','audio','INSERT')
    AND has_column_privilege('guide_transcriptions','audio','UPDATE')
    AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='guide_transcriptions'::regclass AND a.attnum>0 AND NOT a.attisdropped
      AND ((a.attname IN ('audio','model_profile','lease_token','lease_until','request_id','attempt') AND has_column_privilege(a.attrelid,a.attnum,'SELECT'))
        OR (a.attname NOT IN ('status','audio','model_profile','transcript','lease_token','lease_until','updated_at')
          AND has_column_privilege(a.attrelid,a.attnum,'UPDATE'))))
    AND NOT has_table_privilege('guide_transcriptions','DELETE,TRUNCATE,TRIGGER')
    AND NOT has_table_privilege('guide_transcription_worker_health','DELETE,TRUNCATE,TRIGGER') AS safe`;
  if (!grant?.safe) throw Error('Guide clip permissions are unavailable.');
}

export const guideClipView = (row: Clip | null) => row && ({
  id: row.id, status: row.status, transcript: row.transcript, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
});

export async function guideClipAvailability(tx: Tx): Promise<ClipAvailability> {
  const [health] = await tx.$queryRaw<{ state: ClipAvailability['state']; adapter_version: string | null }[]>`
    SELECT state,adapter_version FROM guide_transcription_worker_health WHERE id
      AND checked_at BETWEEN clock_timestamp()-INTERVAL '100 seconds' AND clock_timestamp()+INTERVAL '5 seconds'`;
  if (health?.state === 'ready' && health.adapter_version)
    return { state: 'ready', adapterVersion: health.adapter_version };
  return { state: health?.state === 'degraded' ? 'degraded' : 'awaiting_model_runtime', adapterVersion: null };
}

export async function guideClipRead(tx: Tx, conversationId: string, clipId?: string, lock = false) {
  const [clip] = await tx.$queryRaw<Clip[]>`SELECT ${clipColumns} FROM guide_transcriptions
    WHERE conversation_id=${conversationId} ${clipId ? Prisma.sql`AND id=${clipId}::uuid` : Prisma.empty}
    ORDER BY created_at DESC,id DESC LIMIT 1 ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  return clip ?? null;
}

export async function guideClipEnqueue(tx: Tx, uid: string, upload: GuideClipUpload, source: string | null,
  pcm: Buffer, digest: string, profile: ClipProfile) {
  const { conversationId, clipId } = upload;
  const prior = await guideClipRead(tx, conversationId, clipId);
  if (prior) {
    if (prior.audio_digest !== digest || prior.source_revision !== source)
      throw new ConflictException({ code: 'command_conflict', message: 'This recording request was already used.' });
    return { clip: guideClipView(prior), replayed: true };
  }
  const availability = await guideClipAvailability(tx);
  if (availability.state !== 'ready') throw new ServiceUnavailableException({
    code: availability.state, message: 'Voice clip transcription is unavailable.',
  });
  const [unresolved] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM guide_transcriptions
    WHERE conversation_id=${conversationId} AND status IN (${active}) LIMIT 1`;
  if (unresolved) throw busy();

  // The Guide service already holds the account lock. This lock only serializes admission to the shared queue.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(893452613)`;
  const [capacity] = await tx.$queryRaw<{ account_full: boolean; queue_full: boolean }[]>`SELECT
    (SELECT count(*) >= 2 FROM guide_transcriptions t JOIN guide_conversations g ON g.id=t.conversation_id
      WHERE t.status IN ('queued','running') AND g.uid=${uid}) AS account_full,
    (SELECT count(*) >= 40 FROM guide_transcriptions WHERE status IN ('queued','running')) AS queue_full`;
  if (capacity.account_full || capacity.queue_full) throw new ServiceUnavailableException({
    code: 'guide_clip_queue_busy', message: 'The transcription queue is busy. Try again shortly.',
  });
  const [created] = await tx.$queryRaw<Clip[]>`INSERT INTO guide_transcriptions
    (conversation_id,id,source_revision,adapter_version,consent,audio_digest,audio,model_profile)
    VALUES (${conversationId},${clipId}::uuid,${source},${availability.adapterVersion},${guideClipConsent},${digest},${pcm},${JSON.stringify(profile)}::jsonb)
    RETURNING ${clipColumns}`;
  return { clip: guideClipView(created), replayed: false };
}

export async function guideClipResolve(tx: Tx, conversationId: string, clipId: string, state: 'applied' | 'discarded') {
  const count = await tx.$executeRaw`UPDATE guide_transcriptions SET status=${state},audio=NULL,model_profile=NULL,
      transcript=NULL,lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp()
    WHERE conversation_id=${conversationId} AND id=${clipId}::uuid AND status IN (${active})`;
  if (count !== 1) throw new ConflictException({ code: 'guide_clip_changed', message: 'This recording changed. Reload the conversation.' });
}
