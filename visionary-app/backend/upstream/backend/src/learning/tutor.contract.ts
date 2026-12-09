import { BadRequestException } from '@nestjs/common';
import { learningId } from './learning.contract';
import { resumeSteps, resumeWorkspaceId } from './learning-resume.contract';
import { isPublishedLessonPin, type PublishedLessonPin } from './published-lesson.source';

const invalid = () => new Error('Invalid tutor contract.');
export const tutorVersion = /^[A-Za-z0-9._-]{1,100}$/;
const sourceVersion = /^[a-f0-9]{64}$/;
const accountId = /^[A-Za-z0-9_-]{1,128}$/;
const sceneId = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const language = /^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/;
const languageControl = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u;
export const tutorTracks = ['explanation', 'doubt'] as const;
export type TutorTrackKind = typeof tutorTracks[number];
export const tutorRunStates = ['queued', 'running', 'ready', 'failed'] as const;

function record(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) throw invalid();
  return value as Record<string, unknown>;
}
function list(value: unknown, min: number, max: number) {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw invalid();
  return value;
}
function selection<T>(value: unknown, values: readonly T[]): T {
  if (!values.includes(value as T)) throw invalid();
  return value as T;
}
function number(value: unknown, min: number, max: number, integral = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max ||
      integral && !Number.isSafeInteger(value)) throw invalid();
  return value;
}
function reference(value: unknown, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value)) throw invalid();
  return value;
}
function text(value: unknown, limit: number, allowBlank = false) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > limit || languageControl.test(value) ||
      (!allowBlank && !value.trim())) throw invalid();
  return value;
}

function camera(value: unknown) {
  const { yaw, pitch, zoom } = record(value, ['yaw', 'pitch', 'zoom']);
  return { yaw: number(yaw, 0, 360, true), pitch: number(pitch, -75, 75, true), zoom: number(zoom, 60, 180, true) };
}

export function tutorCursor(value: unknown) {
  const data = record(value, ['step', 'mode', 'camera', 'hotspot']);
  return { step: number(data.step, 0, 5, true), mode: selection(data.mode, ['model', 'text'] as const),
    camera: data.camera === null ? null : camera(data.camera),
    hotspot: data.hotspot === null ? null : reference(data.hotspot, sceneId) };
}
export type TutorCursor = ReturnType<typeof tutorCursor>;
export const firstTutorCursor: TutorCursor = { step: 0, mode: 'model', camera: null, hotspot: null };

function vector(value: unknown, min: number, max: number): [number, number, number] {
  const [x, y, z] = list(value, 3, 3);
  return [number(x, min, max), number(y, min, max), number(z, min, max)];
}
export function tutorScene(value: unknown) {
  const data = record(value, ['description', 'nodes', 'hotspots', 'camera']);
  const nodes = list(data.nodes, 1, 16).map(value => {
    const node = record(value, ['id', 'shape', 'center', 'size', 'color']);
    return { id: reference(node.id, sceneId), shape: selection(node.shape, ['box', 'sphere', 'cylinder', 'cone'] as const),
      center: vector(node.center, -12, 12), size: vector(node.size, 0.15, 12),
      color: selection(node.color, ['blue', 'green', 'orange', 'violet', 'rose', 'gray'] as const) };
  });
  const ids = new Set(nodes.map(node => node.id));
  if (ids.size !== nodes.length) throw invalid();
  const hotspots = list(data.hotspots, 0, 12).map(value => {
    const spot = record(value, ['id', 'nodeId', 'label', 'text']);
    const nodeId = reference(spot.nodeId, sceneId);
    if (!ids.has(nodeId)) throw invalid();
    return { id: reference(spot.id, sceneId), nodeId, label: text(spot.label, 120), text: text(spot.text, 480) };
  });
  if (new Set(hotspots.map(spot => spot.id)).size !== hotspots.length) throw invalid();
  return { description: text(data.description, 700), nodes, hotspots, camera: camera(data.camera) };
}

export function tutorSequence(value: unknown) {
  const data = record(value, ['locale', 'steps']);
  const steps = list(data.steps, 1, 6).map(value => {
    const step = record(value, ['title', 'text', 'scene']);
    return { title: text(step.title, 180), text: text(step.text, 1400), scene: step.scene === null ? null : tutorScene(step.scene) };
  });
  const sequence = { locale: reference(data.locale, language), steps };
  if (Buffer.byteLength(JSON.stringify(sequence)) > 36_000) throw invalid();
  return sequence;
}
export type TutorSequence = ReturnType<typeof tutorSequence>;

