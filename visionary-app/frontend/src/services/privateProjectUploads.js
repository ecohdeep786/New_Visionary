const types = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  zip: 'application/zip',
};
const maxBytes = 25 * 1024 * 1024;
const pageSize = 20;
const fileId = (value) =>
  typeof value === 'string' && /^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const states = new Set(['uploading', 'checking', 'ready', 'rejected', 'cancelled', 'expired', 'unavailable']);

function invalidFile(reason) {
  return Object.assign(Error('Unsupported project file.'), { code: 'invalid_file', reason });
}

function sameFile(value, expected) {
  return value.expectedDigest === expected.expectedDigest &&
    value.declaredSize === expected.declaredSize && value.declaredType === expected.declaredType;
}

function checked(value, expectedId, expected) {
  if (
    !fileId(value?.uploadId) ||
    (expectedId && value.uploadId !== expectedId) ||
    (expected && (value.name !== expected.name || !sameFile(value, expected))) ||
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
    ((value.state === 'checking' || value.state === 'ready') && value.bytesReceived !== value.declaredSize) ||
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
  async function complete(id, uploadId, signal, expected) {
    return checked(
      await send(path(id, uploadId) + '/complete', { method: 'POST', body: {}, signal }),
      uploadId,
      expected,
    );
  }
  return {
    async list(id, after, signal) {
      if (after != null && !fileId(after)) throw Error('Invalid file cursor.');
      const page = await send(root(id) + (after ? '?after=' + after : ''), { signal });
      if (!Array.isArray(page?.items) || page.items.length > pageSize)
        throw Error('Invalid project files.');
      // Valid IDs use only ASCII, matching the service's C collation.
      let previous = after ?? '';
      for (const item of page.items) {
        const { uploadId } = checked(item);
        if (uploadId <= previous) throw Error('Invalid project files.');
        previous = uploadId;
      }
      if (page.next !== null && (page.items.length !== pageSize || page.next !== previous))
        throw Error('Invalid project files.');
      return { items: page.items, next: page.next };
    },
    async progress(id, uploadId, signal, expected) {
      return checked(await send(path(id, uploadId), { signal }), uploadId, expected);
    },
    async cancel(id, uploadId, signal, expected) {
      return checked(
        await send(path(id, uploadId) + '/cancel', { method: 'POST', body: {}, signal }),
        uploadId,
        expected,
      );
    },
    complete,
    async transfer(id, file, { commandId, resumeId, reviewed, onProgress, signal }) {
      if (resumeId && reviewed?.uploadId !== resumeId) throw Error('Invalid project file receipt.');
      const extension = file.name.split('.').pop()?.toLowerCase();
      const declaredType = Object.values(types).includes(file.type)
        ? file.type
        : Object.hasOwn(types, extension) && types[extension];
      if (!declaredType) throw invalidFile('unsupported_type');
      if (file.size < 1) throw invalidFile('empty');
      if (file.size > maxBytes) throw invalidFile('too_large');
      signal.throwIfAborted();
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const expectedDigest = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      );
      signal.throwIfAborted();
      let receipt = resumeId
        ? checked(await send(path(id, resumeId), { signal }), resumeId, reviewed)
        : checked(
            await send(root(id), {
              method: 'POST',
              body: { commandId, name: file.name, declaredType, declaredSize: file.size, expectedDigest },
              signal,
            }),
          );
      // A renamed local copy can resume the same bytes under the name the user reviewed.
      const expected = { name: resumeId ? reviewed.name : file.name, expectedDigest, declaredSize: file.size, declaredType };
      if (receipt.name !== expected.name) throw Error('Invalid project file receipt.');
      if (!sameFile(receipt, expected))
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
          expected,
        );
        if (receipt.bytesReceived < end)
          throw Error('Upload progress could not be confirmed.');
        onProgress(receipt);
      }
      return receipt.state === 'uploading' ? complete(id, uploadId, signal, expected) : receipt;
    },
  };
}
