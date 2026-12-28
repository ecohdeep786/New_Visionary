import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { homeCopy } from '@/lib/homeCopy';
import { dateLocale } from '@/lib/datetime';

export default function HomePriority({ role, priority, locale, children }) {
  const copy = homeCopy(locale);
  return (
    <section className="v-home-priority" aria-labelledby="next-step-title" data-role={role}>
      <div className="v-home-priority-copy">
        <p className="v-home-priority-label"><Sparkles size={16} aria-hidden="true" />{copy("Next for you")}</p>
        <h2 id="next-step-title" lang={priority.titleLocale||locale}>{priority.title}</h2>
        <p className="v-muted">{priority.detail}</p>
        <div className="v-home-actions v-home-current-controls">
          <Link className="v-button primary" to={priority.action.path}>{priority.action.label}<ArrowRight size={18} aria-hidden="true"/></Link>
          <Link className="v-home-secondary" to={priority.alternative.path}>{priority.alternative.label}</Link>
        </div>
        <details className="v-home-reason"><summary>{copy("Why this?")}</summary><p>{priority.reason}</p><p>{priority.source}{priority.updatedAt && <> · <time dateTime={priority.updatedAt}>{new Date(priority.updatedAt).toLocaleDateString(dateLocale(locale))}</time></>}</p></details>
        {children}
      </div>
      <SpotIllustration subject={{student:"learn",teacher:"document",parent:"handshake",professional:"briefcase",organization:"community"}[role] || "compass"} className="v-home-priority-art" />
    </section>
  );
}
