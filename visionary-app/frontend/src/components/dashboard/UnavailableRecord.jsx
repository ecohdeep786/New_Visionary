import { Link } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { useWorkspace } from '@/hooks/useWorkspace';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import { projectCopy } from '@/lib/projectCopy';
import { roomCopy } from '@/lib/roomCopy';

export default function UnavailableRecord({ area }) {
  const { ctx: { locale } } = useWorkspace();
  const t = area === 'project' ? projectCopy(locale) : primaryWorkspaceCopy(locale);
  const classroom = area === 'class';
  return <div className="flex flex-col items-center gap-4 p-8 py-20 text-center" lang={locale}>
    <BookOpen className="h-10 w-10 text-[#6e6e73]" aria-hidden="true" />
    <h1 className="text-xl font-medium">{t(classroom ? 'Class unavailable' : area === 'project' ? 'Project unavailable' : 'This topic is unavailable')}</h1>
    <p className="text-sm text-[#6e6e73]">{roomCopy(locale).unavailable}</p>
    <Link className="v-button" to={classroom ? '/dashboard/classes' : area === 'project' ? '/dashboard/build' : '/dashboard/learn'}>{t(classroom ? 'Back to classes' : area === 'project' ? 'Back to projects' : 'Back to Learn')}</Link>
  </div>;
}
