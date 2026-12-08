import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import PortfolioVersion from '@/components/dashboard/PortfolioVersion';
import { careerCopy } from '@/lib/careerCopy';
import { careerAccessLost, portfolioKey, readPortfolio } from '@/services/careerClient';

export default function AccountPortfolio() {
  const { shareId } = useParams();
  const { account } = useAuth();
  const { ctx } = useWorkspace();
  const t = careerCopy(ctx.locale);
  const version = useQuery({
    queryKey: portfolioKey(account.id, shareId),
    queryFn: ({ signal }) => readPortfolio(account.id, shareId, () => firebaseAuth.currentProfile()?.id, undefined, signal),
    retry: false, refetchOnWindowFocus: 'always', refetchInterval: 10000,
  });
  const unavailable = careerAccessLost(version.error);
  return <div className="v-page grid gap-4" lang={ctx.locale}>
    <h1 className="v-title">{t('Shared portfolio')}</h1>
    {version.data && !version.isError && !version.isPaused
      ? <PortfolioVersion snapshot={version.data.snapshot} revision={version.data.revision} t={t} />
      : <div className="v-card grid gap-3" role="status">
        <p>{t(unavailable ? 'This portfolio link is unavailable.' : version.isPending ? 'Opening the saved revision…' : 'The portfolio could not be checked.')}</p>
        {version.isError && !unavailable && <ProductAction onClick={() => version.refetch()}>{t('Try again')}</ProductAction>}
      </div>}
  </div>;
}
