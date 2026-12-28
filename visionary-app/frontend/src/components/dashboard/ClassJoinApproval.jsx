import ProductAction from '@/components/ui/ProductAction';
import { useJoinApproval } from './classJoinRequests';

export default function ClassJoinApproval({ t, disabled, className = '', ...props }) {
  const { count, confirming, changed, submit, cancel } = useJoinApproval(props);
  const { action, requests } = props;
  if (!count) return null;
  return <div className={`v-classroom-actions ${className}`}>
    {changed && <span role="status">{t('Join requests changed. Review the list again.')}</span>}
    <ProductAction variant="primary" disabled={disabled || action.readOnly || requests.isFetching}
      busy={action.busy} onClick={submit}>
      {!confirming ? t('Review requests') : count === 1 ? t('Approve 1 request') : t('Approve {number} requests', { number: count })}
    </ProductAction>
    {confirming && <ProductAction disabled={action.busy} onClick={cancel}>{t('Cancel')}</ProductAction>}
  </div>;
}
