import { useId } from 'react';
import { homeDate } from '@/lib/homeAgenda';
import { dateLocale } from '@/lib/datetime';
import './home-feature.css';

export function HomeHeading({ locale, children }) {
  const today = new Date();
  const date = homeDate(today);
  const label = new Intl.DateTimeFormat(dateLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' });
  const compact = new Intl.DateTimeFormat(dateLocale(locale), { weekday: 'short', day: 'numeric', month: 'short' });
  return <div className="home-heading">
    {children}
    <time className="sp-date" dateTime={date} suppressHydrationWarning>
      <span className="home-date-full" suppressHydrationWarning>{label.format(today)}</span>
      <span className="home-date-compact" suppressHydrationWarning>{compact.format(today)}</span>
    </time>
  </div>;
}

// Decorative only. The real subject, classroom or activity is supplied by the
// calling surface. Keep the title and all controls outside the illustration.
export function HomeCover({ children }) {
  const id = useId();
  return <div className="home-cover" aria-hidden="true">
    <svg className="home-contours" viewBox="0 0 600 260" preserveAspectRatio="none" focusable="false">
      {Array.from({ length: 19 }, (_, i) => <path key={i}
        d={`M0 ${293 - i * 5} C170 ${314 - i * 12},260 ${-70 + i * 14},650 ${98 - i * 11}`} />)}
    </svg>
    <div className="home-still">
      <span className="home-paper" />
      <span className="home-book">{children}</span>
      <svg className="home-pencil" viewBox="0 0 16 192" focusable="false">
        <defs>
          <linearGradient id={id}>
            <stop stopColor="#b86319" />
            <stop offset=".13" stopColor="#ffc34c" />
            <stop offset=".38" stopColor="#ffdc7e" />
            <stop offset=".4" stopColor="#ffbd39" />
            <stop offset=".72" stopColor="#f6a11e" />
            <stop offset=".74" stopColor="#e98914" />
            <stop offset="1" stopColor="#b85c17" />
          </linearGradient>
          <linearGradient id={id + '-metal'}>
            <stop stopColor="#6c7484" />
            <stop offset=".24" stopColor="#fafcff" />
            <stop offset=".7" stopColor="#b3bdd2" />
            <stop offset="1" stopColor="#6f7683" />
          </linearGradient>
        </defs>
        <path d="M1 9V5Q1 1 5 1H11Q15 1 15 5V10Z" fill="#f28a74" />
        <path d="M1 163H15L8 191Z" fill="#edbd86" />
        <path d="M9 164H15L8 191Z" fill="#ca8b55" />
        <path d="M6 183H10L8 191Z" fill="#2d3543" />
        <path d="M1 20H15V164Q13 161 11 165Q8 162 5 165Q3 161 1 164Z" fill={`url(#${id})`} />
        <rect x=".5" y="9" width="15" height="14" rx="1" fill={`url(#${id}-metal)`} />
        <path d="M1 12H15M1 14H15M1 19H15M1 21H15" stroke="#353844" strokeOpacity=".26" />
      </svg>
    </div>
  </div>;
}
