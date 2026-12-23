import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { requestReference } from '@/lib/requestReference';
import { recoveryText } from '@/lib/readRecovery';

export default function RequestReference({ id, locale }) {
  const reference = requestReference(id);
  if (!reference) return null;
  return <details key={reference} className="request-details v-muted min-w-0">
    <summary>{recoveryText(locale, 'details')}</summary>
    <span>{accountUpdatesCopy(locale)('Request reference')}</span>{' '}
    <code className="select-all" translate="no">{reference}</code>
  </details>;
}
