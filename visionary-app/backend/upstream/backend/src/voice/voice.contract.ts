import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';

export const voiceProtocol = 'visionary.voice.v1';
export const voiceModelProtocol = 'visionary.voice-model.v1';
export const voicePolicy = 'foreground-voice-v1';
export const voiceModes = ['text', 'hands_free', 'push_to_talk', 'paused'] as const;
export type VoiceMode = typeof voiceModes[number];
export const voiceSampleRate = 16_000;
export const voicePacketBytes = 640;
export const voiceReplyBytes = 6400;
export const voiceReplySegments = 21;
export const voiceTranscriptBytes = 2000;
export const voiceConnectionMs = 240_000;

export type VoiceTarget = { sessionId: string; kind: 'guide' | 'lesson'; id: string };
export type VoiceActor = { uid: string; workspaceId: string };
export type VoiceDevice = { uid: string; sessionId: string };
export type VoiceModeCommand = ReturnType<typeof voiceModeCommand>;

const invalid = () => new BadRequestException('Choose a valid live voice action.');
const safeText = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' && Boolean(value.trim()) && Buffer.byteLength(value) <= maximum &&
  !/[\u0000-\u001f\u007f\p{Surrogate}]/u.test(value);

function exact(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) throw invalid();
  return value as Record<string, unknown>;
}

export function voiceWorkspace(value: string) {
  if (!resumeWorkspaceId.test(value)) throw invalid();
  return value;
}

export function voiceTarget(value: string): VoiceTarget {
  const [kind, ...segments] = value.split('-');
  const id = segments.join('-');
  if ((kind !== 'guide' && kind !== 'lesson') || !learningId.test(id)) throw invalid();
  return { sessionId: value, kind, id };
}

export function voiceModeCommand(input: unknown) {
  const { version, commandId, expectedRevision, mode, consent } = exact(input, ['version', 'commandId', 'expectedRevision', 'mode', 'consent']);
  if (version !== 1 || typeof commandId !== 'string' || !learningId.test(commandId) || typeof expectedRevision !== 'number' ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= 1_000_000_000 ||
      !voiceModes.includes(mode as VoiceMode) || consent !== null && consent !== voicePolicy ||
      (mode === 'paused' || mode === 'text') && consent !== null) throw invalid();
  return { commandId, expectedRevision, mode: mode as VoiceMode, consent };
}

export function voiceConnectCommand(input: unknown) {
  const { version } = exact(input, ['version']);
  if (version !== 1) throw invalid();
}

export function voiceControls(input: unknown) {
  if (!input || typeof input !== 'object') throw invalid();
  const value = input as Record<string, unknown>;
  if (value.kind === 'talk') {
    const { active } = exact(input, ['kind', 'active']);
    if (typeof active !== 'boolean') throw invalid();
    return { kind: 'talk' as const, active };
  }
  if (value.kind === 'ack') {
    const { id, segment } = exact(input, ['kind', 'id', 'segment']);
    if (typeof id !== 'string' || !learningId.test(id) || typeof segment !== 'number' ||
        !Number.isInteger(segment) || segment < 0 || segment >= voiceReplySegments) throw invalid();
    return { kind: 'ack' as const, id, segment };
  }
  const { kind } = exact(input, ['kind']);
  if (kind !== 'interrupt' && kind !== 'retry') throw invalid();
  return { kind };
}

export type VoiceModelContext = {
  version: 1;
  requestId: string;
  uid: string;
  workspaceId: string;
  category: string;
  subcategory: string | null;
  locale: string;
  sourceRevision: string | null;
  target: { kind: VoiceTarget['kind']; id: string };
  audio: { encoding: 'pcm_s16le'; sampleRate: typeof voiceSampleRate; channels: 1 };
  retention: 'none';
};

export function voiceModelContext(value: VoiceModelContext) {
  if (value.version !== 1 || !learningId.test(value.requestId) || !learningId.test(value.target.id) ||
      !resumeWorkspaceId.test(value.workspaceId) || !/^[a-zA-Z0-9:_-]{1,128}$/.test(value.uid) ||
      !['student', 'teacher', 'professional', 'parent', 'organization'].includes(value.category) ||
      value.subcategory !== null && !safeText(value.subcategory, 180) ||
      typeof value.locale !== 'string' || !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(value.locale) ||
      value.sourceRevision !== null && !safeText(value.sourceRevision, 256)) throw invalid();
  return value;
}

export function voiceModelReady(value: unknown, input: VoiceModelContext, adapterVersion: string) {
  const reply = exact(value, ['kind', 'version', 'requestId', 'sourceRevision', 'adapterVersion']);
  if (reply.kind !== 'ready' || reply.version !== 1 || reply.requestId !== input.requestId ||
      reply.sourceRevision !== input.sourceRevision || reply.adapterVersion !== adapterVersion) throw invalid();
}

export function voiceModelEvent(value: unknown) {
  if (!value || typeof value !== 'object') throw invalid();
  const { kind } = value as Record<string, unknown>;
  if (kind === 'speech_started') {
    exact(value, ['kind']);
    return { kind } as const;
  }
  if (kind === 'transcript') {
    const { text } = exact(value, ['kind', 'text']);
    if (!safeText(text, voiceTranscriptBytes)) throw invalid();
    return { kind, text: text.trim() } as const;
  }
  if (kind === 'audio' || kind === 'audio_end') {
    const { id, segment, pcm } = exact(value, kind === 'audio' ? ['kind', 'id', 'segment', 'pcm'] : ['kind', 'id', 'segment']);
    if (typeof id !== 'string' || !learningId.test(id) || typeof segment !== 'number' || !Number.isInteger(segment) ||
        segment < 0 || segment >= voiceReplySegments) throw invalid();
    if (kind === 'audio_end') return { kind, id, segment } as const;
    if (typeof pcm !== 'string' || pcm.length > Math.ceil(voiceReplyBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(pcm)) throw invalid();
    const bytes = Buffer.from(pcm, 'base64');
    if (bytes.length === 0 || bytes.length > voiceReplyBytes || bytes.length % 2 !== 0 || bytes.toString('base64') !== pcm) throw invalid();
    return { kind, id, segment, pcm } as const;
  }
  throw invalid();
}
