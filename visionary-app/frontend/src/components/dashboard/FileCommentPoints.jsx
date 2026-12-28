import { useEffect, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { movePosition, pointerPosition, pointForSurface, pointLabel, validCommentPoint } from '@/lib/fileCommentPoints';
import '@/styles/file-comment-points.css';

const center = { x: 0.5, y: 0.5 };
const draftId = 'draft';
const styleAt = point => ({ left: point.x * 100 + '%', top: point.y * 100 + '%' });
const threadId = id => 'file-comment-' + id;
const reveal = node => {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
};

export function useCommentPoints({ comments, kind, revision, draft, enabled, onPlace, t }) {
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [ready, setReady] = useState(null);
  const [placing, setPlacing] = useState(false);
  const [selection, select] = useState(null);
  const command = useRef(null);
  const page = kind === 'pdf' ? pageNumber : null;
  const canPlace = enabled && (kind === 'image' ? ready === 'image' : kind === 'pdf' && page === ready && page <= 10000);
  const visible = point => pointForSurface(point, { revision, page });
  const markers = comments.filter(row => !row.parentId && visible(row.anchor));
  const numberOf = (id, point) => comments.filter(row => !row.parentId && pointForSurface(row.anchor, point))
    .findIndex(row => row.id === id) + 1;
  function goToPoint(id, point) {
    setPlacing(false);
    if (point.page) setPageNumber(point.page);
    select({ id, focus: true });
  }
  function goToThread(id) {
    select({ id, focus: false });
    reveal(document.getElementById(threadId(id)));
  }
  function cancel() {
    setPlacing(false);
    requestAnimationFrame(() => command.current?.focus());
  }
  function place(point) {
    if (!canPlace || !point) return;
    setPlacing(false);
    select(null);
    onPlace({ revision, page, ...point });
  }
  function setPage(number) {
    setPlacing(false);
    select(null);
    setPageNumber(number);
  }
  return {
    t, page, revision, setPage, pageCount, setPageCount, setReady, command, canPlace, placing: canPlace && placing,
    begin: () => setPlacing(true), cancel, place, selection, goToPoint, goToThread, markers, numberOf,
    draft: visible(draft) ? draft : null, current: point => point?.revision === revision,
  };
}

export function AddPoint({ review }) {
  const { t, placing } = review;
  if (!review.canPlace) return null;
  return <div className="file-point-command">
    <button type="button" ref={review.command} aria-pressed={placing} onClick={placing ? review.cancel : review.begin}>
      <MapPin size={16} aria-hidden="true" />{t(placing ? 'Cancel placement' : 'Pin a comment')}
    </button>
    {placing && <p role="status">{t('Tap a point, or move with the arrow keys and press Enter.')}</p>}
  </div>;
}

export function CommentPoint({ review, anchor, id = draftId, remove }) {
  if (!validCommentPoint(anchor)) return null;
  const { t } = review;
  const previous = !review.current(anchor);
  const missingPage = anchor.page && review.pageCount > 0 && anchor.page > review.pageCount;
  const waiting = anchor.page && !review.pageCount;
  return <div className="file-point-row">
    {previous || missingPage ? <span>{previous ? t('Earlier version {version}', { version: anchor.revision }) : t('Page unavailable')}</span>
      : <button type="button" className="file-point-jump" disabled={Boolean(waiting)}
        onClick={() => review.goToPoint(id, anchor)}>
        {id === draftId ? <MapPin size={14} aria-hidden="true" /> :
          <span className="file-point-number">{review.numberOf(id, anchor)}</span>}
        {pointLabel(anchor, t)}
      </button>}
    {remove && <button type="button" className="file-point-remove" aria-label={t('Remove location')} onClick={remove}>
      <X size={16} aria-hidden="true" />
    </button>}
  </div>;
}

function ChoosePoint({ review }) {
  const { t } = review;
  const [position, setPosition] = useState(center);
  const cursor = useRef(null);
  useEffect(() => {
    cursor.current?.parentElement?.focus({ preventScroll: true });
    cursor.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [position]);
  return <button type="button" className="file-point-target" aria-label={t('Choose comment location')}
    data-file-point-control="" onClick={event => {
      review.place(event.detail === 0 ? position : pointerPosition(event, event.currentTarget.getBoundingClientRect()));
    }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.stopPropagation(); event.preventDefault(); review.cancel(); return;
      }
      const moved = movePosition(position, event);
      if (moved) { event.preventDefault(); event.stopPropagation(); setPosition(moved); }
    }}>
    <span ref={cursor} className="file-point-cursor" style={styleAt(position)} aria-hidden="true" />
    <span className="sr-only" aria-live="polite">{pointLabel({ ...position, page: review.page }, t)}</span>
  </button>;
}

function Marker({ id, point, review, number, resolved }) {
  const { t, selection } = review;
  const button = useRef(null);
  const selected = id === selection?.id;
  useEffect(() => { if (selected && selection.focus) reveal(button.current); }, [selected, selection]);
  const title = id === draftId ? t('New comment') : t('Comment {number}', { number });
  return <button ref={button} type="button" className="file-point-marker" style={styleAt(point)}
    aria-label={title + ' · ' + pointLabel(point, t)} aria-pressed={selected} data-resolved={resolved || undefined}
    data-below={point.y < 0.25 || undefined}
    onClick={() => id === draftId ? reveal(document.getElementById('files-viewer-comment')) : review.goToThread(id)}>
    <span aria-hidden="true">{number ?? '+'}</span>
  </button>;
}

export function FilePointLayer({ review }) {
  if (review.placing) return <ChoosePoint review={review} />;
  return <>
    {review.markers.map((row, i) => <Marker key={row.id} point={row.anchor} number={i + 1}
      id={row.id} resolved={Boolean(row.resolvedBy)} review={review} />)}
    {review.draft && <Marker point={review.draft} id={draftId} review={review} />}
  </>;
}

export function ImageWithPoints({ review, src, name, zoom }) {
  const area = useRef(null);
  const [size, setSize] = useState(null);
  const [width, setWidth] = useState(null);

  useEffect(() => {
    if (!size) return undefined;
    const node = area.current;
    function fit() {
      const scale = Math.min(1, node.clientWidth / size.width, node.clientHeight / size.height);
      if (scale > 0) setWidth(size.width * scale);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [size]);

  return <div className="file-point-image" ref={area}>
    <div className="file-point-paper" style={{ width: width ? width * zoom : '100%' }}>
      <img className="files-viewer-image" src={src} alt={name} onLoad={event => {
        setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
        review.setReady('image');
      }} onError={() => review.setReady(null)} />
      {width && <FilePointLayer review={review} />}
    </div>
  </div>;
}
