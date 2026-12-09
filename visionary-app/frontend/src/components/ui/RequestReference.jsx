import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { requestReference } from '@/lib/requestReference';

export default function RequestReference({ id, locale }) {
  const reference = requestReference(id);
  if (!reference) return null;
  return <p className="v-muted my-1 min-w-0 break-words text-xs">
    {accountUpdatesCopy(locale)('Request reference')} <code className="select-all" translate="no">{reference}</code>
  </p>;
}
