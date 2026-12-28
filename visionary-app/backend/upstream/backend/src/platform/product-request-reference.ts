import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

const completedContinuityEvents = {
  activity: 'continuity.activity.read',
  checkpoint: 'continuity.checkpoint.commit',
  migrationBatch: 'continuity.migration.batch',
  migrationComplete: 'continuity.migration.complete',
} as const;

type ContinuityOperation = keyof typeof completedContinuityEvents | 'resume';
type ContinuityObservation = { operation: ContinuityOperation; replayed: boolean };
export type RequestReference = { id: string; readStatus?: number; continuity?: ContinuityObservation };
const references = new WeakMap<Response, RequestReference>();

export function beginProductRequest(response: Response) {
  const reference: RequestReference = { id: randomUUID() };
  references.set(response, reference);
  response.setHeader('X-Request-Id', reference.id);
  return reference;
}

export function productRequestReference(request: Request) {
  return request.res && references.get(request.res);
}

export function observeContinuityRequest(request: Request, operation: ContinuityOperation) {
  const observation: ContinuityObservation = { operation, replayed: false };
  const reference = productRequestReference(request);
  if (reference) reference.continuity = observation;
  return observation;
}

export function continuityRequestEvent(reference: RequestReference, status: number) {
  const observation = reference.continuity;
  if (!observation) return undefined;
  const { operation, replayed } = observation;
  const confirmed = status >= 200 && status < 300;
  if (operation === 'resume') return confirmed ? 'continuity.resume.success' : 'continuity.resume.failure';
  if (!confirmed) return status === 409 && operation !== 'activity' ? 'continuity.command.conflict' : undefined;
  return replayed ? 'continuity.command.replay' : completedContinuityEvents[operation];
}

export type ContinuityRequestEvent = NonNullable<ReturnType<typeof continuityRequestEvent>>;
