import { useContext, useEffect, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { WorkspaceWriteContext, workspaceWriteAllowed } from '@/lib/workspaceWrites';

export function useClassroomCommand() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  const writeStatus = useContext(WorkspaceWriteContext);
  const restoring = useIsRestoring();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  async function run(key, perform) {
    if (lock.current || restoring || !workspaceWriteAllowed(writeStatus)) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    if (pending.current?.key !== key) pending.current = { key, commandId: crypto.randomUUID() };
    try {
      await perform(pending.current.commandId);
      pending.current = null;
    } catch (error) {
      if ([400, 401, 403, 404, 409].includes(error?.status)) pending.current = null;
      if (mounted.current) setNotice(error?.code === 'assignment_file_unavailable' ? 'Check the original in Visionary File or remove it from the draft.'
        : error?.code === 'join_requests_changed' ? 'Join requests changed. Review the list again.'
        : error?.code === 'join_approval_rejected' ? 'We couldn’t approve the request. Review the list or contact support.'
        : error?.code === 'curriculum_source_changed' ? 'The curriculum source changed. Refresh to see the current material.'
        : error?.status === 409 ? 'The classroom record changed. Refresh and try again.'
          : 'The classroom change could not be confirmed. Retry to check the same command.');
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, readOnly: restoring || !workspaceWriteAllowed(writeStatus), notice, run, clearNotice: () => setNotice('') };
}
