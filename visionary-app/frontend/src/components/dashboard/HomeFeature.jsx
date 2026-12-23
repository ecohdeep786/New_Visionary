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

// Reuse the same cover as Learn or Classes. The heading names the work.
export function HomeCover({ children }) {
  return <div className="home-book" aria-hidden="true">{children}</div>;
}
