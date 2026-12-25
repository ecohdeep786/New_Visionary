import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { privateProjects } from '@/services/privateProjects';
import { deploymentAddress, readProjectRelease } from '@/services/projectDeploymentClient';
import { isInteractiveBuild } from '@/services/projectAppClient';
import { useWorkspace } from '@/hooks/useWorkspace';
import { projectSourceCopy } from '@/lib/projectSourceCopy';
import ProductAction from '@/components/ui/ProductAction';
import ProjectAppPreview from '@/components/dashboard/ProjectAppPreview';
import '@/styles/project-deployments.css';

export default function AccountBuildRelease() {
  const { account, serverSession } = useAuth();
  const { ctx } = useWorkspace();
  const [params] = useSearchParams();
  const location = useLocation();
  if (!account?.id) return null;
  const initial = serverSession?.path === location.pathname + location.search ? serverSession.buildRelease : null;
  return <ReleaseView key={JSON.stringify([account.id, location.search])} personId={account.id} locale={ctx?.locale ?? 'en'}
    address={deploymentAddress(params)} initial={initial} activeWorkspaceId={ctx?.workspaceId} />;
}

function ReleaseView({ personId, address, initial, locale, activeWorkspaceId }) {
  const t = projectSourceCopy(locale);
  const [view, setView] = useState(initial);
  const [attempt, setAttempt] = useState(0);
  const workspaceId = address?.workspaceId;
  const projectId = address?.projectId;
  const releaseId = address?.deploymentId;
  const client = useMemo(() => workspaceId &&
    privateProjects({ personId, workspaceId }, () => firebaseAuth.currentProfile()?.id, () => true), [personId, workspaceId]);
  useEffect(() => {
    if (!client || (attempt === 0 && initial?.release)) return;
    const controller = new AbortController();
    readProjectRelease(client, { projectId, deploymentId: releaseId }, controller.signal).then(release => {
      if (!controller.signal.aborted) setView({ release });
    }).catch(failure => {
      if (!controller.signal.aborted) setView({ unavailable: [400, 401, 403, 404, 409].includes(failure?.status) });
    });
    return () => controller.abort();
  }, [attempt, client, initial, projectId, releaseId]);

  const release = view?.release;
  const project = workspaceId === activeWorkspaceId && projectId
    ? '/dashboard/build?' + new URLSearchParams({ project: projectId })
    : '/dashboard/build';
  return <div className="v-page v-build-release" lang={locale}>
    <div className="v-deployment-actions"><ProductAction to={project}>{t('Back to Build')}</ProductAction></div>
    {release ? <>
      <header>
        <h1 className="v-title">{release.deployment.title}</h1>
        <p className="v-muted">{t('Deployment {number}', { number: release.deployment.ordinal })} ·{' '}
          {t('Revision {number}', { number: release.deployment.projectRevision })}
          {release.active && <> · {t('Active')}</>}</p>
      </header>
      <section className="v-card" aria-label={t('Deployed artifact')}>
        {isInteractiveBuild(release.artifactHtml)
          ? <ProjectAppPreview key={release.deployment.deploymentId + ':' + attempt} client={client.apps} projectId={projectId}
            kind="deployments" targetId={release.deployment.deploymentId} locale={locale} title={t('Deployed artifact')}
            className="v-deployment-frame v-deployment-frame--release" />
          : <iframe className="v-deployment-frame v-deployment-frame--release" title={t('Deployed artifact')} sandbox=""
            referrerPolicy="no-referrer" srcDoc={release.artifactHtml} />}
      </section>
      <dl className="v-deployment-metadata">
        <div><dt>{t('Source digest')}</dt><dd><code>{release.deployment.sourceDigest}</code></dd></div>
        <div><dt>{t('Artifact digest')}</dt><dd><code>{release.deployment.artifactDigest}</code></dd></div>
      </dl>
      <div className="v-deployment-actions">
        {!releaseId && <ProductAction to={release.deployment.url}>{t('Open this deployment')}</ProductAction>}
        <ProductAction onClick={() => setAttempt(value => value + 1)}>{t('Refresh release')}</ProductAction>
      </div>
    </> : <section className="v-deployment-status">
      <h1 className="v-title">{t('Private deployment')}</h1>
      {address && !view ? <WorkspaceSkeleton label={t('Opening deployment…')} variant="editor" />
        : <p role="status">{t(!address || view?.unavailable ? 'This deployment is unavailable.' : 'This deployment could not be loaded.')}</p>}
      {address && view && !view.unavailable && <ProductAction onClick={() => { setView(null); setAttempt(value => value + 1); }}>
        {t('Refresh release')}
      </ProductAction>}
    </section>}
  </div>;
}
