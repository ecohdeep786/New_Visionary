import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { readTutorStatus } from '@/services/learningResumeClient';
import { lessonAccessLost } from './useLearningResume';

const currentAccount = () => firebaseAuth.currentProfile()?.id;

export function useLessonTutor({ scope, data, client, read, cache, queryKey, write, newest, ready }) {
  const [edit, setEdit] = useState(null);
  const [status, setStatus] = useState('idle');
  const pending = useRef(null);
  const availability = useQuery({
    queryKey: ['account', scope.accountId, 'tutor-availability'],
    queryFn: ({ signal }) => readTutorStatus(scope.accountId, currentAccount, signal),
    enabled: Boolean(data?.publishedLesson && data.session.status === 'active'),
    staleTime: 10_000, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: 20_000, retry: false,
  });
  const runtime = availability.isError ? 'degraded' : availability.data?.state;
  const state = data?.tutor;
  const saving = status === 'saving';
  const locked = saving || ['retry', 'conflict', 'edition', 'unavailable'].includes(status);
  const overLimit = edit?.action.kind === 'draft' && new TextEncoder().encode(edit.action.question).length > 2000;

  function from(snapshot, action) {
    return {
      action, version: 1, commandId: crypto.randomUUID(), workspaceId: scope.workspaceId,
      expectedRevision: snapshot.tutor?.revision ?? 0, expectedPositionRevision: snapshot.resume?.revision ?? 0,
      expectedTeachingRevision: snapshot.session.revision, sourceVersion: snapshot.session.sourceVersion,
    };
  }

  function change(action) {
    if (!ready || locked || write.current) return;
    setEdit(previous => previous ? { ...previous, action } : from(data, action));
    setStatus('idle');
  }

  async function save(action, snapshot = data) {
    if (!ready || write.current || overLimit || ['conflict', 'edition', 'unavailable'].includes(status)) return null;
    const command = pending.current ?? (action ? from(snapshot, action) : edit);
    if (!command) return null;
    const controller = new AbortController();
    write.current = controller;
    pending.current = command;
    setStatus('saving');
    try {
      const revision = await client.tutor(command, controller.signal);
      const latest = await client.read(controller.signal);
      const saved = await newest(latest, controller.signal);
      if (!saved) return null;
      if (saved === latest) cache.setQueryData(queryKey, saved);
      if (saved.session.status !== 'active' || saved.session.sourceVersion !== command.sourceVersion ||
          (saved.tutor?.revision ?? 0) < revision) throw Error('Tutor readback changed.');
      setEdit(null);
      pending.current = null;
      setStatus('saved');
      return saved;
    } catch (error) {
      if (controller.signal.aborted) return null;
      if (error?.code === 'curriculum_source_changed' || lessonAccessLost(error) || error?.status === 409) {
        pending.current = null;
        setStatus(error?.code === 'curriculum_source_changed' ? 'edition' : lessonAccessLost(error) ? 'unavailable' : 'conflict');
      } else if (['degraded', 'awaiting_model_runtime'].includes(error?.code)) {
        pending.current = null;
        setStatus('idle');
        void availability.refetch();
      } else setStatus('retry');
      return null;
    } finally {
      if (write.current === controller) write.current = null;
    }
  }

  async function reload() {
    const result = await read.refetch();
    if (!result.isError) {
      pending.current = null;
      setEdit(null);
      setStatus('idle');
    }
  }

  function open(snapshot) {
    return save({ kind: 'draft', question: snapshot.tutor?.doubt?.question ?? '' }, snapshot);
  }

  return {
    state, status, runtime, saving, locked, overLimit, dirty: Boolean(edit), action: edit?.action, change, save, reload, open,
    retryAvailability: () => availability.refetch(),
  };
}
