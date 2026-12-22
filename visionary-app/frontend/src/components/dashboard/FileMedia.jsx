import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Captions, ChevronLeft, ChevronRight, FileText, RefreshCw, Search, X } from 'lucide-react';
import { cueTime, nativeCueText, readLocalCaptions } from '@/lib/fileCaptions';
import './file-media.css';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const copy = {
  en: {
    add: 'Add captions', replace: 'Replace captions', remove: 'Remove captions', captions: 'Captions',
    transcript: 'Transcript', search: 'Search transcript', empty: 'No matching captions',
    hint: 'Choose a WebVTT (.vtt) file up to 512 KB.', private: 'Private to this preview. Captions stay on this device.',
    invalid: 'Choose a valid UTF-8 WebVTT file with up to 2,000 cues and 512 KB.',
    failed: 'This file couldn’t play. Try again or download the original.', compact: 'Open Preview to add private captions.',
  },
  hi: {
    add: 'कैप्शन जोड़ें', replace: 'कैप्शन बदलें', remove: 'कैप्शन हटाएँ', captions: 'कैप्शन',
    transcript: 'प्रतिलिपि', search: 'प्रतिलिपि में खोजें', empty: 'कोई कैप्शन नहीं मिला',
    hint: '512 KB तक की WebVTT (.vtt) फ़ाइल चुनें।', private: 'कैप्शन सिर्फ़ इस पूर्वावलोकन में दिखेंगे और इसी डिवाइस पर रहेंगे।',
    invalid: '512 KB और 2,000 कैप्शन तक की मान्य UTF-8 WebVTT फ़ाइल चुनें।',
    failed: 'फ़ाइल नहीं चल सकी। फिर कोशिश करें या मूल फ़ाइल डाउनलोड करें।', compact: 'निजी कैप्शन जोड़ने के लिए पूर्वावलोकन खोलें।',
  },
  bn: {
    add: 'ক্যাপশন যোগ করুন', replace: 'ক্যাপশন বদলান', remove: 'ক্যাপশন সরান', captions: 'ক্যাপশন',
    transcript: 'প্রতিলিপি', search: 'প্রতিলিপিতে খুঁজুন', empty: 'মিল আছে এমন ক্যাপশন নেই',
    hint: '৫১২ KB পর্যন্ত WebVTT (.vtt) ফাইল বেছে নিন।', private: 'ক্যাপশন শুধু এই প্রিভিউতে দেখা যাবে এবং এই ডিভাইসেই থাকবে।',
    invalid: '৫১২ KB ও ২,০০০ ক্যাপশন পর্যন্ত একটি বৈধ UTF-8 WebVTT ফাইল বেছে নিন।',
    failed: 'ফাইলটি চালানো যায়নি। আবার চেষ্টা করুন বা মূল ফাইলটি ডাউনলোড করুন।', compact: 'ব্যক্তিগত ক্যাপশন যোগ করতে প্রিভিউ খুলুন।',
  },
};

