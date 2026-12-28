import type { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { voicePacketBytes, voiceSampleRate, voiceModelContext, voiceTranscriptBytes, type VoiceModelContext } from '../voice/voice.contract';

export const guideClipConsent = 'guide-clip-v1';
export const guideClipMaxSeconds = 15;
export const guideClipMaxBytes = guideClipMaxSeconds * voiceSampleRate * 2;
export const guideClipMinBytes = voiceSampleRate / 5 * 2;
const adapterVersion = /^[a-zA-Z0-9_.-]{1,80}$/;
const invalid = () => new BadRequestException('Invalid voice clip request.');

export const guideClipsEnabled = (config: ConfigService) =>
  config.get('DATA_GUIDE_ENABLED') === 'true' && config.get('DATA_GUIDE_CLIPS_ENABLED') === 'true';

function exact(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) throw invalid();
  return input as Record<string, unknown>;
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !learningId.test(value)) throw invalid();
  return value;
}

export function guideClipUpload(input: unknown) {
  const { conversationId, clipId, consent, bytes } = exact(input, ['conversationId', 'clipId', 'consent', 'bytes']);
  if (consent !== guideClipConsent || typeof bytes !== 'string' || !/^[1-9]\d{3,5}$/.test(bytes)) throw invalid();
  const size = Number(bytes);
  if (size < guideClipMinBytes || size > guideClipMaxBytes || size % voicePacketBytes) throw invalid();
  return { conversationId: id(conversationId), clipId: id(clipId), size };
}

export function guideClipReview(input: unknown) {
  const { version, conversationId, commandId, expectedRevision, decision } = exact(input,
    ['version', 'conversationId', 'commandId', 'expectedRevision', 'decision']);
  if (version !== 1 || decision !== 'apply' && decision !== 'discard') throw invalid();
  if (decision === 'apply' ? typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 || expectedRevision >= 2147483647 : expectedRevision !== null) throw invalid();
  return { conversationId: id(conversationId), commandId: id(commandId), decision, expectedRevision: expectedRevision as number | null };
}

export type GuideClipUpload = ReturnType<typeof guideClipUpload>;
export type GuideClipReview = ReturnType<typeof guideClipReview>;
export type ClipAvailability = { state: 'ready'; adapterVersion: string } |
  { state: 'awaiting_model_runtime' | 'degraded'; adapterVersion: null };

export function guideClipCapability(input: unknown): ClipAvailability {
  const reply = exact(input, ['version', 'capability', 'state', 'adapterVersion']);
  if (reply.version !== 1 || reply.capability !== 'voice_clip') throw invalid();
  if (reply.state === 'ready' && typeof reply.adapterVersion === 'string' && adapterVersion.test(reply.adapterVersion))
    return { state: reply.state, adapterVersion: reply.adapterVersion };
  if ((reply.state === 'awaiting_model_runtime' || reply.state === 'degraded') && reply.adapterVersion === null)
    return { state: reply.state, adapterVersion: null };
  throw invalid();
}

export type ClipProfile = Pick<VoiceModelContext, 'category' | 'subcategory' | 'locale'>;

export function guideClipModelContext(actor: { uid: string; workspaceId: string }, conversationId: string,
  requestId: string, sourceRevision: string | null, profile: ClipProfile) {
  return voiceModelContext({ version: 1, requestId, ...actor, category: profile.category, subcategory: profile.subcategory,
    locale: profile.locale, sourceRevision, target: { kind: 'guide', id: conversationId },
    audio: { encoding: 'pcm_s16le', sampleRate: voiceSampleRate, channels: 1 }, retention: 'none' });
}

export function guideClipResult(input: unknown, context: VoiceModelContext, expectedVersion: string) {
  const reply = exact(input, ['version', 'requestId', 'uid', 'workspaceId', 'conversationId', 'sourceRevision', 'adapterVersion', 'transcript']);
  if (reply.version !== 1 || reply.requestId !== context.requestId || reply.uid !== context.uid ||
      reply.workspaceId !== context.workspaceId || reply.conversationId !== context.target.id ||
      reply.sourceRevision !== context.sourceRevision || reply.adapterVersion !== expectedVersion ||
      typeof reply.transcript !== 'string' || !reply.transcript.trim() || Buffer.byteLength(reply.transcript) > voiceTranscriptBytes ||
      /[\p{Cc}\p{Surrogate}]/u.test(reply.transcript)) throw invalid();
  return reply.transcript.trim();
}
