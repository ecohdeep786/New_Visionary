import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { useBlocker } from 'react-router-dom';
import { WorkspaceWriteContext, workspaceWriteAllowed } from '@/lib/workspaceWrites';

const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const unchanged = value => value;
const valid = () => true;

export function useClassroomDraft(initial, { write, read, validate = valid, normalize = unchanged, followSaved = false }) {
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial.value);
  const [savePhase, setPhase] = useState('ready');
  const [rejected, setRejected] = useState(null);
  const [conflictCode, setConflictCode] = useState('');
  const [restoration, setRestoration] = useState(0);
  const pending = useRef(null);
  const busy = useRef(false);
  const active = useRef(true);
  const canSave = validate(value);
  const normalized = normalize(value);
  const dirty = !equal(normalized, saved.value);
  const phase = rejected && equal(rejected.value, normalized) ? 'rejected' : savePhase;
  const unsettled = dirty || phase === 'saving' || phase === 'retry';
  const blocker = useBlocker(unsettled);
  const leavePrompt = useRef(null);
  const writeStatus = useContext(WorkspaceWriteContext);
  const restoring = useIsRestoring();
  const readOnly = restoring || !workspaceWriteAllowed(writeStatus);
  const edit = useCallback(next => {
    if (!restoring && workspaceWriteAllowed(writeStatus)) setValue(next);
  }, [restoring, writeStatus]);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (!followSaved || dirty || busy.current || pending.current || phase === 'conflict' || initial.revision <= saved.revision) return;
    setSaved(initial);
    setValue(initial.value);
    setRestoration(revision => revision + 1);
  }, [dirty, followSaved, initial, phase, saved.revision]);
  useEffect(() => {
    const dialog = leavePrompt.current;
    if (blocker.state === 'blocked' && dialog && !dialog.open) dialog.showModal();
    else if (blocker.state !== 'blocked' && dialog?.open) dialog.close();
  }, [blocker.state]);
  useEffect(() => {
    if (!unsettled) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsettled]);

  const save = useCallback(async () => {
    if (!workspaceWriteAllowed(writeStatus) || busy.current || (!pending.current && (!dirty || !canSave)) || phase === 'conflict') return;
    const attempt = pending.current ?? { value: normalize(value), commandId: crypto.randomUUID(), revision: saved.revision };
    pending.current = attempt;
    busy.current = true;
    setRejected(null);
    setPhase('saving');
    try {
      const receipt = await write(attempt.value, attempt.commandId, attempt.revision);
      if (receipt?.rejected) {
        pending.current = null;
        if (active.current) {
          // Pause only this invalid snapshot. An edit made during the request
          // may already be ready to save with a fresh command.
          setRejected(attempt);
          setPhase('ready');
        }
        return;
      }
      const current = await read();
      if (current.revision !== receipt.revision || !equal(current.value, attempt.value)) {
        pending.current = null;
        if (active.current) {
          setConflictCode('');
          setPhase('conflict');
        }
        return;
      }
      pending.current = null;
      if (active.current) {
        setSaved(current);
        setPhase('saved');
      }
    } catch (failure) {
      if (active.current) {
        if (failure?.status === 409) {
          pending.current = null;
          setConflictCode(failure.code);
          setPhase('conflict');
        } else setPhase('retry');
      }
    } finally { busy.current = false; }
  }, [canSave, dirty, normalize, phase, read, saved.revision, value, write, writeStatus]);

  useEffect(() => {
    if (readOnly || !dirty || !canSave || !['ready', 'saved'].includes(phase)) return;
    const timer = setTimeout(save, 650);
    return () => clearTimeout(timer);
  }, [canSave, dirty, phase, readOnly, save]);

  async function resolve(keep) {
    if (!workspaceWriteAllowed(writeStatus) || busy.current) return;
    busy.current = true;
    setPhase('saving');
    try {
      const current = await read();
      if (!active.current) return;
      pending.current = null;
      setSaved(current);
      if (!keep) {
        setValue(current.value);
        setRestoration(revision => revision + 1);
      }
      setPhase('saved');
    } catch {
      if (active.current) setPhase('conflict');
    } finally { busy.current = false; }
  }

  return { value, setValue: edit, saved, phase, conflictCode, restoration, dirty, unsettled, canSave, readOnly, save, resolve, blocker, leavePrompt };
}
