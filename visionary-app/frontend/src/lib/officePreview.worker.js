import { readOfficePreview } from './officePreview.js';

self.onmessage = async ({ data }) => {
  try {
    const document = await readOfficePreview(data.blob, data.format);
    self.postMessage(document);
  } catch {
    // Parser diagnostics can include private document text. Keep it local.
    self.postMessage(null);
  }
};
