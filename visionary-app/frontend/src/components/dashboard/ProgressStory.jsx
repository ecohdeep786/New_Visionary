import { BookOpen, BookOpenCheck, ClipboardCheck } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import './progress-story.css';

export default function ProgressStory({ locale, reading, practice }) {
  const t = connectedSurfaceCopy(locale);
  const { summary } = useExploreChecks();
  const confirmed = reading?.error || reading?.isPaused ? null : reading?.data;
  const places = confirmed && [confirmed.progress, ...(confirmed.previous ?? [])].filter(Boolean).length;
  const completeQueue = practice?.isSuccess && !practice.isError && !practice.isPaused &&
    !practice.currentPracticeUnavailable && !practice.hasNextPage;
  const practiceReady = completeQueue
    ? new Set([...practice.due, practice.currentPractice].filter(Boolean).map(item => item.id)).size
    : null;
  const readingTitle = confirmed?.progress?.title;
  const highlight = summary.weekCount > 0
    ? t('You checked {count} ideas this week with {correct} correct.', { count: summary.weekCount, correct: summary.weekCorrect }) +
      (summary.due.length > 0 ? ' ' + t('A check is ready to revisit in Practice.') : '')
    : readingTitle
      ? t('Your place in {title} is saved.', { title: readingTitle })
      : null;
  const metrics = [
    ...(confirmed ? [['places', BookOpen, t('Reading places'), places]] : []),
    ['checks', BookOpenCheck, t('Explore checks this week'), summary.weekCount],
    ...(completeQueue ? [['practice', ClipboardCheck, t('Practice ready'), practiceReady]] : []),
  ];
  const due = practiceReady > 0 || summary.due.length > 0;
  return <section className="progress-story" aria-labelledby="progress-story-title">
    <h2 id="progress-story-title" className="sr-only">{t('Learning overview')}</h2>
    <dl className="progress-story-metrics" data-count={metrics.length}>
      {metrics.map(([key, Icon, label, value]) => <div key={key} className="progress-story-metric">
        <dt><Icon size={18} aria-hidden="true" />{label}</dt>
        <dd>{new Intl.NumberFormat(locale).format(value)}</dd>
      </div>)}
    </dl>
    {highlight && <p className={summary.weekCount > 0 ? "progress-story-highlight" : "sr-only"}>{highlight}</p>}
    {(due || (!readingTitle && summary.weekCount > 0)) && <div className="progress-story-actions">
      <ProductAction variant="primary" to="/dashboard/practice">{t('Open Practice')}</ProductAction>
    </div>}
  </section>;
}
