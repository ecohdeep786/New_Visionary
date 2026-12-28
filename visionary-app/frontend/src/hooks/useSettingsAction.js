import { useRef, useState } from 'react';

export function useSettingsAction() {
  const attempt = useRef(null);
  const writing = useRef(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState(null);

  async function run(payload, expectedRevision, save) {
    if (writing.current || !Number.isInteger(expectedRevision)) return;
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key) {
      attempt.current = { key, command: { version: 1, commandId: crypto.randomUUID(), expectedRevision, payload } };
    }
    writing.current = true;
    setPending(true);
    setStatus(null);
    try {
      await save(attempt.current.command);
      attempt.current = null;
      setStatus('saved');
    } catch (error) {
      if ([400, 401, 403, 404, 409].includes(error?.status)) attempt.current = null;
      setStatus(error?.status === 409 ? 'conflict' : 'failed');
    } finally {
      writing.current = false;
      setPending(false);
    }
  }

  return { run, pending, status };
}
