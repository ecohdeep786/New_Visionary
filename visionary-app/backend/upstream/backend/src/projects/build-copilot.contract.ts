import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { learningId } from '../learning/learning.contract';
import { contentDigest } from './project-lookups';
import { filePath, maximumSourceBytes, maximumSourceRevision, normalizeSources, type SourceManifest } from './project-source-contract';

export const copilotPromptBytes = 4000;
export const copilotModelBytes = 132_000;
const changeLimit = 8;
const proposalLimit = 165_000;
const digestPattern = /^[a-f0-9]{64}$/;
const projectPattern = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const control = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u;
const fail = () => new BadRequestException('Invalid Copilot request.');

export function buildCopilotEnabled(config: ConfigService) {
  return config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true' && config.get('DATA_PROJECT_SOURCE_EDITOR_ENABLED') === 'true' &&
    config.get('DATA_BUILD_COPILOT_ENABLED') === 'true';
}

function record(value: unknown, expected: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== expected.length || expected.some(field => !Object.hasOwn(value, field))) throw fail();
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number, allowBlank = false): string {
  if (typeof value !== 'string' || Buffer.byteLength(value) > limit || (!allowBlank && !value.trim()) || control.test(value)) throw fail();
  return value;
}

function checked(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw fail();
  return value;
}

function revision(value: unknown, min = 0) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > maximumSourceRevision) throw fail();
  return value;
}

export const copilotRunId = (value: unknown) => checked(value, learningId);

export function copilotPromptCommand(input: unknown) {
  const value = record(input, ['version', 'commandId', 'expectedRevision', 'prompt']);
  if (value.version !== 1) throw fail();
  return { commandId: copilotRunId(value.commandId), expectedRevision: revision(value.expectedRevision), prompt: text(value.prompt, copilotPromptBytes, true) };
}

export function copilotStartCommand(input: unknown) {
  const value = record(input, ['version', 'runId', 'promptRevision', 'prompt', 'projectRevision', 'manifestDigest']);
  if (value.version !== 1) throw fail();
  return { runId: copilotRunId(value.runId), promptRevision: revision(value.promptRevision, 1),
    prompt: text(value.prompt, copilotPromptBytes), projectRevision: revision(value.projectRevision),
    manifestDigest: checked(value.manifestDigest, digestPattern) };
}

export function copilotRejectCommand(input: unknown) {
  const value = record(input, ['version', 'proposalDigest']);
  if (value.version !== 1) throw fail();
  return { proposalDigest: checked(value.proposalDigest, digestPattern) };
}

export function copilotApplyCommand(input: unknown) {
  const value = record(input, ['version', 'commandId', 'proposalDigest', 'expectedDraftRevision']);
  if (value.version !== 1) throw fail();
  return { commandId: copilotRunId(value.commandId), proposalDigest: checked(value.proposalDigest, digestPattern),
    expectedDraftRevision: revision(value.expectedDraftRevision) };
}

export function copilotReadQuery(input: Record<string, unknown>) {
  if (Object.keys(input).length === 0) return null;
  const { after } = record(input, ['after']);
  return revision(Number(checked(after, /^[1-9][0-9]{0,9}$/)), 1);
}

export function copilotSelection(input: Record<string, unknown>) {
  if (Object.keys(input).length === 0) return null;
  return copilotRunId(record(input, ['run']).run);
}

export function buildModelInput(input: unknown) {
  const value = record(input, ['version', 'requestId', 'uid', 'workspaceId', 'category', 'subcategory', 'locale',
    'projectId', 'projectRevision', 'sourceRevision', 'prompt', 'files']);
  if (value.version !== 1) throw fail();
  const manifest = normalizeSources(value.files, true);
  if (manifest.digest !== value.sourceRevision || Buffer.byteLength(JSON.stringify(value)) > 1_300_000) throw fail();
  return {
    version: 1 as const, requestId: copilotRunId(value.requestId), uid: checked(value.uid, /^[a-zA-Z0-9:_-]{1,128}$/),
    workspaceId: checked(value.workspaceId, /^[a-zA-Z0-9_:~-]{1,160}$/),
    category: checked(value.category, /^(student|teacher|professional|parent|organization)$/),
    subcategory: value.subcategory === null ? null : text(value.subcategory, 240),
    locale: checked(value.locale, /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i),
    projectId: checked(value.projectId, projectPattern), projectRevision: revision(value.projectRevision),
    sourceRevision: manifest.digest, prompt: text(value.prompt, copilotPromptBytes), files: manifest.files,
  };
}

export type BuildModelInput = ReturnType<typeof buildModelInput>;

function plan(input: unknown) {
  const value = record(input, ['summary', 'steps']);
  if (!Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > 8) throw fail();
  return { summary: text(value.summary, 800), steps: value.steps.map(step => {
    const item = record(step, ['title', 'detail']);
    return { title: text(item.title, 180), detail: text(item.detail, 1000) };
  }) };
}

type FileChange = { path: string; before: string | null; after: string | null };
export type BuildPatchProposal = { plan: ReturnType<typeof plan>; changes: FileChange[] };

function fileChange(input: unknown): FileChange {
  const value = record(input, ['path', 'before', 'after']);
  if (!filePath(value.path) || value.before === value.after) throw fail();
  return { path: value.path, before: value.before === null ? null : text(value.before, maximumSourceBytes, true),
    after: value.after === null ? null : text(value.after, maximumSourceBytes, true) };
}

export function buildProposal(input: unknown): BuildPatchProposal {
  const value = record(input, ['plan', 'changes']);
  if (!Array.isArray(value.changes) || value.changes.length > changeLimit) throw fail();
  const proposal = { plan: plan(value.plan), changes: value.changes.map(fileChange) };
  if (new Set(proposal.changes.map(change => change.path.toLowerCase())).size !== proposal.changes.length ||
      Buffer.byteLength(JSON.stringify(proposal)) > proposalLimit) throw fail();
  return proposal;
}

export function patchedSource(manifest: SourceManifest, proposal: BuildPatchProposal) {
  const files = new Map(manifest.files.map(file => [file.path, file]));
  for (const { path, before, after } of proposal.changes) {
    if ((files.get(path)?.text ?? null) !== before) throw fail();
    if (after === null) files.delete(path);
    else files.set(path, { path, text: after });
  }
  return normalizeSources([...files.values()]);
}

export function proposalDigest(proposal: BuildPatchProposal) {
  return contentDigest(JSON.stringify(proposal));
}

export function buildModelFrame(input: unknown, request: BuildModelInput, adapterVersion: string) {
  const type = (input as { type?: unknown } | null)?.type;
  const extra = type === 'plan' ? ['plan'] : type === 'change' ? ['path', 'beforeDigest', 'text'] : [];
  const value = record(input, ['version', 'type', 'requestId', 'sourceRevision', 'adapterVersion', ...extra]);
  if (value.version !== 1 || value.requestId !== request.requestId || value.sourceRevision !== request.sourceRevision ||
      value.adapterVersion !== adapterVersion) throw fail();
  if (type === 'plan') return { type, plan: plan(value.plan) } as const;
  if (type === 'done') return { type } as const;
  if (type !== 'change' || !filePath(value.path)) throw fail();
  const before = request.files.find(file => file.path === value.path)?.text ?? null;
  if (value.beforeDigest !== (before === null ? null : contentDigest(before))) throw fail();
  return { type, change: fileChange({ path: value.path, before, after: value.text }) } as const;
}
