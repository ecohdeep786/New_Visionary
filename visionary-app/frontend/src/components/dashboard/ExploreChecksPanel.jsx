import { Link } from 'react-router-dom';
import { BookOpenCheck, ChevronRight, RotateCcw } from 'lucide-react';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { exploreCheckLink } from '@/lib/exploreChecks';
import './explore-checks.css';

const copyByLocale = {
  en: {
    title: 'From your Explore checks', device: 'Saved on this device',
    due: '{count} check ready to revisit', duePlural: '{count} checks ready to revisit',
    recent: 'Your latest self-checks', empty: 'No Explore checks yet.',
    again: 'Try again', review: 'Review check', correct: 'Correct', revisit: 'Revisit',
    subject: 'Subject',
  },
  hi: {
    title: 'आपकी Explore जाँचों से', device: 'इस डिवाइस पर सहेजा गया',
    due: '{count} जाँच दोबारा देखने के लिए तैयार है', duePlural: '{count} जाँचें दोबारा देखने के लिए तैयार हैं',
    recent: 'आपकी हाल की आत्म-जाँचें', empty: 'अभी कोई Explore जाँच नहीं है।',
    again: 'फिर कोशिश करें', review: 'जाँच देखें', correct: 'सही', revisit: 'फिर देखें',
    subject: 'विषय',
  },
  bn: {
    title: 'আপনার Explore যাচাই থেকে', device: 'এই ডিভাইসে সংরক্ষিত',
    due: '{count}টি যাচাই আবার দেখার জন্য প্রস্তুত', duePlural: '{count}টি যাচাই আবার দেখার জন্য প্রস্তুত',
    recent: 'আপনার সাম্প্রতিক স্ব-যাচাই', empty: 'এখনও কোনো Explore যাচাই নেই।',
    again: 'আবার চেষ্টা করুন', review: 'যাচাই দেখুন', correct: 'সঠিক', revisit: 'আবার দেখুন',
    subject: 'বিষয়',
  },
};

export default function ExploreChecksPanel({ limit = 4, className = '', locale = 'en' }) {
  const { summary } = useExploreChecks();
  const t = copyByLocale[locale] || copyByLocale.en;
  if (!summary.total) return null;
  const rows = (summary.due.length ? summary.due : summary.recent).slice(0, limit);
  const heading = summary.due.length
    ? (summary.due.length === 1 ? t.due : t.duePlural).replace('{count}', String(summary.due.length))
    : t.recent;
  return <section className={`explore-checks-panel ${className}`.trim()} aria-labelledby="explore-checks-title">
    <header>
      <div>
        <p className="explore-checks-kicker">{t.device}</p>
        <h2 id="explore-checks-title">{t.title}</h2>
      </div>
      <p className="explore-checks-summary">{heading}</p>
    </header>
    <ul>
      {rows.map(item => {
        const due = !item.correct;
        const Icon = due ? RotateCcw : BookOpenCheck;
        return <li key={`${item.nodeId}:${item.example}`}>
          <Link to={exploreCheckLink(item.nodeId)} className="explore-checks-row">
            <span className="explore-checks-icon" data-due={due || undefined} aria-hidden="true"><Icon size={19} strokeWidth={1.75} /></span>
            <span className="explore-checks-copy">
              <strong dir="auto">{item.title}</strong>
              <span>{[item.subject, due ? t.revisit : t.correct].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="explore-checks-action">{due ? t.again : t.review}<ChevronRight size={16} aria-hidden="true" /></span>
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}
