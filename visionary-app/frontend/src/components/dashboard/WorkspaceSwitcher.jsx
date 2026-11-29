import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { workspaceText } from '@/lib/workspaceStrings';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import WorkspaceListbox from '@/components/dashboard/WorkspaceListbox';

export default function WorkspaceSwitcher() {
  const { active, workspaces, data, selectWorkspace } = useConnectedWorkspace();
  const navigate = useNavigate();
  const { key } = useLocation();
  const route = useRef(key);
  route.current = key;
  useEffect(() => { route.current = key; return () => { route.current = null; }; }, [key]);
  if (!active) return null;
  const t = text => workspaceText(data.preferences.interfaceLocale, text);
  const options = workspaces.map(row => ({ value: row.id, label: row.name }));
  options.push({ value: '/manage', label: t('workspaceTools') });
  return <div className="workspace-switcher min-w-0 max-w-[160px] text-xs sm:max-w-[190px]">
    <WorkspaceListbox label={t("activeWorkspace")} value={active.id} options={options}
      onChange={async id => {
        if (id === '/manage') { navigate('/dashboard/workspaces'); return; }
        if (id !== active.id && await selectWorkspace(id) && route.current === key) navigate('/dashboard/home');
      }}
      menuClassName="max-h-[min(24rem,calc(100vh-6rem))] overflow-y-auto"
      triggerClassName="inline-flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-full border border-transparent bg-[#f5f5f7] px-3 text-sm text-[#1d1d1f] transition-colors duration-150 ease-apple hover:bg-[#eef5ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc]/40"/>
  </div>;
}
