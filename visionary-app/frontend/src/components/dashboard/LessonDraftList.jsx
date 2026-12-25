import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import CourseArtwork from '@/components/ui/CourseArtwork';
import { dateLocale } from '@/lib/datetime';
import { preparationLink } from '@/services/classroomClient';
import './lesson-drafts.css';

export default function LessonDraftList({ drafts, after, locale, t, labelledBy }) {
  const dates = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' });
  return <ul aria-labelledby={labelledBy} className="v-lesson-index lesson-draft-list">
    {drafts.map(row => <li key={row.id}>
      <Link className="v-preparation-row" to={preparationLink(row.id, after)}>
        <CourseArtwork title={row.title} />
        <span className="v-preparation-copy">
          <bdi data-type="item">{row.title}</bdi>
          <time dateTime={row.updatedAt} className="v-muted">
            {t('Edited {date}', { date: dates.format(new Date(row.updatedAt)) })}
          </time>
        </span>
        <ChevronRight size={18} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
      </Link>
    </li>)}
  </ul>;
}
