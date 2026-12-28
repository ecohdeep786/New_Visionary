import { BadRequestException } from '@nestjs/common';

export type FileAnchor = { revision: number; page: number | null; x: number; y: number };

// File has no text blocks. Use the comment's existing block reference for a
// versioned, canonical point. A null page identifies an image, page 1+ a PDF.
// Integer ticks keep retries stable across database and browser number formats.
const scale = 100000;
const coordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
const index = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;

function validAnchor(value: unknown): value is FileAnchor {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 4) return false;
  const { revision, page, x, y } = value as Record<string, unknown>;
  return index(revision, 2147483647) && (page === null || index(page, 10000)) && coordinate(x) && coordinate(y);
}

export function parseFileAnchor(value: unknown): FileAnchor {
  if (!validAnchor(value)) throw new BadRequestException({ code: 'invalid_anchor', message: 'Choose a point in the preview.' });
  return value;
}

export const fileAnchorBlock = ({ revision, page, x, y }: FileAnchor) =>
  ['file-point-v1', revision, page ?? 0, Math.round(x * scale), Math.round(y * scale)].join(':');

export function readFileAnchor(block: unknown): FileAnchor | null {
  if (typeof block !== 'string' || !block.startsWith('file-point-v1:') || block.length > 48) return null;
  const [, revision, page, x, y] = block.split(':');
  const anchor = { revision: Number(revision), page: page === '0' ? null : Number(page), x: Number(x) / scale, y: Number(y) / scale };
  return validAnchor(anchor) && fileAnchorBlock(anchor) === block ? anchor : null;
}
