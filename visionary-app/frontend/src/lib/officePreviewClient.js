import { fileTypeFor } from '../services/workspaceFilesClient.js';

export function officePreviewType(item) {
  const format = item?.kind === 'file' && typeof item.name === 'string' && item.name.match(/\.(docx|pptx|xlsx)$/i)?.[1].toLowerCase();
  if (!format || fileTypeFor(item.name) !== item.mimeType || !(item.sizeBytes > 0 && item.sizeBytes <= 25 * 1024 * 1024)) return null;
  return format;
}

// Untrusted parsing runs outside the UI thread. The worker and its raw
// archive are discarded on completion, timeout or a change of file or scope.
export function prepareOfficePreview(item, blob, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const format = officePreviewType(item);
    if (!format || blob.type.split(';')[0] !== item.mimeType || blob.size !== Number(item.sizeBytes)) {
      throw new Error('Office file does not match this revision.');
    }
    const worker = new Worker(new URL('./officePreview.worker.js', import.meta.url), { type: 'module' });
    const abort = () => finish(null);
    const timer = setTimeout(abort, 15000);
    function finish(document) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (document?.format === format && document.pages?.length) resolve(document);
      else reject(signal.reason || new Error('Preview unavailable'));
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = abort;
    worker.onmessageerror = abort;
    worker.onmessage = event => finish(event.data);
    try { worker.postMessage({ blob, format }); } catch { abort(); }
  });
}