export function tutorInput(value: unknown) {
  const data = record(value, ['version', 'requestId', 'uid', 'workspaceId', 'sessionId', 'sourceRevision',
    'category', 'subcategory', 'locale', 'kind', 'position', 'question', 'topic']);
  const topic = record(data.topic, ['title', 'trail', 'concepts', 'reference', 'explanation']);
  const source = record(topic.reference, ['provider', 'url', 'version']);
  const url = reference(source.url, /^https:\/\//);
  const official = new URL(text(url, 2048));
  if (data.version !== 1 || official.username || official.password || official.href !== source.url) throw invalid();
  const kind = selection(data.kind, tutorTracks);
  const position = record(data.position, ['stage', 'stepTitle', 'stepText']);
  const input = { version: 1 as const, requestId: reference(data.requestId, learningId),
    uid: reference(data.uid, accountId), workspaceId: reference(data.workspaceId, resumeWorkspaceId),
    sessionId: reference(data.sessionId, learningId), sourceRevision: reference(data.sourceRevision, sourceVersion),
    category: selection(data.category, ['student', 'teacher', 'professional'] as const),
    subcategory: data.subcategory === null ? null : text(data.subcategory, 120),
    locale: reference(data.locale, language), kind,
    position: { stage: selection(position.stage, resumeSteps), stepTitle: text(position.stepTitle, 180, true),
      stepText: text(position.stepText, 1400, true) },
    question: kind === 'doubt' ? text(data.question, 2000) : null,
    topic: { title: text(topic.title, 400), trail: list(topic.trail, 3, 3).map(value => text(value, 450)),
      concepts: list(topic.concepts, 0, 12).map(value => text(value, 450)),
      reference: { provider: text(source.provider, 220), url: official.href, version: text(source.version, 280) },
      explanation: list(topic.explanation, 0, 8).map(value => text(value, 4000)) },
  };
  if (kind === 'explanation' && data.question !== null || Buffer.byteLength(JSON.stringify(input)) > 38_000) throw invalid();
  return input;
}
export type TutorInput = ReturnType<typeof tutorInput>;

export function tutorResult(value: unknown, input: TutorInput, adapterVersion: string) {
  const data = record(value, ['version', 'requestId', 'adapterVersion', 'sourceRevision', 'outcome', 'sequence']);
  if (data.version !== 1 || data.requestId !== input.requestId || data.sourceRevision !== input.sourceRevision ||
      data.adapterVersion !== adapterVersion) throw invalid();
  const outcome = selection(data.outcome, ['answered', 'abstained'] as const);
  if (outcome === 'abstained' && data.sequence === null) return null;
  if (outcome !== 'answered') throw invalid();
  const sequence = tutorSequence(data.sequence);
  if (sequence.locale !== input.locale || input.kind === 'explanation' && !sequence.steps.some(step => step.scene)) throw invalid();
  return sequence;
}

export type TutorAction =
  | { kind: 'start' }
  | { kind: 'draft'; question: string }
  | { kind: 'ask' }
  | { kind: 'return' }
  | { kind: 'position'; track: TutorTrackKind; cursor: TutorCursor };

export function tutorCommand(value: unknown, endpoint: 'step-stream' | 'doubt' | 'tutor/position') {
  try {
    const body = record(value, ['version', 'commandId', 'workspaceId', 'sourceVersion', 'expectedRevision',
      'expectedPositionRevision', 'expectedTeachingRevision', 'action']);
    const action = body.action as { kind?: unknown } | null;
    if (body.version !== 1) throw invalid();
    const kind = endpoint === 'step-stream' ? selection(action?.kind, ['start'] as const)
      : endpoint === 'tutor/position' ? selection(action?.kind, ['position'] as const)
        : selection(action?.kind, ['draft', 'ask', 'return'] as const);
    let change: TutorAction;
    if (kind === 'draft') {
      const { question } = record(action, ['kind', 'question']);
      change = { kind, question: text(question, 2000, true) };
    } else if (kind === 'position') {
      const { track, cursor: view } = record(action, ['kind', 'track', 'cursor']);
      change = { kind, track: selection(track, tutorTracks), cursor: tutorCursor(view) };
    } else {
      record(action, ['kind']);
      change = { kind };
    }
    return { commandId: reference(body.commandId, learningId), workspaceId: reference(body.workspaceId, resumeWorkspaceId),
      sourceVersion: reference(body.sourceVersion, sourceVersion), expectedRevision: number(body.expectedRevision, 0, 1_000_000_000, true),
      expectedPositionRevision: number(body.expectedPositionRevision, 0, 1_000_000_000, true),
      expectedTeachingRevision: number(body.expectedTeachingRevision, 0, 1_000_000_000, true), action: change };
  } catch {
    throw new BadRequestException('Use the current saved lesson and a valid tutor action.');
  }
}

export function tutorJobInput(value: unknown) {
  const data = record(value, ['pin', 'input']);
  if (!isPublishedLessonPin(data.pin)) throw invalid();
  const input = tutorInput(data.input);
  if (data.pin.digest !== input.sourceRevision || data.pin.title !== input.topic.title) throw invalid();
  return { input, pin: data.pin as PublishedLessonPin };
}
