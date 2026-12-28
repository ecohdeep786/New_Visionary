import { useId, useRef } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderInput } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { suggestedMove } from '@/lib/fileMoveSuggestion';
import './file-move-suggestion.css';

export default function FileMoveSuggestion({ items, accountId, workspaceId, parentId, recent, disabled, onReview, announce, t }) {
  const title = useId(), reason = useId();
  const trigger = useRef(null);
  const cache = useQueryClient();
  // A dismissal applies to the pair, never to the underlying file or its
  // Home visibility. Keep only bounded IDs in this account's memory.
  const queryKey = ['account', accountId, 'file-move-dismissals', workspaceId];
  const { data: hidden = [] } = useQuery({ queryKey, queryFn: skipToken, enabled: false, gcTime: 30 * 60 * 1000 });
  const suggestion = suggestedMove(items, { accountId, workspaceId, parentId, recent });
  if (!suggestion || hidden.includes(suggestion.key)) return null;
  const { item, folder, key } = suggestion;

  function keep(event) {
    const page = event.currentTarget.closest('.v-files-page');
    const keyboard = event.detail === 0;
    cache.setQueryData(queryKey, (keys = []) => [...keys, key].slice(-64));
    announce(t('Suggestion dismissed'), 'info', {
      label: t('Undo'),
      onClick() {
        cache.setQueryData(queryKey, (keys = []) => keys.filter(value => value !== key));
        if (keyboard) requestAnimationFrame(() => trigger.current?.focus());
      },
    });
    if (keyboard) requestAnimationFrame(() => page?.querySelector('.files-notice-action')?.focus());
  }

  return <section className="file-move-suggestion" aria-label={t('Suggested move')}>
    <FolderInput size={21} strokeWidth={1.7} aria-hidden="true" />
    <div className="file-move-copy">
      <strong id={title}>{t('Move “{name}” to “{folder}”?', { name: item.name, folder: folder.name })}</strong>
      <span id={reason}>{t(suggestion.recent ? 'The name matches a folder you used recently.' : 'The file name starts with this folder’s name.')}</span>
    </div>
    <div className="file-move-actions">
      <ProductAction variant="quiet" disabled={disabled} aria-describedby={title} onClick={keep}>{t('Keep here')}</ProductAction>
      <ProductAction ref={trigger} disabled={disabled} aria-describedby={title + ' ' + reason}
        onClick={() => onReview(item, folder.id, trigger.current)}>{t('Review move')}</ProductAction>
    </div>
  </section>;
}
