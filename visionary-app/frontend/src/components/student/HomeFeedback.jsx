import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { HomeClassArtwork } from './HomeArtwork';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { classroomCopy } from '@/lib/classroomCopy';
import { classroomId, classroomLink } from '@/services/classroomClient';

// Returned work already appears in the assignment list for revision.
// Show only confirmed releases, with no inference about understanding.
export default function HomeFeedback({ items, locale }) {
  const [limit, setLimit] = useState(3);
  const rows = items.filter(item => item.state === 'graded' && item.workMark !== 'excused'
    && !item.row?.error && !item.row?.failed && classroomId(item.row?.classId)
    && classroomId(item.assignmentId) && classroomId(item.submissionId));
  if (!rows.length) return null;
  const t = connectedSurfaceCopy(locale);
  return <section className="sp-section" aria-labelledby="student-feedback-title">
    <div className="sp-section-head">
      <h2 id="student-feedback-title" className="sp-section-title">{t('Feedback ready')}</h2>
      <Link className="sp-section-link" to="/dashboard/classes">
        {classroomCopy(locale)('All classes')}<ChevronRight size={16} aria-hidden="true" />
      </Link>
    </div>
    <ul className="sp-group">
      {rows.slice(0, limit).map(({ assignmentId, submissionId, title, row }) =>
        <li key={submissionId}>
          <Link className="sp-row" to={classroomLink(row.classId, { assignment: assignmentId, submission: submissionId })}>
            <HomeClassArtwork room={row} />
            <span className="sp-row-main">
              <span className="sp-row-title" dir="auto">{title}</span>
              <span className="sp-row-meta" dir="auto">{row.name}</span>
            </span>
            <ChevronRight className="sp-row-chevron" size={18} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </li>)}
    </ul>
    {limit < rows.length && <button type="button" className="sp-section-link" onClick={() => setLimit(n => n + 3)}>
      {t('Show more')}
    </button>}
  </section>;
}
