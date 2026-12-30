import { studyPosition } from '@/lib/subjectProgress';
import { subjectCopy } from '@/lib/subjectCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { savedStudyLabel } from '@/lib/learningSessionPresentation';
import './subject-progress.css';

export function ProgressLine({ name, label, value, max, description = label, locale, quiet, prefix }) {
  return <span className="course-progress" lang={locale} data-quiet={quiet || undefined}>
    {label && <span className="course-progress-label" aria-hidden={max > 0 || undefined}>
      {prefix && <><span>{prefix}</span>{' · '}</>}{label}
    </span>}
    {max > 0
      ? <progress aria-label={[name, description].filter(Boolean).join(' · ')}
          value={value} max={max} aria-valuetext={prefix ? prefix + ' · ' + label : label} />
      : <span className="course-progress-empty" aria-hidden="true" />}
  </span>;
}

export function SubjectProgress({ subject, progress, locale, fallback, current, provider }) {
  const text = subjectCopy(locale);
  const practice = progress.index?.subjects.get(subject.id);
  const position = progress.positions.get(subject.id);
  const reading = position && (current || !practice?.value);
  const data = reading ? position : practice;
  const metric = data ? text(reading ? 'chapter' : 'practice', data) : fallback;
  return <ProgressLine name={subject.title} locale={locale} {...data}
    label={[provider, metric].filter(Boolean).join(' · ')}
    description={data ? current ? text('chapter', data) : text(reading ? 'reading' : 'questions') : undefined} />;
}

// A saved step is a bookmark and is intentionally separate from practice.
// Use practice rounds only when this release has a matching track.
export function TopicProgress({ name, saved, index, topicId, locale }) {
  const practice = index?.topics.get(topicId);
  const text = subjectCopy(locale);
  const t = connectedSurfaceCopy(locale);
  const finished = saved?.practice === 'finished' || saved?.practice === 'review_due';
  if (practice && !finished) return <ProgressLine name={name} locale={locale}
    prefix={saved && savedStudyLabel(saved, t)} label={text('practice', practice)}
    description={text('questions')} {...practice} />;
  if (finished) return <ProgressLine name={name} locale={locale} label={savedStudyLabel(saved, t)} value={1} max={1} />;
  const position = studyPosition(saved, Boolean(index));
  const step = position?.value ? t('Step {number} of {total}', { number: position.value, total: position.max }) : null;
  return <ProgressLine name={name} locale={locale} quiet={!saved} {...position}
    prefix={saved && step && savedStudyLabel(saved, t)}
    label={step || (saved ? savedStudyLabel(saved, t) : text('newStudy'))} />;
}

export function TeachingTopicProgress({ teaching, releaseId, topic }) {
  const { locale, topics, pending, partial, failed } = teaching;
  const text = subjectCopy(locale);
  const state = topics.get(JSON.stringify([releaseId, topic.id]));
  const label = state === 'assigned' ? 'assigned' : state === 'draft' ? 'drafted' : 'start';
  return <ProgressLine name={topic.title} locale={locale} quiet={!state} label={(state || !(failed || pending)) && text(label)}
    value={state === 'assigned' ? 2 : state ? 1 : 0} max={state || !(pending || partial || failed) ? 2 : undefined} />;
}
