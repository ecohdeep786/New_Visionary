import { useEffect, useRef, useState } from 'react';
import { Layers } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { workspaceText } from '@/lib/workspaceStrings';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { shellCopy } from './shellCopy';
import WorkspaceListbox from '@/components/dashboard/WorkspaceListbox';

export default function WorkspaceSwitcher() {
  const { active, workspaces, data, selectWorkspace } = useConnectedWorkspace();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState(false);
  const { key } = useLocation();
  const route = useRef(key);
  route.current = key;
  useEffect(() => { route.current = key; return () => { route.current = null; }; }, [key]);
  if (!active) return null;
  const t = text => workspaceText(data.preferences.interfaceLocale, text);
  const copy = shellCopy(data.preferences.interfaceLocale);
  const options = workspaces.map(row => {
    const personal = row.isPersonal && row.name === 'Personal workspace';
    return { value: row.id, label: personal ? copy.personalWorkspace : row.name, shortLabel: personal ? t('personal') : null };
  });
  options.push({ value: '/manage', label: t('workspaceTools'), separatorBefore: true });
  return <div className="workspace-switcher">
    <span role="status" className="sr-only">{switching ? copy.switching : ''}</span>
    <WorkspaceListbox compactIcon={Layers} busy={switching} label={t("activeWorkspace")} value={active.id} options={options}
      onChange={async id => {
        if (id === '/manage') { navigate('/dashboard/workspaces'); return; }
        if (id !== active.id && !switching) {
          setSwitching(true);
          try {
            if (await selectWorkspace(id) && route.current === key) navigate('/dashboard/home');
          } finally {
            setSwitching(false);
          }
        }
      }}
      menuClassName="overflow-y-auto"
      triggerClassName="inline-flex w-full items-center justify-between text-[var(--v-text)]"/>
  </div>;
}
