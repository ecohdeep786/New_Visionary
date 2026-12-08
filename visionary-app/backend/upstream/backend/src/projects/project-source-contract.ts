import { BadRequestException } from '@nestjs/common';
import { learningId } from '../learning/learning.contract';
import { contentDigest } from './project-lookups';
import { ProjectError } from './project-types';

export const maximumSourceFiles = 64;
export const maximumSourceBytes = 8192;
export const maximumSourceRevision = 2147483647;
const digestFormat = /^[a-f0-9]{64}$/;
const reservedName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/i;
const safeSegment = /^(?![.]{1,2}$)[a-z0-9_.-]{1,64}(?<![.])$/i;
const forbiddenText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Surrogate}]/u;
const invalid = () => new BadRequestException('Invalid project source request.');

export interface SourceFile {
  path: string;
  text: string;
}
export interface SourceSelection {
  start: number;
  end: number;
  scrollTop: number;
}
export type SourceAction = { operation: 'create' | 'write'; file: SourceFile; selection: SourceSelection }
  | { operation: 'select'; path: string; selection: SourceSelection }
  | { operation: 'remove'; path: string }
  | { operation: 'reset' | 'rebase' };
export type SourceCommand = SourceAction & { commandId: string; expectedHeadRevision: number; expectedDraftRevision: number };
export type SourcePin = { revision: number; digest: string };
export const startOfFile: SourceSelection = { start: 0, end: 0, scrollTop: 0 };

export const filePath = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 220) return false;
  const segments = value.split('/');
  return segments.length <= 12 && segments.every(part => safeSegment.test(part) && !reservedName.test(part));
};
const sourceText = (text: unknown): text is string => typeof text === 'string' &&
  text.length <= maximumSourceBytes && Buffer.byteLength(text) <= maximumSourceBytes && !forbiddenText.test(text);

function record(input: unknown, fields: string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || Object.keys(input).some(key => !fields.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

function integer(value: unknown, lower: number, upper: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < lower || value > upper) throw invalid();
  return value;
}

function selection(input: unknown, maximum: number): SourceSelection {
  const value = record(input, ['start', 'end', 'scrollTop']);
  const start = integer(value.start, 0, maximum);
  return { start, end: integer(value.end, start, maximum), scrollTop: integer(value.scrollTop, 0, 1000000) };
}

export function projectSourceCommand(input: unknown): SourceCommand {
  const base = ['version', 'commandId', 'expectedHeadRevision', 'expectedDraftRevision', 'operation'];
  const operation = (input as { operation?: unknown } | null)?.operation;
  const fields = operation === 'write' || operation === 'create' ? ['path', 'text', 'selection']
    : operation === 'select' ? ['path', 'selection'] : operation === 'remove' ? ['path'] : [];
  const value = record(input, [...base, ...fields]);
  if (value.version !== 1 || typeof value.commandId !== 'string' || !learningId.test(value.commandId)) throw invalid();
  const command = { commandId: value.commandId, expectedHeadRevision: integer(value.expectedHeadRevision, 0, maximumSourceRevision),
    expectedDraftRevision: integer(value.expectedDraftRevision, 0, maximumSourceRevision) };
  if (operation === 'reset' || operation === 'rebase') return { ...command, operation };
  if (!filePath(value.path)) throw invalid();
  if (operation === 'remove') return { ...command, operation, path: value.path };
  if (operation === 'select') return { ...command, operation, path: value.path, selection: selection(value.selection, maximumSourceBytes) };
  if ((operation !== 'write' && operation !== 'create') || !sourceText(value.text)) throw invalid();
  return { ...command, operation, file: { path: value.path, text: value.text }, selection: selection(value.selection, value.text.length) };
}

export function projectSourceQuery(input: Record<string, unknown>) {
  const { path, revision } = input;
  if (Object.keys(input).some(key => key !== 'path' && key !== 'revision') ||
      (path !== undefined && !filePath(path)) ||
      (revision !== undefined && (typeof revision !== 'string' || !/^[1-9]\d{0,9}$/.test(revision)))) throw invalid();
  return { path: (path as string | undefined) ?? null,
    revision: revision === undefined ? null : integer(Number(revision), 1, maximumSourceRevision) };
}

export function projectSourcePin(input: unknown): SourcePin {
  const value = record(input, ['revision', 'digest']);
  if (typeof value.digest !== 'string' || !digestFormat.test(value.digest)) throw invalid();
  return { revision: integer(value.revision, 1, maximumSourceRevision), digest: value.digest };
}

export function sourceManifest(files: SourceFile[]) {
  const entries = files.map(file => ({ path: file.path, size: Buffer.byteLength(file.text), digest: contentDigest(file.text) }));
  return { files, entries, digest: contentDigest(JSON.stringify(entries)) };
}

export type SourceManifest = ReturnType<typeof sourceManifest>;
export const emptySourceManifest = sourceManifest([]);

/** Validate the complete portable file tree, including directory prefixes. */
export function normalizeSources(input: unknown, stored = false): SourceManifest {
  const invalidTree = () => new ProjectError(stored ? 'integrity' : 'source_path_conflict');
  if (!Array.isArray(input)) throw invalidTree();
  if (input.length > maximumSourceFiles) throw new ProjectError(stored ? 'integrity' : 'source_file_limit');
  const files = new Map<string, SourceFile>(), directories = new Map<string, string>();
  for (const item of input) {
    if (!item || typeof item !== 'object' || !filePath(item.path) || !sourceText(item.text) ||
        Object.keys(item).length !== 2) throw invalidTree();
    const { path, text } = item as SourceFile;
    const key = path.toLowerCase();
    if (files.has(key) || directories.has(key)) throw invalidTree();
    const parts = path.split('/');
    for (let count = 1; count < parts.length; count++) {
      const directory = parts.slice(0, count).join('/');
      const folded = directory.toLowerCase();
      if (files.has(folded) || (directories.has(folded) && directory !== directories.get(folded))) throw invalidTree();
      directories.set(folded, directory);
    }
    files.set(key, { path, text });
  }
  return sourceManifest([...files.values()].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}
