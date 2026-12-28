import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';

type DraftValue = { name: string; baseRevision: number };
type Payload = { draft: DraftValue | null } | { apply: true };
export type DisplayNameDraft = {
  revision: number;
  value: DraftValue | null;
  lastCommand: string;
  fingerprint: string;
};

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const revision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const hasDisplayNameEdit = (input: unknown) => record(input) && Object.hasOwn(input, 'display_name_edit');
export function displayNameDraftView(draft?: DisplayNameDraft) {
  return { revision: draft?.revision ?? 0,
    value: draft?.value ? { baseRevision: draft.value.baseRevision, name: draft.value.name } : null };
}
export const displayNameChanged = () => new ConflictException('Your display-name draft changed. Review the saved profile before continuing.');

function namePayload(input: unknown): Payload {
  if (!record(input) || Object.keys(input).length !== 1) throw new BadRequestException('Send one display-name action.');
  if (input.apply === true) return { apply: true };
  if (input.draft === null) return { draft: null };
  const draft = input.draft;
  if (!record(draft) || Object.keys(draft).length !== 2 || typeof draft.name !== 'string' ||
      draft.name.length > 80 || !revision(draft.baseRevision)) throw new BadRequestException('Send the name draft and its base revision.');
  return { draft: { name: draft.name, baseRevision: draft.baseRevision } };
}

export function displayNameCommand(input: unknown) {
  const edit = record(input) && Object.keys(input).length === 1 ? input.display_name_edit : null;
  if (!record(edit) || Object.keys(edit).length !== 4 || edit.version !== 1 ||
      typeof edit.commandId !== 'string' || !uuid.test(edit.commandId) || !revision(edit.expectedRevision)) {
    throw new BadRequestException('Send a display-name command and its expected revision.');
  }
  const payload = namePayload(edit.payload);
  const fingerprint = createHash('sha256').update(JSON.stringify({ expectedRevision: edit.expectedRevision, payload })).digest('hex');
  return { commandId: edit.commandId, expectedRevision: edit.expectedRevision, fingerprint, payload };
}
