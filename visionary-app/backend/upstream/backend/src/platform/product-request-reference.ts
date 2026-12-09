import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

type RequestReference = { id: string; readStatus?: number };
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
