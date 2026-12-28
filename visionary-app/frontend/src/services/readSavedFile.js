const extensions = new Map([
  ['text/plain', ['txt']], ['application/pdf', ['pdf']], ['application/zip', ['zip']],
  ['image/jpeg', ['jpg', 'jpeg']], ['image/png', ['png']],
]);

export async function readSavedFile(response, file, signal) {
  const types = extensions.get(file.type);
  const length = response.headers.get('content-length');
  if (!response.body || !types || !Number.isSafeInteger(file.size) || file.size < 1 ||
      file.size > 25 * 1024 * 1024 || (length !== null && length !== String(file.size)) ||
      response.headers.get('content-type') !== 'application/octet-stream') {
    await response.body?.cancel();
    throw Error('Unverified file.');
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(file.size);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (offset + value.length > bytes.length) throw Error('Unverified file.');
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (offset !== file.size) throw Error('Unverified file.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== file.digest)
    throw Error('Unverified file.');
  signal.throwIfAborted();
  // Save with an extension matching the scanned media type. A project may contain a misleading display name.
  const name = file.name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '_')
    .replace(/^\.+|[. ]+$/gu, '') || 'file';
  const suffix = name.lastIndexOf('.') >= 0 ? name.split('.').at(-1).toLowerCase() : '';
  return { blob: new Blob([bytes], { type: 'application/octet-stream' }), name: types.includes(suffix) ? name : name + '.' + types[0] };
}
