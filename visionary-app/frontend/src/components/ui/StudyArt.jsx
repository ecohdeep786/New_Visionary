import {
  Atom, BookOpen, BookOpenText, Blocks, Brain, BriefcaseBusiness, CalendarDays, ChartColumn,
  ChartNoAxesCombined, ChartSpline, ClipboardCheck, CodeXml, Dumbbell, FilePenLine, FlaskConical,
  Globe, GraduationCap, House, Landmark, Languages, Leaf, LibraryBig, MessagesSquare, Music,
  Palette, ScrollText, Target, UsersRound, Calculator,
} from 'lucide-react';
import CourseArtwork from './CourseArtwork';
import { studyArt } from '@/lib/studyArt';

const symbols = {
  mathematics: ChartSpline, physics: Atom, accountancy: Calculator, biology: Leaf,
  business: BriefcaseBusiness, chemistry: FlaskConical, economics: ChartNoAxesCombined,
  literature: BookOpenText, geography: Globe, history: ScrollText, home: House,
  civics: Landmark, psychology: Brain, sociology: UsersRound, computer: CodeXml,
  language: Languages, arts: Palette, sports: Dumbbell, music: Music,
  library: LibraryBig, classes: GraduationCap, ask: MessagesSquare, prepare: FilePenLine,
  insights: ChartColumn, growth: Target, build: Blocks, practice: ClipboardCheck, calendar: CalendarDays,
};

// Keep the visible title and counts in the link. The symbol is a second cue.
export default function StudyArt({ subject, title, activity, featured = false, children }) {
  const art = studyArt({ subject, title, activity });
  if (art === 'library' && children) return children;
  if (featured && art !== 'library' && art !== activity && ['library', 'prepare', 'build'].includes(activity || 'library')) {
    return <span className="study-art course-feature" data-art={art} aria-hidden="true">
      <CourseArtwork subject={subject} title={title} />
    </span>;
  }
  const key = featured && activity && activity !== 'library' ? activity : art;
  const Symbol = Object.hasOwn(symbols, key) ? symbols[key] : BookOpen;
  return <span className="study-art" data-art={key} aria-hidden="true">
    <Symbol strokeWidth={1.8} focusable="false" />
  </span>;
}
