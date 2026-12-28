import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { FilePointLayer } from './FileCommentPoints';

// Render authorized bytes only. Never give uploaded documents a browsing context,
// run their actions or load a third-party worker with access to schoolwork.
GlobalWorkerOptions.workerSrc = workerUrl;
const pixels = 8 * 1024 * 1024;

export default function FilePdf({ file, name, t, zoom = 1, compact = false, review }) {
  const canvas = useRef(null);
  const [pdf, setPdf] = useState(null);
  const [localPage, setLocalPage] = useState(1);
  const page = review?.page ?? localPage;
  const setPage = review?.setPage || setLocalPage;
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
  const loading = result?.page !== page;
  const { setPageCount, setReady } = review || {};
  useEffect(() => { setPageCount?.(pdf?.numPages ?? 0); }, [pdf, setPageCount]);
  useEffect(() => { setReady?.(loading || failed ? null : page); }, [failed, loading, page, setReady]);

  useEffect(() => {
    let active = true, reader;
    async function open() {
      const data = await file.arrayBuffer();
      if (!active) return;
      reader = getDocument({
        data, useWorkerFetch: false, useWasm: false, enableXfa: false,
        maxImageSize: 16 * 1024 * 1024, canvasMaxAreaInBytes: pixels * 4,
      });
      const document = await reader.promise;
      if (active) setPdf(document);
    }
    open().catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (reader) void reader.destroy().catch(() => {});
    };
  }, [file]);

  useEffect(() => {
    if (!pdf) return undefined;
    let active = true, job;
    async function draw() {
      const sheet = await pdf.getPage(page);
      const surface = canvas.current;
      if (!active || !surface) return;
      const { width, height } = sheet.getViewport({ scale: 1 });
      const scale = Math.min((compact ? 700 : 1920) / width, 4096 / height, Math.sqrt(pixels / (width * height)));
      if (!Number.isFinite(scale) || scale <= 0) throw Error('Invalid page dimensions.');
      const viewport = sheet.getViewport({ scale });
      surface.width = Math.ceil(viewport.width);
      surface.height = Math.ceil(viewport.height);
      job = sheet.render({ canvas: surface, viewport });
      await job.promise;
      if (!active) return;
      const content = await sheet.getTextContent().catch(() => null);
      if (active) {
        setResult({ page, text: content?.items.map(item => item.str || '').join(' ') });
        surface.closest('.file-pdf-page')?.scrollTo(0, 0);
        sheet.cleanup();
      }
    }
    draw().catch(() => { if (active) setFailed(true); });
    return () => { active = false; job?.cancel(); };
  }, [pdf, page, compact]);

  const label = pdf ? t('Page {page} of {total}', { page, total: pdf.numPages }) : name;
  return <section aria-label={name} className={compact ? 'file-pdf file-pdf-compact' : 'file-pdf'}>
    {failed ? <p role="alert">{t('Preview unavailable')} {t('Download to view this file.')}</p> : <>
      {loading && <p role="status">{t('Loading files…')}</p>}
      <div className="file-pdf-page" tabIndex={0} aria-label={label} role="region" aria-busy={loading}>
        <div className="file-point-paper" style={{ width: (zoom * 100) + '%', visibility: loading ? 'hidden' : 'visible' }}>
          <canvas ref={canvas} key={page} aria-hidden="true" style={{ width: '100%' }} />
          {!loading && review && <FilePointLayer review={review} />}
        </div>
        {!loading && result.text && <span className="sr-only" dir="auto">{result.text}</span>}
      </div>
      {pdf?.numPages > 1 && <div className="file-pdf-actions">
        <button type="button" onClick={() => setPage(page - 1)} disabled={page === 1 || loading} aria-label={t('Previous page')}><ChevronLeft size={18} aria-hidden="true" /></button>
        <span aria-live="polite">{label}</span>
        <button type="button" onClick={() => setPage(page + 1)} disabled={page >= pdf.numPages || loading} aria-label={t('Next page')}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>}
    </>}
  </section>;
}
