import { cn } from '@/lib/utils';
import { subjectGlyphProfile } from '@/lib/subjectGlyph';

/* Original Visionary subject glyphs. Interface icons stay simplified, share
 * one stroke language and never carry text inside the SVG (HIG /icons and
 * /images: streamlined interface glyphs, rich artwork only for real content). */
const exact = new Map([
  ['reading', { id: 'reading', tone: 'blue' }],
  ['practice', { id: 'practice', tone: 'blue' }],
]);

const glyphs = {
  mathematics: <>
    <path d="M3.4 16.3V4M3.4 16.3h13.4" />
    <path d="M5.8 13.9c1.8-.7 2.4-6.9 4.5-6.9 2.2 0 2.4 5.4 4.5 3.6" />
    <circle cx="10.3" cy="7" r="1" fill="currentColor" stroke="none" />
  </>,
  physics: <>
    <ellipse cx="10" cy="10" rx="7.4" ry="2.8" transform="rotate(-32 10 10)" />
    <ellipse cx="10" cy="10" rx="7.4" ry="2.8" transform="rotate(32 10 10)" />
    <circle cx="10" cy="10" r="1.6" fill="currentColor" stroke="none" />
  </>,
  accountancy: <>
    <rect x="4" y="2.8" width="12" height="14.4" rx="2" />
    <path d="M7.3 6.9h5.4M7.3 10h5.4M7.3 13.1h3.3" />
  </>,
  biology: <>
    <path d="M4 16.2C4 9.5 7.6 5.3 15.8 4c-.4 8-4.1 12.2-11.8 12.2Z" />
    <path d="M4.4 15.8c2-3.7 4.5-6.1 7.9-8.3" />
  </>,
  business: <>
    <path d="m3.4 7.4 1.6-4h10l1.6 4" />
    <path d="M4.2 8.1v8.3h11.6V8.1" />
    <path d="M3.4 7.4c0 1.3 1.1 2 2.2 1.5.6.7 1.7.7 2.3 0 .6.7 1.7.7 2.3 0 .6.7 1.7.7 2.3 0 .6.7 1.7.7 2.3 0 1.1.5 2.2-.2 2.2-1.5H3.4Z" />
    <path d="M8.3 16.4v-3.7h3.4v3.7" />
  </>,
  chemistry: <>
    <path d="M7.4 2.8h5.2M8.3 2.8v4.4l-3.7 7.2c-.5.9.1 1.9 1.1 1.9h8.6c1 0 1.6-1 1.1-1.9l-3.7-7.2V2.8" />
    <path d="M6.2 12.5c1.8-1.1 3 .8 4.6.2 1-.4 1.9-.2 2.7.4" />
  </>,
  economics: <>
    <circle cx="7.6" cy="10.2" r="4.2" />
    <path d="M7.6 8.1v4.2M6.2 9.3h2.8M6.2 11.1h2.8" />
    <path d="M12.8 6.2h4M15 4.3l2 1.9-2 1.9M17.2 13.8h-4M15 11.9l-2 1.9 2 1.9" />
  </>,
  social: <>
    <circle cx="10" cy="10" r="6.7" />
    <ellipse cx="10" cy="10" rx="2.9" ry="6.7" />
    <path d="M3.5 7.6h13M3.5 12.4h13" />
  </>,
  history: <>
    <path d="M3.5 8 10 4l6.5 4H3.5Z" />
    <path d="M5.2 8v6M8.4 8v6M11.6 8v6M14.8 8v6M4 16h12" />
  </>,
  civics: <>
    <path d="M10 4v12M6.5 16.2h7M4 7h12" />
    <path d="M6.5 7 3.9 12h5.2L6.5 7ZM13.5 7l-2.6 5h5.2l-2.6-5Z" />
  </>,
  computer: <>
    <path d="m7.2 6.2-3.7 3.8 3.7 3.8M12.8 6.2l3.7 3.8-3.7 3.8M11.2 4.8 8.8 15.2" />
  </>,
  language: <>
    <path d="M3.6 5.4h8.2a1.4 1.4 0 0 1 1.4 1.4v3.6a1.4 1.4 0 0 1-1.4 1.4H8.1L5.6 13.8v-2H4.3a1.2 1.2 0 0 1-1.2-1.2V5.9a.5.5 0 0 1 .5-.5Z" />
    <path d="M14.2 8.4h1.4a1.2 1.2 0 0 1 1.2 1.2v4.2a1.2 1.2 0 0 1-1.2 1.2h-1.1l-1.9 1.4v-1.8" />
  </>,
  psychology: <>
    <path d="M10 4.2a4.2 4.2 0 0 0-4.2 4.2c0 1.3.6 2.4 1.5 3.1.4.3.6.8.6 1.3v2.1h4.6v-1.5c0-.7.3-1.3.8-1.8A4.2 4.2 0 0 0 10 4.2Z" />
    <path d="M8.4 16.8h3.2M9 8.8c.2-.9 1.9-1 2 0 .1.7-.8 1.1-1 1.8" />
  </>,
  arts: <>
    <path d="M10 3.4a6.6 6.6 0 1 0 0 13.2c1 0 1.5-.8 1.1-1.7-.4-.9.2-1.8 1.2-1.8h1.1a3.2 3.2 0 0 0 3.2-3.2A6.7 6.7 0 0 0 10 3.4Z" />
    <circle cx="6.8" cy="9.3" r=".8" fill="currentColor" stroke="none" />
    <circle cx="9.2" cy="6.7" r=".8" fill="currentColor" stroke="none" />
    <circle cx="12.2" cy="7.4" r=".8" fill="currentColor" stroke="none" />
  </>,
  music: <>
    <path d="M8 14.2V6.1l7-1.4v7.6" />
    <circle cx="6.4" cy="14.4" r="1.9" />
    <circle cx="13.4" cy="12.5" r="1.9" />
  </>,
  physical: <>
    <path d="M6.5 7.2v5.6M4.8 8v4M13.5 7.2v5.6M15.2 8v4M6.5 10h7" />
  </>,
  home: <>
    <path d="M10 16.8v-5.9M10 11.1c-3.8 0-5.7-2-5.7-5.2 3.8 0 5.7 2 5.7 5.2ZM10 11.1c3.8 0 5.7-2 5.7-5.2-3.8 0-5.7 2-5.7 5.2Z" />
  </>,
  reading: <>
    <path d="M10 5.7C8.2 4.3 5.6 4.1 3.4 4.7v10.7c2.2-.6 4.8-.4 6.6 1 1.8-1.4 4.4-1.6 6.6-1V4.7c-2.2-.6-4.8-.4-6.6 1Z" />
    <path d="M10 5.7v10.7" />
  </>,
  practice: <>
    <path d="M15.4 8.2A5.6 5.6 0 1 0 15.6 12" />
    <path d="M15.8 4.6v3.8h-3.8" />
  </>,
  book: <>
    <path d="M4.4 4.2h8a2.2 2.2 0 0 1 2.2 2.2v9.4H6.2a1.8 1.8 0 0 1-1.8-1.8V4.2Z" />
    <path d="M4.4 13.9c0-1 .8-1.8 1.8-1.8h8.4" />
  </>,
};

export default function SubjectGlyph({ subject = '', glyph, tone, className }) {
  const profile = glyph ? (exact.get(glyph) ?? { id: 'book', tone: 'neutral' }) : subjectGlyphProfile(subject);
  return <span className={cn('v-subject-glyph', className)} data-tone={tone ?? profile.tone} data-glyph={profile.id} aria-hidden="true">
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" focusable="false">
      {glyphs[profile.id] ?? glyphs.book}
    </svg>
  </span>;
}
