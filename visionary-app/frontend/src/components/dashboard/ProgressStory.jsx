import { BookOpen, BookOpenCheck, ClipboardCheck } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import './progress-story.css';

export default function ProgressStory({ locale, reading, practice }) {
  const t = connectedSurfaceCopy(locale);
  const { summary } = useExploreChecks();
  const confirmed = reading?.error ? null : reading?.data;
  const places = confirmed && [confirmed.progress, ...(confirmed.previous ?? [])].filter(Boolean).length;
  const practiceReady = (practice?.due?.length ?? 0) + (practice?.currentPractice ? 1 : 0);
  const readingTitle = confirmed?.progress?.title;
  const highlight = summary.weekCount > 0
    ? t('You checked {count} ideas this week with {correct} correct.', { count: summary.weekCount, correct: summary.weekCorrect }) +
      (summary.due.length > 0 ? ' ' + t('A check is ready to revisit in Practice.') : '')
    : readingTitle
      ? t('Your place in {title} is saved. Try a short check to turn reading into evidence.', { title: readingTitle })
      : confirmed && t('No learning recorded this week yet.');
  const metrics = [
    ...(confirmed ? [['places', BookOpen, t('Reading places'), places]] : []),
    ['checks', BookOpenCheck, t('Explore checks'), summary.weekCount],
    ['practice', ClipboardCheck, t('Practice ready'), practiceReady],
  ];
  return <section className="v-card progress-story" aria-labelledby="progress-story-title">
    <p className="v-home-eyebrow">{t('This week')}</p>
    <h2 id="progress-story-title">{t('Your week in learning')}</h2>
    <dl className="progress-story-metrics" data-count={metrics.length}>
      {metrics.map(([key, Icon, label, value]) => <div key={key} className="progress-story-metric">
        <dt><Icon size={18} aria-hidden="true" />{label}</dt>
        <dd>{new Intl.NumberFormat(locale).format(value)}</dd>
      </div>)}
    </dl>
    {highlight && <p className="progress-story-highlight">{highlight}</p>}
    <p className="progress-story-note">{t('Explore checks are self-checks saved on this device. They are not grades.')}</p>
    <div className="progress-story-actions">
      <ProductAction variant="primary" to="/dashboard/practice">{t('Open Practice')}</ProductAction>
      <ProductAction variant="quiet" to="/dashboard/learn">{t('Continue learning')}</ProductAction>
    </div>
  </section>;
}
