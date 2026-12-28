import ProductAction from '@/components/ui/ProductAction';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import { requestReference } from '@/lib/requestReference';

export default function ReadingPlaceHelp({ error, locale }) {
  const t = personalCurriculumCopy(locale);
  const reference = requestReference(error?.requestId);
  return <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-[var(--v-surface)] px-4 py-3">
    <div className="min-w-0 flex-[1_1_18rem]">
      <p className="text-[.9375rem] leading-relaxed">{t('We couldn’t verify your saved place. Your reading history is unchanged.')}</p>
      {reference && <p className="v-muted mt-1 text-sm">
        {t('Request reference')} <code className="select-all [overflow-wrap:anywhere]" dir="ltr" translate="no">{reference}</code>
      </p>}
    </div>
    <ProductAction variant="quiet" to="/dashboard/support">{t('Contact Support')}</ProductAction>
  </div>;
}
