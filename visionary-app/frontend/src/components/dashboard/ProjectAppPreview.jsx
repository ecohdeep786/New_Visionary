import { useCallback, useEffect, useRef, useState } from 'react';
import ProductAction from '@/components/ui/ProductAction';
import { projectSourceCopy } from '@/lib/projectSourceCopy';

const channelPattern = /^[a-f0-9]{32}$/;
const validRevision = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const messages = {
  loading: 'Opening saved preview…',
  offline: 'The interactive preview is unavailable.',
  saving: 'Saving app action…',
  saved: 'App state saved',
  conflict: 'The preview changed on another device. Loaded the saved state.',
  failed: 'The app did not finish this action.',
  input: 'Enter up to 12 fields with no more than 256 bytes each.',
  retry: 'The action could not be confirmed. Retry to check the same action.',
};

export default function ProjectAppPreview({ client, projectId, kind, targetId, locale, title, className }) {
  const t = projectSourceCopy(locale);
  const frame = useRef(null);
  const bridge = useRef(null);
  const request = useRef(null);
  const [version, setVersion] = useState(0);
  const [available, setAvailable] = useState(null);
  const [notice, setNotice] = useState(null);
  const [retry, setRetry] = useState(null);

  const post = useCallback(message => frame.current?.contentWindow?.postMessage(message, '*'), []);
  const reload = useCallback(() => {
    bridge.current = null;
    setAvailable(null);
    setVersion(value => value + 1);
  }, []);

  const act = useCallback(async command => {
    if (request.current || !bridge.current?.available) return;
    const controller = new AbortController();
    request.current = controller;
    setNotice('saving');
    try {
      await client.action(projectId, kind, targetId, command, controller.signal);
      if (controller.signal.aborted) return;
      setRetry(null);
      setNotice('saved');
      reload();
    } catch (failure) {
      if (controller.signal.aborted) return;
      const code = failure?.code;
      if (code === 'app_revision_changed' || code === 'command_conflict') {
        setRetry(null);
        setNotice('conflict');
        reload();
      } else if ([401, 403, 404, 409].includes(failure?.status)) {
        setRetry(null);
        setNotice(null);
        setAvailable(false);
      } else if ([400, 422].includes(failure?.status)) {
        setRetry(null);
        setNotice('failed');
        post({ type: 'visionary-build-unlock', channel: bridge.current?.channel });
      } else {
        setRetry(command);
        setNotice('retry');
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [client, projectId, kind, targetId, reload, post]);

  const hello = useCallback(() => post({ type: 'visionary-build-hello' }), [post]);
  useEffect(() => {
    const timer = setTimeout(() => setAvailable(current => current ?? false), 8000);
    function receive(event) {
      if (event.origin !== 'null' || event.source !== frame.current?.contentWindow) return;
      const message = event.data;
      if (typeof message?.channel !== 'string' || !channelPattern.test(message.channel)) return;
      if (message.type === 'visionary-build-ready' && validRevision(message.revision) && typeof message.available === 'boolean') {
        if (bridge.current) return;
        clearTimeout(timer);
        bridge.current = { channel: message.channel, revision: message.revision, available: message.available };
        setAvailable(message.available);
        if (message.available) post({ type: 'visionary-build-unlock', channel: message.channel });
      } else if (bridge.current?.available && message.channel === bridge.current.channel) {
        if (message.type === 'visionary-build-input' && !request.current) setNotice('input');
        if (message.type === 'visionary-build-action' && message.revision === bridge.current.revision && message.action) {
          void act({ commandId: crypto.randomUUID(), expectedRevision: message.revision, action: message.action });
        }
      }
    }
    window.addEventListener('message', receive);
    hello();
    return () => {
      window.removeEventListener('message', receive);
      clearTimeout(timer);
      request.current?.abort();
      request.current = null;
    };
  }, [act, hello, post, version]);

  const status = available === null ? 'loading' : available === false ? 'offline' : notice;
  return <>
    <iframe key={version} ref={frame} className={className} title={title} sandbox="allow-scripts"
      referrerPolicy="no-referrer" src={client.frame(projectId, kind, targetId, version)} onLoad={hello} />
    {status && <p className="v-muted text-sm" role="status">{t(messages[status])}</p>}
    {retry && notice === 'retry' && <ProductAction onClick={() => act(retry)}>{t('Retry action')}</ProductAction>}
    {available === false && <ProductAction onClick={() => { setNotice(null); reload(); }}>{t('Reload preview')}</ProductAction>}
  </>;
}
