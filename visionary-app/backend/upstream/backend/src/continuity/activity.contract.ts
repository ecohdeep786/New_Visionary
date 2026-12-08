import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type Operation = 'ensure' | 'checkpoint' | 'complete' | 'abandon' | 'draft';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const reference = /^[A-Za-z0-9_:~.-]{1,160}$/;
const projectId = /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const steps = ['editor', 'history'] as const;
const invalid = () => new BadRequestException('This saved activity request is invalid.');

function fields(input: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !required.every(key => Object.prototype.hasOwnProperty.call(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) throw invalid();
  return input as Record<string, unknown>;
}

export function continuityId(value: unknown) {
  if (typeof value !== 'string' || !reference.test(value)) throw invalid();
  return value;
}

function revision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= 2147483647) throw invalid();
  return value;
}

function position(value: unknown): Prisma.InputJsonObject {
  const input = fields(value, [], ['scrollY', 'anchor', 'tab', 'disclosure', 'mediaTime', 'selection']);
  const result: Record<string, string | number> = {};
  for (const key of ['scrollY', 'mediaTime']) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10_000_000) throw invalid();
    result[key] = value;
  }
  for (const key of ['anchor', 'tab', 'disclosure', 'selection']) {
    if (input[key] !== undefined) result[key] = continuityId(input[key]);
  }
  return result;
}

function payload(operation: Operation, input: unknown) {
  switch (operation) {
    case 'ensure': {
      const value = fields(input, ['kind', 'objectType']);
      if (value.kind !== 'BUILD' || value.objectType !== 'project') throw invalid();
      return {};
    }
    case 'checkpoint': {
      const value = fields(input, ['stepKey', 'position']);
      const stepKey = steps.find(step => step === value.stepKey);
      if (!stepKey) throw invalid();
      return { stepKey, position: position(value.position) };
    }
    case 'draft': {
      const value = fields(input, ['content']);
      const content = fields(value.content, ['title', 'body', 'sourceRevision']);
      const { title, body } = content;
      if (typeof title !== 'string' || title.length > 180 || /[\u0000-\u001f\u007f]/.test(title) ||
          typeof body !== 'string' || body.includes('\0')) throw invalid();
      if (Buffer.byteLength(body, 'utf8') > 16_384) throw new PayloadTooLargeException('This draft is too long.');
      return { content: { title, body, sourceRevision: revision(content.sourceRevision) } };
    }
    case 'complete':
    case 'abandon':
      fields(input, []);
      return {};
  }
}

export function activityCommand(operation: Operation, input: unknown, workspaceId: string) {
  const value = fields(input, ['version', 'commandId', 'expectedRevision', 'workspaceId', 'objectId', 'payload'], ['client']);
  if (value.version !== 1 || typeof value.commandId !== 'string' || !uuid.test(value.commandId) ||
      value.workspaceId !== workspaceId || typeof value.objectId !== 'string' || !projectId.test(value.objectId)) throw invalid();
  const expectedRevision = revision(value.expectedRevision);
  if (operation === 'ensure' && expectedRevision !== 0) throw invalid();
  let client: { deviceId: string; tabId: string } | undefined;
  if (value.client !== undefined) {
    const ids = fields(value.client, ['deviceId', 'tabId']);
    client = { deviceId: continuityId(ids.deviceId), tabId: continuityId(ids.tabId) };
  }
  return { version: 1, commandId: value.commandId, expectedRevision, workspaceId, objectId: value.objectId,
    payload: payload(operation, value.payload), ...(client ? { client } : {}) };
}
