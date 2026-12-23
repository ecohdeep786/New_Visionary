import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Presentation } from 'lucide-react';
import './file-office.css';

const labels = {
  en: { docx: 'Document preview', pptx: 'Slide preview', xlsx: 'Saved values', sheet: 'Worksheet', slide: 'Slide',
    empty: 'No visible content', missing: 'No saved result', note: 'Read-only preview. Some formatting and objects may differ.' },
  hi: { docx: 'दस्तावेज़ का पूर्वावलोकन', pptx: 'स्लाइड का पूर्वावलोकन', xlsx: 'सहेजे गए मान', sheet: 'वर्कशीट', slide: 'स्लाइड',
    empty: 'दिखाने के लिए कोई सामग्री नहीं है', missing: 'नतीजा सहेजा नहीं गया', note: 'केवल पढ़ने के लिए। कुछ फ़ॉर्मैट और ऑब्जेक्ट अलग दिख सकते हैं।' },
  bn: { docx: 'ডকুমেন্টের প্রিভিউ', pptx: 'স্লাইডের প্রিভিউ', xlsx: 'সংরক্ষিত মান', sheet: 'ওয়ার্কশিট', slide: 'স্লাইড',
    empty: 'দেখানোর মতো কোনও বিষয়বস্তু নেই', missing: 'ফলাফল সংরক্ষিত নেই', note: 'শুধু পড়ার জন্য। কিছু ফর্ম্যাট ও অবজেক্ট আলাদা দেখাতে পারে।' },
};
const icons = { docx: FileText, pptx: Presentation, xlsx: FileSpreadsheet };

function Picture({ image }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(image.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [image.blob]);
  return url && <img alt={image.alt} width={image.width} height={image.height} loading="lazy" src={url} />;
}

function Paragraph({ block }) {
  const Element = block.heading ? 'h' + Math.min(block.heading + 1, 6) : 'p';
  return <Element className="office-paragraph" dir="auto" data-align={block.align}>
    {block.bullet && <span aria-hidden="true">• </span>}
    {block.runs.map((run, index) => {
      if (run.image) return <Picture key={index} image={run.image} />;
      let content = run.text;
      if (run.bold) content = <strong>{content}</strong>;
      if (run.italic) content = <em>{content}</em>;
      if (run.underline) content = <u>{content}</u>;
      return <span key={index}>{content}</span>;
    })}
  </Element>;
}

function Page({ blocks, copy }) {
  if (!blocks.length) return <p className="office-empty">{copy.empty}</p>;
  return blocks.map((block, index) => {
    if (block.kind === 'image') return <Picture key={index} image={block.image} />;
    if (block.kind === 'paragraph') return <Paragraph key={index} block={block} />;
    return <table className="office-table" key={index}><tbody>
      {block.rows.map((row, y) => <tr key={y}>{row.map((paragraphs, x) => <td key={x}>
        {paragraphs.map((p, n) => <Paragraph key={n} block={p} />)}
      </td>)}</tr>)}
    </tbody></table>;
  });
}

function Worksheet({ page, start, count, copy }) {
  if (!page.rows.length) return <p className="office-empty">{copy.empty}</p>;
  return <table className="office-sheet" aria-label={page.name}>
    <thead><tr><th aria-label={page.name} />
      {page.columns.map(({ index, label }) => <th scope="col" key={index}>{label}</th>)}
    </tr></thead>
    <tbody>
      {page.rows.slice(start, start + count).map(row => <tr key={row.number}>
        <th scope="row">{row.number}</th>
        {page.columns.map(({ index }) => {
          const cell = row.cells[index];
          return <td key={index} dir="auto" data-numeric={cell?.numeric}
            aria-label={cell?.uncached ? copy.missing : undefined}>{cell?.text}</td>;
        })}
      </tr>)}
    </tbody>
  </table>;
}

export default function FileOffice({ document, name, locale = 'en', t, compact = false, zoom = 1 }) {
  const { format, pages } = document;
  const copy = labels[locale.split('-')[0]] || labels.en;
  const Icon = icons[format];
  const sheet = format === 'xlsx';
  const [index, setIndex] = useState(0);
  const [batch, setBatch] = useState(0);
  const surface = useRef(null);
  const id = useId();
  const page = pages[index];
  // Keep large and very wide sheets navigable without rendering the entire
  // workbook as a single grid. Cells retain their original row/column labels.
  const count = sheet ? Math.min(100, Math.floor(3200 / Math.max(1, page.columns.length))) : 1;
  const total = sheet ? Math.ceil(page.rows.length / count) : pages.length;
  const current = sheet ? batch : index;
  const change = sheet ? setBatch : setIndex;
  const number = new Intl.NumberFormat(locale);
  const label = t('Page {page} of {total}', { page: number.format(current + 1), total: number.format(total) });
  useEffect(() => { surface.current?.scrollTo(0, 0); }, [index, batch]);
  const slideKey = event => {
    if (format !== 'pptx' || event.altKey || event.metaKey || event.ctrlKey) return;
    const increment = event.key === 'PageDown' ? 1 : event.key === 'PageUp' ? -1 : 0;
    if (!increment) return;
    event.preventDefault();
    setIndex(value => Math.max(0, Math.min(value + increment, pages.length - 1)));
  };
  return <section className="file-office" data-format={format} data-compact={compact} aria-label={name}>
    <header className="office-bar">
      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
      {sheet || pages.length > 1
        ? <select aria-label={sheet ? copy.sheet : copy.slide} value={index} aria-controls={id}
          onChange={event => { setBatch(0); setIndex(Number(event.target.value)); }}>
          {pages.map((item, i) => <option key={i} value={i} dir="auto">{sheet ? item.name : copy.slide + ' ' + number.format(i + 1)}</option>)}
        </select>
        : <span>{copy[format]}</span>}
      {total > 1 && <div className="office-pager">
        <button type="button" aria-label={t('Previous page')} aria-controls={id} disabled={!current} onClick={() => change(current - 1)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <span aria-live="polite" aria-atomic="true">{label}</span>
        <button type="button" aria-label={t('Next page')} aria-controls={id} disabled={current === total - 1} onClick={() => change(current + 1)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>}
    </header>
    <div ref={surface} id={id} className="office-viewport" role="region" aria-label={sheet ? page.name : copy[format]}
      tabIndex={0} onKeyDown={slideKey} style={{ '--office-zoom': zoom, '--office-ratio': document.ratio }}>
      {sheet ? <Worksheet page={page} start={batch * count} count={count} copy={copy} />
        : <article className="office-paper" key={index}><Page blocks={page.blocks} copy={copy} /></article>}
    </div>
    <footer>{sheet && <span>{copy.xlsx} · </span>}{copy.note}</footer>
  </section>;
}
