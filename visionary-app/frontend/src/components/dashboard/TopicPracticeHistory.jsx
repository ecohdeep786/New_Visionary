import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, TrendingUp } from 'lucide-react';
import { useHydrated } from '@/hooks/useHydrated';
import { dateLocale } from '@/lib/datetime';
import { attemptSummary, groupAttempts, topicAttempts, topicSummary } from '@/lib/topicAttempts';
import { topicPracticeCopy } from '@/lib/topicPracticeCopy';
import { examplePath } from '@/lib/curriculumLinks';
import ProductAction from '@/components/ui/ProductAction';
import './topic-practice.css';

function practiceLink(row) {
  return examplePath('practice', row.nodeId, { teach: row.locale, lab: row.model === 'trolley' ? 'trolley' : '' });
}

export function usePracticeRecords(accountId, workspaceId) {
  const hydrated = useHydrated();
  const [, changed] = useState(0);
  useEffect(() => {
    const refresh = () => changed(value => value + 1);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return hydrated && accountId && workspaceId ? topicAttempts(accountId, workspaceId) : [];
}

export function PracticeConcepts({ row, t }) {
  const demonstrated = row.answers.filter(item=>item.first).map(item=>item.concept);
  const corrected = row.answers.filter(item=>item.passed && !item.first).map(item=>item.concept);
  const missed = row.answers.filter(item=>!item.passed);
  if (!row.answers.length) return null;
  return <dl className="tp-concepts">
    {missed.length > 0 && <div><dt>{t('Worth reviewing')}</dt><dd>{missed.map(item => item.concept).join(', ')}</dd></div>}
    {corrected.length > 0 && <div><dt>{t('Corrected on retry')}</dt><dd>{corrected.join(', ')}</dd></div>}
    {demonstrated.length > 0 && <div><dt>{t('Correct on the first try')}</dt><dd>{demonstrated.join(', ')}</dd></div>}
  </dl>;
}

export function PracticeTrend({ attempts, t }) {
  const { improvement, recurring } = topicSummary(attempts);
  return <>
    {improvement !== null && <p className="tp-trend" data-gain={improvement > 0 || undefined}>
      {improvement > 0 && <TrendingUp size={18} aria-hidden="true" />}
      {improvement === 0 ? t('No change since the previous attempt')
      : t('{value} percentage points since the previous attempt', { value: (improvement > 0 ? '+' : '') + improvement })}</p>}
    {recurring.length > 0 && <p><strong>{t('Missed in multiple attempts')}</strong> · {recurring.map(m => m.concept + ' (' + m.count + ')').join(', ')}</p>}
  </>;
}

function Attempt({ row, number, format, t }) {
  const { first, attempted, total, accuracy } = attemptSummary(row);
  return <li><details className="v-details tp-attempt">
    <summary>
      <span className="tp-attempt-label">
        <span>{t('Attempt {n}', { n: number })}</span>
        <time dateTime={new Date(row.updatedAt).toISOString()}>{format.format(row.updatedAt)}</time>
      </span>
      <span className="tp-attempt-score">{row.completedAt ? accuracy+'%' : t('In progress')}</span>
    </summary>
    <div className="v-details-body">
      <p>{row.completedAt ? t('{count} of {total} correct on the first try', { count:first, total })
        : t('{count} of {total} answered', { count:attempted, total })}</p>
      <PracticeConcepts row={row} t={t} />
    </div>
  </details></li>;
}

export function PracticeDetails({ rows, locale, current = rows[0], inSession = false }) {
  if (!rows.length) return null;
  const t = topicPracticeCopy(locale);
  const format = new Intl.DateTimeFormat(dateLocale(locale), {dateStyle: 'medium', timeStyle:'short'});
  return <details className="tp-history v-details">
    <summary>{t('Practice history')} ({rows.length})</summary>
    <div className="v-details-body">
      {!inSession && <p className="v-muted">{t('Saved on this device')} · {t('Accuracy uses your first answer to each question.')}</p>}
      {groupAttempts(rows).map(attempts => {
        const [latest] = attempts;
        return <section key={latest.id}>
          {!inSession && <h3 dir="auto">{latest.subject} · {latest.topic}</h3>}
          {(!inSession || !current?.completedAt) && <PracticeTrend attempts={attempts} t={t} />}
          {latest.id !== current?.id && <Link className="v-action-link" to={practiceLink(latest)}>{t(latest.completedAt ? 'View results' : 'Resume practice')}<ArrowRight size={16} aria-hidden="true"/></Link>}
          <ol>{attempts.map((row,i) => <Attempt key={row.id} row={row} number={attempts.length-i} t={t} format={format} />)}</ol>
        </section>;
      })}
    </div>
  </details>;
}

export default function TopicPracticeHistory({ rows, locale }) {
  if (!rows.length) return null;
  const latest = rows.find(row => !row.completedAt) ?? rows[0];
  const { first, total } = attemptSummary(latest);
  const t = topicPracticeCopy(locale);
  return <section className="tp-overview" aria-labelledby="recent-topic-practice">
    <div className="tp-resume">
      <div>
        <p className="v-muted">{latest.subject} · {t(latest.completedAt ? 'Completed' : 'In progress')}</p>
        <h2 id="recent-topic-practice" dir="auto">{latest.topic}</h2>
        <p>{latest.completedAt ? t('{count} of {total} correct on the first try', { count:first, total })
          : t('Question {n} of {total}', { n:latest.cursor+1, total })}</p>
      </div>
      <ProductAction variant="primary" to={practiceLink(latest)}>{t(latest.completedAt ? 'View results' : 'Resume practice')}</ProductAction>
    </div>
    <PracticeDetails rows={rows} locale={locale} current={latest} />
  </section>;
}
