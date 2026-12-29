import { learningId } from '../learning/learning.contract';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';
import { tutorScene } from '../learning/tutor.contract';

const adapterVersion = /^[a-zA-Z0-9._-]{1,100}$/;
const sourceId = /^[a-zA-Z0-9:._~-]{1,600}$/;
const localeTag = /^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/;
const categories = ['student', 'teacher', 'parent', 'professional', 'organization'] as const;
const contextKinds = ['lesson', 'curriculum', 'classwork'] as const;
const invalid = () => new Error('Invalid Ask model contract.');

export type AskSource = { id: string; title: string; url: string };
type AskContext = { kind: typeof contextKinds[number]; id: string; title: string } |
  { kind: 'career'; id: string; title: string; category: string; skill: string; outcome: string };
export type AskInput = {
  version: 1;
  requestId: string;
  runId: string;
  uid: string;
  workspaceId: string;
  category: typeof categories[number];
  subcategory: string | null;
  locale: string;
  sourceRevision: string | null;
  context: AskContext | null;
  sources: AskSource[];
  history: { role: 'user' | 'guide'; text: string }[];
  question: string;
};

function exact(value: unknown, fields: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key))) throw invalid();
  return value as Record<string, unknown>;
}

function token(value: unknown, expression: RegExp) {
  if (typeof value !== 'string' || !expression.test(value)) throw invalid();
  return value;
}

function text(value: unknown, limit: number, allowEmpty = false) {
  if (typeof value !== 'string' || !allowEmpty && !value.trim() || Buffer.byteLength(value) > limit ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u.test(value)) throw invalid();
  return value;
}

function option<T extends string>(value: unknown, values: readonly T[]): T {
  if (typeof value !== 'string' || !values.includes(value as T)) throw invalid();
  return value as T;
}

function askContext(value: unknown): AskContext | null {
  if (value === null) return null;
  if (value && typeof value === 'object' && (value as { kind?: unknown }).kind === 'career') {
    const goal = exact(value, ['kind', 'id', 'title', 'category', 'skill', 'outcome']);
    return { kind: 'career', id: token(goal.id, learningId), title: text(goal.title, 180),
      category: text(goal.category, 100), skill: text(goal.skill, 160), outcome: text(goal.outcome, 6000, true) };
  }
  const context = exact(value, ['kind', 'id', 'title']);
  return { kind: option(context.kind, contextKinds), id: token(context.id, sourceId), title: text(context.title, 600) };
}

export function askInput(value: unknown): AskInput {
  const data = exact(value, ['version', 'requestId', 'runId', 'uid', 'workspaceId', 'category', 'subcategory', 'locale',
    'sourceRevision', 'context', 'sources', 'history', 'question']);
  if (data.version !== 1 || !Array.isArray(data.sources) || data.sources.length > 4 ||
      !Array.isArray(data.history) || data.history.length > 8) throw invalid();
  const sourceRevision = data.sourceRevision === null ? null : token(data.sourceRevision, sourceId);
  const context = askContext(data.context);
  const category = option(data.category, categories);
  if ((context === null) !== (sourceRevision === null) || !context && data.sources.length > 0) throw invalid();
  if (context?.kind === 'career' &&
      ((category !== 'professional' && category !== 'teacher') ||
        !/^[a-f0-9]{64}$/.test(sourceRevision ?? '') || data.sources.length)) throw invalid();
  const sources = data.sources.map(value => {
    const item = exact(value, ['id', 'title', 'url']);
    let url: URL;
    try { url = new URL(text(item.url, 2048)); } catch { throw invalid(); }
    if (url.protocol !== 'https:' || url.username || url.password || url.href !== item.url) throw invalid();
    return { id: token(item.id, sourceId), title: text(item.title, 300), url: url.href };
  });
  if (new Set(sources.map(source => source.id)).size !== sources.length) throw invalid();
  const request: AskInput = { version: 1, requestId: token(data.requestId, learningId), runId: token(data.runId, learningId),
    uid: token(data.uid, /^[^/\s\x00-\x1f\x7f]{1,128}$/), workspaceId: token(data.workspaceId, resumeWorkspaceId),
    category, subcategory: data.subcategory === null ? null : text(data.subcategory, 120),
    locale: token(data.locale, localeTag), sourceRevision,
    context,
    sources, history: data.history.map(value => {
      const turn = exact(value, ['role', 'text']);
      return { role: option(turn.role, ['user', 'guide'] as const), text: text(turn.text, 4000) };
    }), question: text(data.question, 12000) };
  if (Buffer.byteLength(JSON.stringify(request)) > 48000) throw invalid();
  return request;
}

