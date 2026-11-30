const types = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  zip: 'application/zip',
};
const maxBytes = 25 * 1024 * 1024;
const fileId = (value) =>
  typeof value === 'string' && /^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const states = new Set(['uploading', 'checking', 'ready', 'rejected', 'cancelled', 'expired', 'unavailable']);

function checked(value, expectedId) {
  if (
    !fileId(value?.uploadId) ||
    (expectedId && value.uploadId !== expectedId) ||
    typeof value.name !== 'string' ||
    value.name.length < 1 ||
    value.name.length > 180 ||
    !Object.values(types).includes(value.declaredType) ||
    !Number.isSafeInteger(value.declaredSize) ||
    value.declaredSize < 1 ||
    value.declaredSize > maxBytes ||
    !Number.isSafeInteger(value.chunkBytes) ||
    value.chunkBytes < 1 ||
    value.chunkBytes > 512 * 1024 ||
    !Number.isSafeInteger(value.bytesReceived) ||
    value.bytesReceived < 0 ||
    value.bytesReceived > value.declaredSize ||
    (value.bytesReceived !== value.declaredSize && value.bytesReceived % value.chunkBytes !== 0) ||
    typeof value.expectedDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.expectedDigest) ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    !states.has(value.state)
  )
    throw Error('Invalid project file receipt.');
  return value;
}

export function privateProjectUploads(projectPath, send) {
  const root = (id) => projectPath(id) + '/assets/uploads';
  const path = (id, file) => {
    if (!fileId(file)) throw Error('Invalid project file.');
    return root(id) + '/' + file;
  };
  async function complete(id, uploadId, signal) {
    return checked(
      await send(path(id, uploadId) + '/complete', { method: 'POST', body: {}, signal }),
      uploadId,
    );
  }
  return {
    async list(id, after, signal) {
      if (after && !fileId(after)) throw Error('Invalid file cursor.');
      const page = await send(root(id) + (after ? '?after=' + after : ''), { signal });
      if (!Array.isArray(page?.items) || page.items.length > 20 || !(page.next === null || fileId(page.next)))
        throw Error('Invalid project files.');
      return { items: page.items.map((row) => checked(row)), next: page.next };
    },
    async progress(id, uploadId, signal) {
      return checked(await send(path(id, uploadId), { signal }), uploadId);
    },
    async cancel(id, uploadId, signal) {
      return checked(
        await send(path(id, uploadId) + '/cancel', { method: 'POST', body: {}, signal }),
        uploadId,
      );
    },
    complete,
    async transfer(id, file, { commandId, resumeId, onProgress, signal }) {
      const extension = file.name.split('.').pop()?.toLowerCase();
      const declaredType = Object.values(types).includes(file.type)
        ? file.type
        : Object.hasOwn(types, extension) && types[extension];
      if (!declaredType || file.size < 1 || file.size > maxBytes)
        throw Object.assign(Error('Unsupported project file.'), { code: 'invalid_file' });
      signal.throwIfAborted();
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const expectedDigest = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      );
      signal.throwIfAborted();
      let receipt = resumeId
        ? checked(await send(path(id, resumeId), { signal }), resumeId)
        : checked(
            await send(root(id), {
              method: 'POST',
              body: { commandId, name: file.name, declaredType, declaredSize: file.size, expectedDigest },
              signal,
            }),
          );
      if (
        receipt.expectedDigest !== expectedDigest ||
        receipt.declaredSize !== file.size ||
        receipt.declaredType !== declaredType
      )
        throw Object.assign(Error('Choose the original file.'), { code: 'different_file' });
      const uploadId = receipt.uploadId;
      onProgress(receipt);
      while (receipt.state === 'uploading' && receipt.bytesReceived < file.size) {
        signal.throwIfAborted();
        const offset = receipt.bytesReceived;
        const end = Math.min(offset + receipt.chunkBytes, file.size);
        receipt = checked(
          await send(path(id, uploadId) + '/parts/' + offset, {
            method: 'PUT',
            bytes: file.slice(offset, end, 'application/octet-stream'),
            signal,
          }),
          uploadId,
        );
        if (
          receipt.bytesReceived < end ||
          receipt.expectedDigest !== expectedDigest ||
          receipt.declaredSize !== file.size
        )
          throw Error('Upload progress could not be confirmed.');
        onProgress(receipt);
      }
      return receipt.state === 'uploading' ? complete(id, uploadId, signal) : receipt;
    },
  };
}
