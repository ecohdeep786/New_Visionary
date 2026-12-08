import { BadRequestException, ConflictException } from '@nestjs/common';

export const maxRequestedSeats = 100000;
export const maxSeatPurposeLength = 1000;
export const seatRequestId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const seatText = /^[0-9]{0,6}$/;
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const invalid = () => new BadRequestException('Check the seat request fields.');
export const changedSeatDraft = () => new ConflictException({ code: 'seat_draft_changed', message: 'The saved seat request draft changed.' });
export const pendingSeatRequest = () => new ConflictException({ code: 'seat_request_pending', message: 'This workspace already has a request pending review.' });

export type SeatDraftValue = { seats: string; purpose: string };
export const emptySeatDraft: SeatDraftValue = { seats: '', purpose: '' };
export type SeatCommand =
  | { action: 'draft'; commandId: string; expectedRevision: number; value: SeatDraftValue }
  | { action: 'submit'; commandId: string; expectedRevision: number }
  | { action: 'withdraw'; commandId: string; requestId: string };

function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !allowed.includes(key))) throw invalid();
  return value as Record<string, unknown>;
}

function draft(input: unknown): SeatDraftValue {
  const { seats, purpose } = fields(input, ['seats', 'purpose']);
  if (typeof seats !== 'string' || !seatText.test(seats) || typeof purpose !== 'string' ||
      purpose.length > maxSeatPurposeLength || Buffer.byteLength(purpose, 'utf8') > 4000 || controls.test(purpose)) throw invalid();
  return { seats, purpose };
}

export function seatSubmission(value: SeatDraftValue) {
  const checked = draft(value);
  const seats = Number(checked.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > maxRequestedSeats || !checked.purpose.trim()) throw invalid();
  return { seats, purpose: checked.purpose.trim() };
}

export function seatCommand(input: unknown): SeatCommand {
  const command = fields(input, ['version', 'commandId', 'action', 'expectedRevision', 'requestId', 'confirmed', 'value']);
  const { version, commandId, action, expectedRevision, requestId, confirmed, value } = command;
  if (version !== 1 || typeof commandId !== 'string' || !seatRequestId.test(commandId)) throw invalid();
  if (action === 'withdraw') {
    fields(input, ['version', 'commandId', 'action', 'requestId', 'confirmed']);
    if (typeof requestId !== 'string' || !seatRequestId.test(requestId) || confirmed !== true) throw invalid();
    return { action, commandId, requestId };
  }
  if (typeof expectedRevision !== 'number' || !Number.isInteger(expectedRevision) ||
      expectedRevision < 0 || expectedRevision > 2147483646) throw invalid();
  if (action === 'draft') {
    fields(input, ['version', 'commandId', 'action', 'expectedRevision', 'value']);
    return { action, commandId, expectedRevision, value: draft(value) };
  }
  fields(input, ['version', 'commandId', 'action', 'expectedRevision', 'confirmed']);
  if (action !== 'submit' || expectedRevision < 1 || confirmed !== true) throw invalid();
  return { action, commandId, expectedRevision };
}

export function seatHistoryQuery(input: unknown) {
  const { after } = fields(input ?? {}, ['after']);
  if (after !== undefined && (typeof after !== 'string' || !seatRequestId.test(after))) throw invalid();
  return typeof after === 'string' ? after : null;
}
