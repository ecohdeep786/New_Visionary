import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { openPublishedStudy } from '@/services/learningResumeClient';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

export default function PublishedStudyEntry({ accountId, workspaceId, topicId, locale }) {
  const t = connectedSurfaceCopy(locale);
  const outline = useCurriculumOutline(accountId, workspaceId, topicId);
  const navigate = useNavigate();
  const command = useRef(null);
  const active = useRef(null);
  const [state, setState] = useState('ready');
  useEffect(() => () => active.current?.abort(), []);
  const edition = outline.data?.release?.manifestDigest;
  if (outline.data?.node?.kind !== 'topic' || !edition || outline.isError || outline.isPaused) return null;

  async function open() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    if (command.current?.edition !== edition) command.current = { edition, commandId: crypto.randomUUID() };
    setState('opening');
    try {
      const id = await openPublishedStudy({ accountId, workspaceId, topicId, ...command.current },
        () => firebaseAuth.currentProfile()?.id, controller.signal);
      if (!controller.signal.aborted) navigate('/dashboard/learn?' + new URLSearchParams({ session: id }));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error?.code === 'curriculum_source_changed') {
        command.current = null;
        setState('edition');
        await outline.refetch();
      } else {
        setState('retry');
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  return <ProductPanel className="mt-4 flex flex-wrap items-center justify-between gap-3" aria-labelledby="published-study-title">
    <h2 id="published-study-title" className="text-lg font-medium">{t('Study session')}</h2>
    <ProductAction variant="primary" busy={state === 'opening' || outline.isFetching && state === 'edition'} onClick={open}>
      {t(state === 'retry' ? 'Try again' : 'Open study session')}<ArrowRight size={16} aria-hidden="true" />
    </ProductAction>
    {state === 'edition' && <p role="alert" className="v-muted w-full">{t('The published edition changed. Open the current topic to continue.')}</p>}
    {state === 'retry' && <p role="alert" className="v-muted w-full">{t('The study session could not be opened. Try again.')}</p>}
  </ProductPanel>;
}
