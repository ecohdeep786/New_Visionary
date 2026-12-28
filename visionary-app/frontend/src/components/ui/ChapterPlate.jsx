import { BookOpen } from 'lucide-react';
import { studyArt } from '@/lib/studyArt';
import { chapterDiagram } from '@/lib/courseOutline';

const plots = {
  relation: <><path d="M4 19H36M19 4V35" opacity=".4"/><path d="M5 33C21 33 19 6 35 6"/><circle r="2.7" cx="19" cy="21" fill="currentColor"/></>,
  algebra: <><path d="M5 6 35 34M5 34 35 6M20 4V36" opacity=".45"/><path d="M5 7Q20 61 35 7"/><circle r="2" cx="20" cy="34" fill="currentColor"/></>,
  integral: <><path d="M5 30Q15 29 18 18T32 6V30Z" fill="currentColor" opacity=".23"/><path d="M5 5V30H36M5 30Q15 29 18 18T32 6M32 6V30"/></>,
  vector: <><path d="M20 5V23L4 31M20 23 34 32" opacity=".45"/><path d="M20 23 34 9M27 9H34V16M7 12 20 23M7 19V12H14"/></>,
  linear: <><path d="M6 5V33H36M8 9 31 32M6 20 34 13"/><path d="M6 20 17 17 31 32H6Z" fill="currentColor" opacity=".25"/></>,
  probability: <><path d="M4 31H36"/><path d="M4 30C15 30 12 8 20 8S25 30 36 30"/><path d="M16 17V30M20 11V30M24 17V30" opacity=".5"/></>,
  matrix: <><path d="M10 6H6V34H10M30 6H34V34H30"/>{[12,20,28].map(y=><path key={y} d={'M13 '+y+'h.1m7 0h.1m7 0h.1'} strokeWidth="3.8"/>)}</>,
  determinant: <><path d="M7 6V34M33 6V34M14 13 26 27M14 27 26 13"/><path d="M14 13h.1M26 13h.1M14 27h.1M26 27h.1" strokeWidth="5"/></>,
  charge: <><path d="M4 20C4 0 36 0 36 20S4 40 4 20" opacity=".62"/><path d="M5 20H14M9.5 15.5V24.5M26 20H35M15 14Q20 9 25 14M15 26Q20 31 25 26"/></>,
  capacitor: <path d="M4 20H16M16 8V32M24 8V32M24 20H36M4 10H11M7.5 6.5V13.5M29 10H36"/>,
  circuit: <path d="M4 27V12H9L11 7 15 17 19 7 23 17 27 7 30 12H36V27H23M23 23V31M17 20V34M17 27H4"/>,
  magnet: <><path d="M7 8V22A13 13 0 0 0 33 22V8H25V22A5 5 0 0 1 15 22V8Z"/><path d="M7 15H15M25 15H33"/></>,
  coil: <path d="M3 25C12 25 20 8 13 8S6 34 15 31 28 8 21 8 14 34 23 31 36 8 29 8 22 30 37 25"/>,
  wave: <><path d="M3 20H37M20 5V35" opacity=".45"/><path d="M3 20C9 -15 14 55 20 20S31 55 37 20"/></>,
  light: <><path d="M19 6 33 31H6Z" fill="currentColor" fillOpacity=".13"/><path d="M2 13 13 18H25L38 11M25 18H37M25 18 37 24"/></>,
  atom: <>{[0,60,120].map(i=><ellipse key={i} cx="20" cy="20" rx="17" ry="6" transform={'rotate('+i+' 20 20)'} />)}<circle cx="20" cy="20" r="2" fill="currentColor"/></>,
  dna: <path d="M10 4C10 19 30 21 30 36M30 4C30 19 10 21 10 36M11 9H29M15 15H25M15 25H25M11 31H29"/>,
  leaf: <path d="M5 35 26 14M10 30Q4 8 33 6Q33 34 10 30M16 24V15M16 24H24"/>,
  molecule: <><path d="M9 21 20 10 31 21 20 32Z"/>{[[9,21],[20,10],[31,21],[20,32]].map(([cx,cy])=><circle key={cx+'-'+cy} cx={cx} cy={cy} r="4" fill="currentColor"/>)}</>,
};

export default function ChapterPlate({ subject, title, number }) {
  const kind = studyArt({subject});
  const plot = plots[chapterDiagram(title, kind)];
  return <span className="chapter-plate" data-subject={kind} aria-hidden="true">
    {plot ? <svg viewBox="0 0 40 40" focusable="false" stroke="currentColor" strokeWidth="2.1"
      strokeLinecap="round" strokeLinejoin="round" fill="none">{plot}</svg> : number ?? <BookOpen className="chapter-book" strokeWidth={1.65} />}
  </span>;
}
