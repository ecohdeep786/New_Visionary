import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, LibraryBig } from 'lucide-react';
import CourseArtwork from '@/components/ui/CourseArtwork';
import { useTeachingSubjects } from '@/hooks/useTeachingSubjects';
import { useRetryDelay } from '@/hooks/useRetryDelay';
import { classroomLink } from '@/services/classroomClient';
import { curriculumCatalogParams } from '@/services/classroomCurriculum';
import { classroomCopy } from '@/lib/classroomCopy';
import { teacherText } from '@/lib/teacherTools';
import { subjectCopy } from '@/lib/subjectCopy';
import { ProgressLine } from './SubjectProgress';

const library = '/dashboard/library';

function destination(subject) {
  const { release, title, firstTopicId, classId } = subject;
  if (!release) return classId ? classroomLink(classId, { tab: 'assignments' }) : library;
  // Only public curriculum terms go to the catalogue. Never send a teacher's
  // profile preferences or a class label as a search query.
  return library + '?' + curriculumCatalogParams({ releaseId: release.id,
    ...(title.length <= 100 ? { query: title } : { topicId: firstTopicId }) });
}

export function TeachingLine({ subject, locale }) {
  const text = subjectCopy(locale);
  const linked = subject.topicCount > 0;
  const metric = linked ? { value: subject.assignedCount, max: subject.topicCount }
    : subject.publishedCount != null && subject.assignmentCount > 0
      ? { value: subject.publishedCount, max: subject.assignmentCount } : null;
  if (linked && metric.max === 1) {
    const assigned = metric.value === 1;
    return <ProgressLine name={subject.title} locale={locale} label={text(assigned ? 'assigned' : 'drafted')}
      value={assigned ? 2 : 1} max={2} />;
  }
  const label = !metric ? text(subject.classId ? 'openClass' : subject.inLibrary ? 'start' : 'choose')
    : linked ? text('topics', metric) : metric.max === 1 ? text(metric.value ? 'publishedOne' : 'draftOne')
      : text('published', metric);
  if (!metric) return <span className="ts-library">{label}<ChevronRight size={15} aria-hidden="true"/></span>;
  return <ProgressLine name={subject.title} locale={locale} label={label} {...metric} />;
}

function subtitle(subject, t) {
  const { release, className } = subject;
  if (!release) return className;
  const grade = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(release.grade)?.[1];
  return [release.board, grade ? t('Class {number}', { number: grade }) : release.grade, release.exam,
    release.academicYear].filter(Boolean).join(' · ');
}

export default function TeachingSubjects({ scope, home, lessons, restricted = false }) {
  const { locale } = scope;
  const { subjects, pending, partial, failed, retry, retryAt, retrying } = useTeachingSubjects(scope, home, lessons);
  const { waiting } = useRetryDelay(retryAt);
  const text = subjectCopy(locale);
  const t = classroomCopy(locale);
  const [expanded, setExpanded] = useState(false);
  const more = subjects.length > 2;
  const visible = expanded ? subjects : subjects.slice(0, 2);
  const browse = <Link className="v-action-link" to={library}>{text('library')}<ChevronRight size={16} aria-hidden="true" /></Link>;
  return <section className="teaching-subjects" aria-labelledby="teaching-subjects-heading">
    <header>
      <h2 id="teaching-subjects-heading">{text(subjects.length === 1 ? 'oneSubject' : 'teaching')}</h2>
      {more ? <button className="v-action-link" type="button" aria-expanded={expanded}
        aria-controls="teaching-subject-cards" onClick={() => setExpanded(value => !value)}>
        {text(expanded ? 'fewer' : pending || partial ? 'more' : 'all', { max: subjects.length })}
        <ChevronDown size={16} aria-hidden="true" />
      </button> : subjects.length > 0 && browse}
    </header>
    {subjects.length > 0 && <ul id="teaching-subject-cards" className="teaching-subject-grid">
      {visible.map(subject => {
        const detail = subtitle(subject, t);
        return <li key={subject.key}>
          <Link className="teaching-subject-card" to={restricted ? '/dashboard/ask?plan=1' : destination(subject)}
            state={restricted ? {planSubject:subject.title} : undefined}>
            <CourseArtwork subject={subject.title} />
            <span className="teaching-subject-copy">
              <strong dir="auto">{subject.title}</strong>
              {detail && <span dir="auto">{detail}</span>}
              {restricted ? <span className="ts-library">
                {teacherText(locale,'Plan a lesson','पाठ की योजना बनाएँ','পাঠ পরিকল্পনা করুন')}<ChevronRight size={15} aria-hidden="true"/>
              </span> : <TeachingLine subject={subject} locale={locale} />}
            </span>
          </Link>
        </li>;
      })}
    </ul>}
    {expanded && more && <div className="teaching-browse">{browse}</div>}
    {!pending && !failed && !partial && !subjects.length && <Link className="teaching-subject-start" to={library}>
      <LibraryBig size={24} aria-hidden="true" /><span><strong>{text('choose')}</strong>{text('plan')}</span>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>}
    {restricted ? null : failed ? <p role="status">{text('failed')} {retry && <button type="button" className="v-action-link" disabled={waiting || pending || retrying} onClick={retry}>{text('retry')}</button>}</p>
      : pending && !subjects.length ? <p role="status">{text('loading')}</p>
        : partial && !pending && <p>{text('partial')}</p>}
  </section>;
}