export function modelCapability(value: unknown, requested: 'ask' | 'tutor' | 'practice' | 'voice' | 'build') {
  const data = exact(value, ['version', 'capabilities']);
  if (data.version !== 1 || !Array.isArray(data.capabilities) || data.capabilities.length < 1 || data.capabilities.length > 5) throw invalid();
  const seen = new Set<string>();
  let available: string | null = null;
  for (const value of data.capabilities) {
    const item = exact(value, ['capability', 'state', 'adapterVersion']);
    const capability = option(item.capability, ['ask', 'tutor', 'voice', 'practice', 'build'] as const);
    const state = option(item.state, ['ready', 'awaiting_model_runtime', 'degraded'] as const);
    if (seen.has(capability)) throw invalid();
    seen.add(capability);
    const version = state === 'ready' ? token(item.adapterVersion, adapterVersion) : null;
    if (state !== 'ready' && item.adapterVersion !== null) throw invalid();
    if (capability === requested) available = version;
  }
  return available;
}

export const askCapability = (value: unknown) => modelCapability(value, 'ask');

function cardAttachment(value: unknown) {
  const kind = (value as { kind?: unknown } | null)?.kind;
  if (kind === 'equation') {
    const data = exact(value, ['kind', 'text']);
    return { kind: 'equation' as const, text: text(data.text, 1200) };
  }
  if (kind === 'code') {
    const data = exact(value, ['kind', 'language', 'text']);
    return { kind: 'code' as const, language: token(data.language, /^[a-zA-Z0-9+#.-]{1,30}$/), text: text(data.text, 2400) };
  }
  if (kind === 'scene') {
    const data = exact(value, ['kind', 'scene']);
    try { return { kind: 'scene' as const, scene: tutorScene(data.scene) }; }
    catch { throw invalid(); }
  }
  throw invalid();
}

export function askCard(value: unknown) {
  const hasAttachment = Boolean(value && typeof value === 'object' && Object.hasOwn(value, 'attachment'));
  const card = exact(value, ['title', 'text', ...(hasAttachment ? ['attachment'] : [])]);
  return { title: text(card.title, 240), text: text(card.text, 2200),
    ...(hasAttachment && { attachment: cardAttachment(card.attachment) }) };
}

export function askResult(value: unknown, input: AskInput, expectedAdapter: string) {
  const data = exact(value, ['version', 'runId', 'requestId', 'adapterVersion', 'sourceRevision', 'outcome', 'cards', 'citations']);
  if (data.version !== 1 || data.runId !== input.runId || data.requestId !== input.requestId ||
      data.adapterVersion !== expectedAdapter || data.sourceRevision !== input.sourceRevision ||
      !Array.isArray(data.cards) || data.cards.length > 6 || !Array.isArray(data.citations) || data.citations.length > 4) throw invalid();
  const outcome = option(data.outcome, ['answered', 'abstained'] as const);
  if (outcome === 'abstained' ? data.cards.length !== 0 || data.citations.length !== 0 : data.cards.length === 0) throw invalid();
  const cards = data.cards.map(askCard);
  if (cards.filter(card => card.attachment?.kind === 'scene').length > 1 ||
      cards.some(card => card.attachment) && Buffer.byteLength(JSON.stringify(cards)) > 13_500) throw invalid();
  const sources = data.citations.map(id => {
    const source = input.sources.find(item => item.id === id);
    if (!source) throw invalid();
    return source;
  });
  if (new Set(sources.map(source => source.id)).size !== sources.length ||
      outcome === 'answered' && input.sources.length > 0 && sources.length === 0) throw invalid();
  const answer = cards.map(({ title, text, attachment }) => {
    const detail = attachment?.kind === 'scene' ? attachment.scene.description : attachment?.text;
    return [title, text, detail].filter(Boolean).join('\n');
  }).join('\n\n');
  if (Buffer.byteLength(answer) > 12000 || Buffer.byteLength(JSON.stringify(sources)) > 3500) throw invalid();
  return { outcome, cards, sources, answer };
}
