import { HttpException, ServiceUnavailableException, StreamableFile } from '@nestjs/common';
import type { ServerResponse } from 'node:http';

/** Each verified file can occupy 25 MiB. Bound slow transfers as well as original reads on a 512 MiB instance. */
export class SavedFileDelivery {
  private active = 0;

  async send(response: ServerResponse, load: (signal: AbortSignal) => Promise<Uint8Array>,
    deadline = AbortSignal.timeout(25000)) {
    if (response.destroyed) throw new ServiceUnavailableException('Download interrupted.');
    if (this.active >= 2) throw new HttpException('Another file is downloading. Try again.', 429);
    this.active++;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, deadline]);
    let attachment: StreamableFile | undefined;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.active--;
      signal.removeEventListener('abort', stopSending);
      response.off('close', closed);
      response.off('close', release);
      response.off('finish', release);
    };
    const stopSending = () => {
      if (!attachment) return; // An in-flight storage read releases its slot when it unwinds.
      attachment.getStream().destroy();
      if (!response.destroyed) response.destroy();
      release();
    };
    const closed = () => { controller.abort(); };
    signal.addEventListener('abort', stopSending, { once: true });
    response.once('close', closed);
    try {
      signal.throwIfAborted();
      const bytes = await load(signal);
      signal.throwIfAborted();
      // Retain the slot while the HTTP adapter still owns the buffer.
      response.once('close', release);
      response.once('finish', release);
      attachment = new StreamableFile(bytes, { type: 'application/octet-stream', disposition: 'attachment', length: bytes.byteLength });
      return attachment;
    } catch (error) {
      release();
      throw error;
    }
  }
}
