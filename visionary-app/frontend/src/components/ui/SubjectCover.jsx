import CourseArtwork from './CourseArtwork';
import StudyArt from '@/components/ui/StudyArt';
import { subjectGlyphProfile } from '@/lib/subjectGlyph';
import { learningArtworkProfile } from '@/lib/learningArtwork';
import { coverColor, coverDesigns, coverImage } from '@/lib/classCover';
import './subject-cover.css';

// The subject on the record is authoritative. Titles only help when it has no subject.
export function coverFor(label) {
  const { id } = subjectGlyphProfile(label);
  if (id !== 'book') return id;
  if (/भौतिक|পদার্থ|वैद्युत|তড়িৎ/u.test(label)) return 'physics';
  if (/जीव|জীব/u.test(label)) return 'biology';
  if (/अंग्रेज़ी|अंग्रेजी|हिंदी|हिन्दी|বাংলা|ইংরেজি/u.test(label)) return 'language';
  const art = learningArtworkProfile(label).id;
  return { mathematics: 'mathematics', 'social-science': 'social', science: 'chemistry' }[art] || 'book';
}

export function ClassQuill() {
  return <>
    <circle cx="62" cy="46" r="26" fill="#ffc78e" />
    <path d="M23 98Q27 43 92 21Q84 47 73 58L56 63L68 65Q52 81 23 98" fill="#fffbeb" />
    <path d="M21 104Q42 71 73 42" fill="none" stroke="#a63043" strokeWidth="2" />
  </>;
}

function Jacket({ subject }) {
  switch (subject) {
    case 'physics':
      return <>
        <circle cx="80" cy="30" r="68" fill="#439def" />
        <circle cx="7" cy="115" r="71" fill="#1154bd" />
        <g transform="translate(55 63) rotate(-30)" fill="none" stroke="#e9f9ff" strokeWidth="1.6">
          {[0, 60, 120].map(angle => <ellipse key={angle} rx="39" ry="14" transform={'rotate(' + angle + ')'} />)}
          <circle r="7" fill="#fff" />
          <circle cx="-39" r="4" fill="#a2f9ef" />
          <circle cx="12" cy="28" r="3.5" fill="#ffda80" />
        </g>
      </>;
    case 'mathematics':
      return <>
        <path d="M0 0H100V46L0 96Z" fill="#8371ef" />
        <path d="M0 112 100 12V126H0Z" fill="#5236b7" />
        <g fill="none" stroke="#fff" strokeWidth="1.15">
          {Array.from({ length: 10 }, (_, i) =>
            <path key={i} d={'M14 ' + (105 - i * 6) + ' Q55 ' + (95 - i * 13) + ' 94 ' + (17 + i * 8)} />)}
        </g>
        <circle cx="71" cy="29" r="9" fill="#ffe1a5" />
      </>;
    case 'biology':
      return <>
        <path d="M10 135C-2 56 52 18 108 13C108 90 72 130 10 135" fill="#56bd91" />
        <path d="M-2 0Q66 17 57 76Q7 74-2 0" fill="#8edba6" />
        <path d="M8 127Q46 62 102 20M41 80 42 39M60 61 65 28M29 95 84 85M50 72 93 57" fill="none" stroke="#e4ffe6" strokeWidth="2" />
        <path d="M100 81Q53 86 32 132H100Z" fill="#116551" />
      </>;
    case 'language':
    case 'reading':
      return <>
        <path d="M0 0H100V60L0 96Z" fill="#ed7967" />
        <ClassQuill />
      </>;
    case 'chemistry':
      return <>
        <circle cx="80" cy="96" r="80" fill="#339db5" />
        <path d="M0 90Q25 68 52 87T105 80V126H0" fill="#066680" />
        <path d="M45 28V54L25 89Q20 100 33 100H78Q91 100 85 89L65 54V28M40 28H70" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M43 67Q52 72 68 67L81 91Q83 96 77 96H33Q28 96 30 90Z" fill="#92eed7" />
        <g fill="#fff"><circle cx="51" cy="76" r="3" /><circle cx="58" cy="57" r="3" /><circle cx="75" cy="19" r="4" /></g>
      </>;
    case 'history':
    case 'social':
    case 'civics':
      return <>
        <circle cx="77" cy="21" r="55" fill="#ffb558" />
        <path d="M0 91 100 36V126H0" fill="#b14b23" />
        <g transform="translate(55 64) rotate(-26)" fill="none" stroke="#fff3db" strokeWidth="1.8">
          <circle r="35" /><ellipse rx="16" ry="35" /><path d="M-35 0H35M0-35V35M-29-19Q0-10 29-19M-29 19Q0 10 29 19" />
        </g>
      </>;
    default:
      return <>
        <circle cx="78" cy="38" r="61" fill="#607cbb" />
        <path d="M0 96 100 60V126H0" fill="#2b467e" />
        <path d="M24 41Q42 38 54 50Q68 38 85 41V85Q70 83 54 94Q39 83 24 85Z" fill="#f6f8ff" />
        <path d="M54 50V94M30 54Q40 53 48 59M60 59Q67 53 79 54M30 63Q40 62 48 68M60 68Q67 62 79 63" stroke="#607cbb" strokeWidth="2" fill="none" />
      </>;
  }
}

export default function SubjectCover({ subject, title, cover, landscape = false, course = false }) {
  const photo = coverImage(cover?.photo);
  if (photo) return <span className="subject-cover" data-jacket="photo" aria-hidden="true">
    <img src={photo} alt="" width={200} height={252} className="h-full w-full object-cover" />
  </span>;
  if (course && !cover) return <CourseArtwork subject={subject} title={title} />;
  // A teacher's chosen jacket, tint or photo takes precedence over the default artwork.
  if (landscape && (!cover?.design || cover.design === 'auto') && (!cover?.tint || cover.tint === 'auto')) {
    return <StudyArt subject={subject} title={subject ? undefined : title} activity={cover ? 'classes' : 'library'} />;
  }
  const kind = cover?.design !== 'auto' && Object.hasOwn(coverDesigns, cover?.design)
    ? cover.design : coverFor(subject || title || '');
  return <span className="subject-cover" data-jacket={kind} aria-hidden="true" style={coverColor(kind, cover?.tint)}>
    <svg viewBox="0 0 100 126" focusable="false"><Jacket subject={kind} /></svg>
  </span>;
}
