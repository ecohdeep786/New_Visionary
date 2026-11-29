import { useWorkspace } from '@/hooks/useWorkspace';
import { organizationCopy } from '@/lib/organizationCopy';
import { roomCopy } from '@/lib/roomCopy';
import Plans from './Plans';

export default function AccountPlans() {
  const { ctx: { role, locale } } = useWorkspace();
  if (role !== 'organization') return <Plans />;
  const t = key => organizationCopy(locale, key);
  return <div className="v-page" lang={locale}><header><h1 className="v-title">{t('Organization seats and billing')}</h1></header>
    <section className="v-card"><h2 className="text-lg font-medium">{t('Request seats')}</h2>
      <p className="v-muted mt-2" id="seat-service">{roomCopy(locale).unavailable}</p>
      <fieldset className="mt-4 grid max-w-xl gap-4" disabled aria-describedby="seat-service"><label className="text-sm">{t('Seats')}<input type="number" min="1" className="v-field mt-2" /></label>
        <button type="button" className="v-button primary justify-self-start">{t('Request seats')}</button></fieldset></section>
    <section className="v-card"><h2 className="text-lg font-medium">{t('Request history')}</h2><p className="v-muted mt-2">{roomCopy(locale).unavailable}</p></section>
  </div>;
}
