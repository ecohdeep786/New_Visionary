import { useCallback, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createPersonalCurriculum } from '@/services/personalCurriculum';
import { listRecentLearning } from '@/services/connectedLearning';
import { useWorkspace } from './useWorkspace';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const curriculum = createPersonalCurriculum(currentAccount);
const recent = (uid, options) => listRecentLearning(uid, { ...options, currentAccount });

// A fallback for the shell's existing Live session. No additional microphone,
// session registration or curriculum fetch occurs when a screen mounts.
export function useWorkspaceLive(options = {}) {
  const { active, status, ctx, selectionLost, stale } = useWorkspace();
  const accountId = options.accountId ?? ctx?.personId;
  const workspaceId = options.workspaceId ?? ctx?.workspaceId;
  const locale = options.locale ?? ctx?.locale ?? 'en';
  const navigate = useNavigate();
  const location = useLocation();
  const workspace = useRef(null);
  const allowed = status === 'ready' && !selectionLost && !(ctx?.role==='teacher' && stale) && ['student','teacher'].includes(ctx?.role) &&
    active?.isPersonal && active.role === 'OWNER' && active.id === workspaceId && ctx.personId === accountId;
  useLayoutEffect(() => {
    if (!allowed) return;
    const scope = workspace.current = { accountId, workspaceId, locale, navigate, location, role:ctx.role };
    return () => {
      scope.pending?.abort();
      workspace.current = null;
    };
  },[accountId,workspaceId,locale,navigate,location,allowed,ctx?.role]);

  return useCallback(async (text, { signal, history, spoken, surface } = {}) => {
    const scope = workspace.current;
    if (!scope || signal?.aborted || currentAccount() !== scope.accountId) return null;
    scope.pending?.abort();
    const pending = scope.pending = new AbortController();
    const cancel = () => pending.abort();
    const current = () => workspace.current === scope && scope.pending === pending &&
      !pending.signal.aborted && currentAccount() === scope.accountId;
    signal?.addEventListener('abort',cancel,{ once:true });
    try {
      if (scope.role === 'teacher') {
        const { runTeacherLive } = await import('@/lib/teacherLive');
        return current() ? await runTeacherLive(text,{...scope,current,currentAccount,signal:pending.signal,history}) : null;
      }
      // Keep the full authored lesson catalogue off the Home startup path.
      const { runLivePlan } = await import('@/lib/runLivePlan');
      if (!current()) return null;
      return await runLivePlan(text,{ ...scope, current, currentAccount, signal:pending.signal, curriculum, recent, history, spoken, surface });
    } finally {
      signal?.removeEventListener('abort',cancel);
      if (scope.pending === pending) scope.pending = null;
    }
  },[]);
}
