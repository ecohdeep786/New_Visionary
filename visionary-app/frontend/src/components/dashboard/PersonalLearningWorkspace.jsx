import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';

export default function PersonalLearningWorkspace({ locale }) {
  const t = connectedSurfaceCopy(locale);
  return <ProductPanel aria-labelledby="personal-learning-workspace-title">
    <ProductState
      titleId="personal-learning-workspace-title"
      title={t('Open your personal workspace')}
      description={t('Your lessons and practice are saved in your personal workspace.')}
      actions={<>
        <ProductAction to="/dashboard/workspaces" variant="primary">{t('Workspaces')}</ProductAction>
        <ProductAction to="/dashboard/explore">{t('Explore published sources')}</ProductAction>
      </>}
    />
  </ProductPanel>;
}