function Transcript({ id, captions, current, duration, seek, locale, labels, t }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const list = useRef(null);
  const rows = useMemo(() => {
    const term = query.trim().toLocaleLowerCase(locale);
    return captions.filter(cue => !term || cue.text.toLocaleLowerCase(locale).includes(term));
  }, [captions, locale, query]);
  const size = 60;
  const pages = Math.ceil(rows.length / size);
  const numbers = new Intl.NumberFormat(locale);
  useEffect(() => { list.current?.scrollTo(0, 0); }, [page, query]);
  return <section id={id} aria-label={labels.transcript} className="file-transcript">
    <div className="file-transcript-tools">
      <label>
        <Search size={16} aria-hidden="true" />
        <input type="search" autoComplete="off" spellCheck={false} maxLength={140} placeholder={labels.search} aria-label={labels.search}
          value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
      </label>
      {pages > 1 && <div className="file-transcript-pages">
        <button type="button" aria-label={t('Previous page')} disabled={page === 0} onClick={() => setPage(page - 1)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <span aria-live="polite">{t('Page {page} of {total}', { page: numbers.format(page + 1), total: numbers.format(pages) })}</span>
        <button type="button" aria-label={t('Next page')} disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>}
    </div>
    {rows.length === 0 ? <p role="status">{labels.empty}</p> : <ol ref={list}>
      {rows.slice(page * size, (page + 1) * size).map(cue => <li key={cue.id}>
        <button type="button" aria-current={current.includes(cue) ? 'time' : undefined}
          disabled={!(cue.start < duration)} onClick={() => seek(cue)}>
          <time dateTime={'PT' + cue.start + 'S'}>{cueTime(cue.start, Math.floor(captions[cue.id - 1]?.start) === Math.floor(cue.start))}</time>
          <span dir="auto">{cue.text}</span>
        </button>
      </li>)}
    </ol>}
  </section>;
}

export default function FileMedia({ kind, file, name, t, locale = 'en', compact = false }) {
  const labels = copy[locale.split('-')[0]] || copy.en;
  const video = kind === 'video';
  const Media = video ? 'video' : 'audio';
  const player = useRef(null);
  const track = useRef(null);
  const input = useRef(null);
  const choose = useRef(null);
  const sequence = useRef(0);
  const id = useId();
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState(false);
  const [selection, setSelection] = useState(null);
  const [current, setCurrent] = useState([]);
  const [enabled, setEnabled] = useState(true);
  const [native, setNative] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const captions = selection?.file === file ? selection.cues : null;

  // The player owns its blob URL. Closing the preview, losing the grant or
  // switching account, workspace, file or revision unmounts the keyed player.
  useBrowserLayoutEffect(() => {
    const node = player.current;
    const url = URL.createObjectURL(file);
    node.src = url;
    return () => {
      sequence.current++;
      node.pause();
      node.removeAttribute('src');
      node.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useBrowserLayoutEffect(() => {
    const node = player.current;
    setNative(false);
    if (!video || !captions || !node.addTextTrack || typeof VTTCue !== 'function') return undefined;
    // A source-less <track> enters an error state in Chromium. Reuse one
    // in-memory TextTrack, removing every cue on replacement or disposal.
    let nativeTrack;
    const clear = () => {
      if (!nativeTrack) return;
      nativeTrack.mode = 'hidden';
      while (nativeTrack.cues?.length) nativeTrack.removeCue(nativeTrack.cues[nativeTrack.cues.length - 1]);
      nativeTrack.mode = 'disabled';
    };
    try {
      track.current ||= node.addTextTrack('captions', labels.captions, 'und');
      nativeTrack = track.current;
      for (const item of captions) {
        nativeTrack.addCue(new VTTCue(item.start, item.end, nativeCueText(item.text)));
      }
      nativeTrack.mode = 'showing';
      setNative(true);
    } catch {
      clear();
      return undefined;
    }
    const sync = () => setEnabled(nativeTrack.mode === 'showing');
    node.textTracks.addEventListener('change', sync);
    return () => {
      node.textTracks.removeEventListener('change', sync);
      clear();
    };
  }, [captions, labels.captions, video]);

  function updateActive(rows = captions) {
    const time = player.current?.currentTime;
    if (!rows || time === undefined) return;
    const active = rows.filter(cue => cue.start <= time && cue.end > time);
    setCurrent(old => active.length === old.length && active.every((item, i) => item === old[i]) ? old : active);
  }

  function clearCaptions() {
    sequence.current++;
    setSelection(null);
    setCurrent([]);
    setProblem(false);
    setExpanded(false);
    choose.current?.focus({ preventScroll: true });
  }

  async function selectCaptions(event) {
    const local = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!local) return;
    clearCaptions();
    const request = sequence.current;
    try {
      const rows = await readLocalCaptions(local);
      if (request !== sequence.current) return;
      const cues = rows.map((cue, index) => ({ ...cue, id: index }));
      setSelection({ file, cues });
      setEnabled(true);
      updateActive(cues);
    } catch {
      if (request === sequence.current) setProblem(true);
    }
  }

  function toggle() {
    if (native && track.current) track.current.mode = enabled ? 'hidden' : 'showing';
    setEnabled(!enabled);
  }
  function seek({ start, end }) {
    const node = player.current;
    if (!node || failed || !(start < duration)) return;
    // At a shared boundary Chromium can display both adjacent cues on a
    // paused frame. Seek just inside the requested cue.
    node.currentTime = start + Math.min(.001, (Math.min(end, duration) - start) / 2);
    updateActive();
  }
  function retry() {
    setFailed(false);
    player.current.load();
    requestAnimationFrame(() => player.current?.focus({ preventScroll: true }));
  }

  return <div className="file-media" data-kind={kind} data-compact={compact} data-expanded={expanded}>
    <Media ref={player} aria-label={name} controls playsInline={video} preload="metadata" hidden={failed}
      onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
      onDurationChange={event => setDuration(event.currentTarget.duration)}
      onTimeUpdate={() => updateActive()} onSeeked={() => updateActive()}
      onError={event => { if (event.currentTarget.error) { setFailed(true); setDuration(0); setCurrent([]); } }} />
    {failed && <div className="file-media-error" role="alert">
      <p>{labels.failed}</p>
      <button type="button" onClick={retry}><RefreshCw size={16} aria-hidden="true" />{t('Try again')}</button>
    </div>}
    {compact ? <p>{labels.compact}</p> : <>
      {captions && enabled && !native && !failed && <div aria-label={labels.captions} className="file-media-cues">
        {current.map(cue => <span key={cue.id} dir="auto">{cue.text}</span>)}
      </div>}
      <div className="file-media-tools">
        <input ref={input} type="file" hidden accept=".vtt,text/vtt" aria-label={labels.add} onChange={selectCaptions} />
        {captions && <>
          <button type="button" aria-pressed={enabled} onClick={toggle}>
            <Captions size={19} aria-hidden="true" />{labels.captions}
          </button>
          <button type="button" aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={() => setExpanded(!expanded)}>
            <FileText size={17} aria-hidden="true" />{labels.transcript}
          </button>
        </>}
        <button type="button" className={captions ? 'file-media-icon' : undefined} ref={choose} aria-describedby={id + '-private'} onClick={() => input.current?.click()}
          aria-label={captions ? labels.replace : labels.add} title={captions ? labels.replace : labels.add}>
          {captions ? <RefreshCw size={17} aria-hidden="true" /> : <><Captions size={19} aria-hidden="true" />{labels.add}</>}
        </button>
        {captions && <button type="button" className="file-media-icon" aria-label={labels.remove} title={labels.remove} onClick={clearCaptions}>
          <X size={18} aria-hidden="true" />
        </button>}
      </div>
      <p id={id + '-private'}>{!captions && labels.hint + ' '}{labels.private}</p>
      {problem && <p className="file-caption-error" role="alert">{labels.invalid}</p>}
      {expanded && captions && <Transcript id={id} captions={captions} current={current}
        duration={duration} seek={seek} labels={labels} t={t} locale={locale} />}
    </>}
  </div>;
}
