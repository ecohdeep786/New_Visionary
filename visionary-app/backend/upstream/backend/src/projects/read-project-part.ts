import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { raw, type Request } from 'express';
import { DEFAULT_FILE_POLICY } from '../file/file-types';

/** Read one binary part after account, CSRF, project, offset and expiry checks. */
export async function readProjectPart(req: Request, size: number): Promise<Buffer> {
  if (!Number.isSafeInteger(size) || size < 1 || size > DEFAULT_FILE_POLICY.chunkBytes)
    throw new PayloadTooLargeException('Invalid upload part size.');
  if (
    req.get('Content-Type')?.toLowerCase() !== 'application/octet-stream' ||
    (req.get('Content-Encoding') ?? 'identity').toLowerCase() !== 'identity'
  )
    throw new UnsupportedMediaTypeException('A file part requires uncompressed bytes.');
  const length = req.get('Content-Length');
  if (length !== undefined && length !== String(size)) {
    if (Number(length) > size) throw new PayloadTooLargeException('Upload part exceeds its limit.');
    throw new BadRequestException('Incomplete upload part.');
  }
  await new Promise<void>((resolve, reject) => {
    raw({ type: 'application/octet-stream', limit: size, inflate: false })(
      req,
      req.res!,
      (error?: { status?: number }) => {
        if (!error) return resolve();
        return reject(
          error.status === 413
            ? new PayloadTooLargeException('Upload part exceeds its limit.')
            : new BadRequestException('The upload part was interrupted.'),
        );
      },
    );
  });
  if (!Buffer.isBuffer(req.body) || req.body.length !== size)
    throw new BadRequestException('Incomplete upload part.');
  return req.body;
}
