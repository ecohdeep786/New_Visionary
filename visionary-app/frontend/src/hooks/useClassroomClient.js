import { useEffect, useMemo, useRef } from 'react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { classroomClient } from '@/services/classroomClient';

export function useClassroomClient({ personId, workspaceId, role }) {
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  return useMemo(() => classroomClient({ personId, workspaceId, role }, () => active.current,
    () => firebaseAuth.currentProfile()?.id), [personId, workspaceId, role]);
}
