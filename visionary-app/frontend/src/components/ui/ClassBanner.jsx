import { ClassQuill, coverFor } from './SubjectCover';
import { coverDesigns, coverImage } from '@/lib/classCover';

// These diagrams sit in a separate region from the editable title. The photo
// option uses the teacher's existing cropped image, with no external requests.
function Diagram({ kind, electric }) {
  if (kind === 'physics' && electric) return <>
    <g fill="none" stroke="currentColor" strokeWidth="1.5">
      {[1, -1].map(sign => <g key={sign} transform={'translate(0 100) scale(1 ' + sign + ')'}>
        <path d="M88 0 C-11 -133 363 -133 264 0" opacity=".68" />
        <path d="M88 0 C60 -85 292 -85 264 0" opacity=".87" />
        <path d="M88 0 C119 -47 233 -47 264 0" />
        <path d="M88 0 C12 -38 7 -101 58 -143 M264 0 C340 -38 345 -101 294 -143" opacity=".6" />
        <path d="M88 0 Q-18 -11 -56 -105 M264 0 Q370 -11 408 -105" opacity=".5" />
        <path d="M171 -40.25 180 -35.25 171 -30.25 M171 -68.75 180 -63.75 171 -58.75" strokeWidth="2.5" />
      </g>)}
      <path d="M-4 100H356" />
      <path d="M171 95 180 100 171 105" strokeWidth="2.5" />
    </g>
    <circle cx="88" cy="100" r="25" fill="#ffcd74" />
    <circle cx="264" cy="100" r="25" fill="#abf3ff" />
    <path d="M88 89V111M77 100H99M253 100H275" stroke="#113963" strokeWidth="4" strokeLinecap="round" />
  </>;
  if (kind === 'physics') return <g transform="translate(176 100)">
    {[0,60,120].map(angle => <g key={angle} transform={'rotate(' + angle + ')'}>
      <ellipse rx="120" ry="39" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx={angle === 60 ? -120 : 120} r="9" fill="#abf3ff" />
    </g>)}
    <circle r="23" fill="#ffd480" />
  </g>;
  if (kind === 'mathematics') return <>
    <path d="M0 100H352M176 0V200" opacity=".46" stroke="currentColor" strokeWidth="2" />
    {['M8 175Q176 -150 344 175','M8 25Q176 350 344 25'].map((d,i) =>
      <path d={d} key={i} fill="none" stroke={i ? '#aff8e5' : '#ffe3a4'} strokeWidth="4" />)}
    <circle cy="100" cx="62" r="7" fill="white" /><circle cy="100" cx="290" r="7" fill="white" />
  </>;
  if (kind === 'biology') return <g transform="translate(52 -6)">
    <path d="M36 180Q3 50 227 16Q233 201 36 180" fill="#8de3aa" />
    <path d="M8 201 218 28M38 177 49 97M83 140 104 58M131 100 151 41M43 173 163 164M91 134 198 116M149 87 216 73" fill="none" stroke="#12644e" strokeWidth="4"/>
  </g>;
  if (kind === 'language' || kind === 'reading') return <g transform="translate(55 -32) scale(2.14)">
    <ClassQuill />
  </g>;
  if (kind === 'chemistry') return <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round">
    <path d="M140 24H210M154 24V87L103 160Q93 179 123 179H229Q259 179 249 160L198 87V24"/>
    <path d="M146 119Q167 104 210 119L241 162Q246 170 226 170H123Q105 170 114 157Z" fill="#83f3dd" stroke="none"/>
    <circle cy="74" cx="176" r="9"/><circle cy="48" cx="235" r="14"/><circle cy="28" cx="270" r="6"/>
  </g>;
  if (['history','social','civics'].includes(kind)) return <g transform="translate(170 100) rotate(20)" stroke="currentColor" fill="none" strokeWidth="3">
    <circle r="87"/><ellipse rx="39" ry="87"/><path d="M-87 0H87M0 -110V109M-75 -43H75M-75 43H75"/>
  </g>;
  return <g transform="translate(45 14) rotate(-6 130 90)">
    <path d="M14 34Q74 28 130 65Q186 28 246 34V152Q180 147 130 170Q80 147 14 152Z" fill="#9ddbff" />
    <path d="M23 18Q84 12 130 50V157Q82 126 23 135ZM237 18Q176 12 130 50V157Q178 126 237 135Z" fill="#f7fbff" />
    <path d="M129 51V154M48 52Q80 50 105 68M48 78Q80 76 105 93M154 68Q184 47 213 52M154 93Q184 73 213 78" fill="none" stroke="#3573ad" strokeWidth="4" />
  </g>;
}

export default function ClassBanner({ room }) {
  const { cover, subject, name } = room;
  const automatic = !cover?.design || cover.design === 'auto' || !Object.hasOwn(coverDesigns, cover.design);
  const kind = automatic ? coverFor(subject || name || '') : cover.design;
  const photo = coverImage(cover?.photo);
  return <span className="class-banner" data-kind={kind} data-tint={cover?.tint} aria-hidden="true">
    {photo ? <img src={photo} alt="" /> :
      <svg viewBox="0 0 352 200" focusable="false" fill="none">
        <Diagram kind={kind} electric={automatic && /electr|charge|वैद्युत|তড়িৎ/i.test(name)} />
      </svg>}
  </span>;
}
