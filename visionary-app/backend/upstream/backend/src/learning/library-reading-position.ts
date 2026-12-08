import { BadRequestException, ConflictException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { libraryQuery, readLibrary } from './library-read';
import type { LibrarySourceOwners } from '../publication/sql-publication-authority';
import { learningId } from './learning.contract';

type Scope = { uid: string; workspaceId: string; locale: string };
type Position = { node: string; edition: string; readingAfter: string | null; passageId: string; line: number; fraction: number };
type Save = { commandId: string; expectedRevision: number; position: Position };
type Tx = Prisma.TransactionClient;
type State = { revision: number; position: Position | null; status: 'empty' | 'saved' | 'unavailable'; title?: string };
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest = /^[a-f0-9]{64}$/;
const invalid = () => new BadRequestException('Choose a valid library reading position.');
const integer = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;

function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== allowed.length || !allowed.every(key => Object.prototype.hasOwnProperty.call(value, key))) throw invalid();
  return value as Record<string, unknown>;
}

function positionInput(input: unknown): Position {
  const value = fields(input, ['node', 'edition', 'readingAfter', 'passageId', 'line', 'fraction']);
  if (typeof value.node !== 'string' || !/^[A-Za-z0-9_:.~-]{1,180}$/.test(value.node) ||
      typeof value.edition !== 'string' || !digest.test(value.edition) ||
      value.readingAfter !== null && (typeof value.readingAfter !== 'string' || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(value.readingAfter)) ||
      typeof value.passageId !== 'string' || !digest.test(value.passageId) ||
      !integer(value.line, 65_535) || !integer(value.fraction, 10_000)) throw invalid();
  return { node: value.node, edition: value.edition, readingAfter: value.readingAfter as string | null,
    passageId: value.passageId, line: value.line, fraction: value.fraction };
}

export function readingPositionScope(input: unknown) {
  const { workspaceId, locale } = fields(input, ['workspaceId', 'locale']);
  const scope = libraryQuery({ workspaceId, locale });
  return { workspaceId: scope.workspaceId, locale: scope.locale };
}

export function readingPositionSave(input: unknown) {
  const value = fields(input, ['version', 'workspaceId', 'locale', 'commandId', 'expectedRevision', 'position']);
  if (value.version !== 1 || typeof value.commandId !== 'string' || !learningId.test(value.commandId) ||
      !integer(value.expectedRevision, 2_147_483_646)) throw invalid();
  return { ...readingPositionScope({ workspaceId: value.workspaceId, locale: value.locale }),
    commandId: value.commandId, expectedRevision: value.expectedRevision, position: positionInput(value.position) };
}

async function currentPositionRecord(tx: Tx, scope: Scope) {
  const [position] = await tx.$queryRaw<{ revision: number; position: unknown }[]>`
    SELECT revision, position FROM library_reading_positions
      WHERE uid=${scope.uid} AND workspace_id=${scope.workspaceId} AND locale=${scope.locale}`;
  return position;
}

async function verifiedPassage(tx: Tx, scope: Scope, role: string, position: Position, owners?: LibrarySourceOwners) {
  const page = await readLibrary(tx, scope.uid, role, libraryQuery({ workspaceId: scope.workspaceId, locale: scope.locale,
    node: position.node, edition: position.edition, ...(position.readingAfter ? { readingAfter: position.readingAfter } : {}) }), owners);
  const passage = page.reading?.passage;
  if (passage?.id !== position.passageId) throw new NotFoundException('This reading position is unavailable.');
  if (position.line > passage.text.split(/\r\n?|\n/).length) throw invalid();
  return passage;
}

export async function readReadingPosition(tx: Tx, scope: Scope, role: string, owners?: LibrarySourceOwners): Promise<State> {
  const record = await currentPositionRecord(tx, scope);
  if (!record) return { revision: 0, position: null, status: 'empty' };
  let position: Position;
  try { position = positionInput(record.position); }
  catch { throw new ServiceUnavailableException('Your saved reading position could not be checked.'); }
  try {
    const passage = await verifiedPassage(tx, scope, role, position, owners);
    return { revision: record.revision, position, status: 'saved', title: passage.title };
  } catch (error) {
    if (!(error instanceof HttpException) || ![400, 403, 404, 410, 412].includes(error.getStatus())) throw error;
    return { revision: record.revision, position: null, status: 'unavailable' };
  }
}

export async function saveReadingPosition(tx: Tx, scope: Scope, role: string, command: Save, owners?: LibrarySourceOwners) {
  const payloadDigest = hash(command);
  const passage = await verifiedPassage(tx, scope, role, command.position, owners);
  const [prior] = await tx.$queryRaw<{ uid: string; workspace_id: string; locale: string; digest: string; revision: number }[]>`
    SELECT uid, workspace_id, locale, digest, revision FROM library_reading_commands WHERE command_id=${command.commandId}`;
  if (prior) {
    if (prior.uid !== scope.uid || prior.workspace_id !== scope.workspaceId || prior.locale !== scope.locale ||
        prior.digest !== payloadDigest || prior.revision !== command.expectedRevision + 1) {
      throw new ConflictException('This reading save already has different content.');
    }
    return { revision: prior.revision, position: command.position, status: 'saved', title: passage.title, replayed: true };
  }
  const current = await currentPositionRecord(tx, scope);
  if ((current?.revision ?? 0) !== command.expectedRevision) throw new ConflictException('Your reading position changed on another device.');
  const revision = command.expectedRevision + 1;
  const changed = await tx.$executeRaw`
    INSERT INTO library_reading_positions(uid,workspace_id,locale,revision,position)
      VALUES(${scope.uid},${scope.workspaceId},${scope.locale},${revision},${JSON.stringify(command.position)}::jsonb)
    ON CONFLICT (uid,workspace_id,locale) DO UPDATE SET revision=excluded.revision,position=excluded.position,updated_at=now()
      WHERE library_reading_positions.revision=${command.expectedRevision}`;
  if (changed !== 1) throw new ConflictException('Your reading position changed on another device.');
  await tx.$executeRaw`INSERT INTO library_reading_commands(command_id,uid,workspace_id,locale,digest,revision)
    VALUES(${command.commandId},${scope.uid},${scope.workspaceId},${scope.locale},${payloadDigest},${revision})`;
  return { revision, position: command.position, status: 'saved', title: passage.title, replayed: false };
}

export function readingPositionTransactionConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError &&
    (['P2002', 'P2034'].includes(error.code) || error.code === 'P2010' &&
      ['40001', '23505'].includes(String(error.meta?.code)));
}
