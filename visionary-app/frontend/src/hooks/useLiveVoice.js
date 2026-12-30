import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { privateRead } from '@/lib/privateRead';
import { LiveVoiceAudio } from '@/services/liveVoiceAudio';
import { confirmedVoiceTurn, liveVoiceClient, voiceConsentPolicy, voiceScopeKey } from '@/services/liveVoiceClient';

const currentAccount = () => firebaseAuth.currentProfile()?.id;
const activeMode = mode => mode === 'hands_free' || mode === 'push_to_talk';
const voiceAccessLost = error => [401, 403, 404].includes(error?.status);
const microphoneError = error => error?.name === 'NotAllowedError' ? 'permission' : 'microphone';

function release(active) {
  if (!active) return;
  active.controller.abort();
  active.audio?.close();
  if (active.socket && active.socket.readyState < WebSocket.CLOSING) {
    active.socket.close();
  }
}

export function useLiveVoice({ uid, workspaceId, sessionId, enabled, available = true, onTurn }) {
  const cache = useQueryClient();
  const key = useMemo(() => voiceScopeKey(uid, workspaceId, sessionId), [uid, workspaceId, sessionId]);
  const client = useMemo(() => liveVoiceClient(uid, workspaceId, sessionId, currentAccount), [uid, workspaceId, sessionId]);
  // A session read also returns 409 when its source revision changed.
  const readSession = privateRead(error => voiceAccessLost(error) || error?.status === 409, ({ signal }) => client.read(signal));
  const read = useQuery({
    queryKey: key, queryFn: readSession, enabled,
    retry: false, gcTime: 0, staleTime: 10000, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: available ? 20_000 : false,
  });
  const [phase, setPhase] = useState('idle');
  const [failure, setFailure] = useState(null);
  const [permission, setPermission] = useState('unknown');
  const [visible, setVisible] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const connection = useRef(null);
  const change = useRef(null);
  const lastAttempt = useRef(false);
  const manualStartFor = useRef(null);
  const onSaved = useRef(onTurn);
  // A previous ready read must never override current worker health.
  // Keep the preference readable so Use text only can revoke consent.
  const runtime = !available ? 'awaiting_model_runtime' : read.isError || read.isPaused ? 'degraded' : read.data?.runtime;
  const turn = read.data?.turn;
  const setting = read.data?.preference;
  const mode = setting?.mode;

  useEffect(() => { onSaved.current = onTurn; }, [onTurn]);
  const stop = useCallback((reason = null) => {
    const active = connection.current;
    connection.current = null;
    release(active);
    setPhase('idle');
    setPressing(false);
    if (reason) setFailure(reason);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const visibility = () => {
      setVisible(!document.hidden);
      if (document.hidden) stop();
      else lastAttempt.current = false;
    };
    const pageHide = () => stop();
    const offline = () => stop('connection');
    visibility();
    let canceled = false;
    let result;
    const updatePermission = () => {
      if (canceled || !result) return;
      setPermission(result.state);
      if (result.state === 'denied') stop('permission');
    };
    void navigator.permissions?.query({ name: 'microphone' }).then(value => {
      if (canceled) return;
      result = value;
      value.addEventListener('change', updatePermission);
      updatePermission();
    }).catch(() => undefined);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('offline', offline);
    return () => {
      canceled = true;
      result?.removeEventListener('change', updatePermission);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('offline', offline);
      change.current?.controller.abort();
      change.current = null;
      const active = connection.current;
      connection.current = null;
      release(active);
    };
  }, [enabled, stop, key]);

  const clearDeniedSession = useCallback(error => {
    if (!voiceAccessLost(error)) return;
    void cache.cancelQueries({ queryKey: key, exact: true });
    cache.setQueryData(key, null);
  }, [cache, key]);

  const start = useCallback(async (nextMode, persist) => {
    if (connection.current || document.hidden || !enabled || runtime !== 'ready' || !activeMode(nextMode)) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode || !window.AudioContext) { setFailure('microphone'); return; }
    manualStartFor.current = null;
    lastAttempt.current = true;
    setFailure(null);
    setPhase('connecting');
    const active = { controller: new AbortController(), socket: null, audio: null, mode: nextMode };
    connection.current = active;
    const stays = () => connection.current === active && !active.controller.signal.aborted && !document.hidden && currentAccount() === uid;
    const send = event => {
      if (!stays() || active.socket?.readyState !== WebSocket.OPEN) return;
      if (active.socket.bufferedAmount > 64000) { stop('connection'); return; }
      active.socket.send(event instanceof ArrayBuffer ? event : JSON.stringify(event));
    };
    try {
      active.audio = new LiveVoiceAudio(send, stop);
      if (persist) await persist();
      if (!stays()) return;
      // A dashboard reached through an older public document can inherit its microphone policy.
      if (document.featurePolicy?.allowsFeature('microphone') === false) {
        stop();
        if (persist) window.location.reload();
        else setFailure('reload');
        return;
      }
      // Load only the processor after consent. Capture still requires a ready
      // session, and in push-to-talk mode a separate press.
      void active.audio.preload().catch(() => { if (stays()) stop('microphone'); });
      const ticket = await client.ticket(active.controller.signal);
      if (!stays()) return;
      const socket = client.socket(ticket);
      active.socket = socket;
      const deadline = window.setTimeout(() => { if (stays()) stop('connection'); }, 11000);
      active.controller.signal.addEventListener('abort', () => window.clearTimeout(deadline), { once: true });
      socket.addEventListener('message', async ({ data }) => {
        if (!stays() || typeof data !== 'string') return;
        try {
          const event = JSON.parse(data);
          if (event.kind === 'ready') {
            if (event.mode !== nextMode || active.ready) throw Error('Voice mode changed.');
            active.ready = true;
            window.clearTimeout(deadline);
            if (nextMode === 'hands_free') {
              setPhase('requesting_permission');
              try {
                if (!await active.audio.capture()) return;
                if (stays()) { setPermission('granted'); setPhase('listening'); }
              } catch (error) { if (stays()) stop(microphoneError(error)); }
            } else setPhase('listening');
          } else if (event.kind === 'position') {
            const latest = confirmedVoiceTurn(event.turn);
            active.audio.position(latest);
            const previous = cache.getQueryData(key)?.turn;
            cache.setQueryData(key, current => current && { ...current, turn: latest });
            if (latest && (previous?.id !== latest.id || previous.status !== latest.status)) onSaved.current?.(latest);
          } else if (event.kind === 'audio') active.audio.play(event.id, event.segment, event.pcm);
          else if (event.kind === 'audio_end') active.audio.finish(event.id, event.segment);
          else if (event.kind === 'stop_audio') active.audio.stopPlayback();
        } catch { stop('connection'); }
      });
      socket.addEventListener('close', event => {
        if (!stays()) return;
        stop(event.code === 4000 ? null : 'connection');
        if (event.code === 4000) lastAttempt.current = false;
        else if (event.code === 4001) void cache.invalidateQueries({ queryKey: key, exact: true });
      }, { once: true });
    } catch (error) {
      if (!stays()) return;
      clearDeniedSession(error);
      stop(error?.status === 409 ? 'changed' : 'connection');
      if (error?.status === 409) void cache.invalidateQueries({ queryKey: key, exact: true });
    }
  }, [cache, clearDeniedSession, client, enabled, key, runtime, stop, uid]);

  useEffect(() => {
    if (!available) manualStartFor.current = key;
    if (enabled && visible && permission === 'granted' && runtime === 'ready' && setting?.consented && activeMode(mode) &&
        phase === 'idle' && !saving && !failure && !lastAttempt.current && manualStartFor.current !== key) void start(mode);
  }, [available, enabled, visible, permission, runtime, setting?.consented, mode, phase, saving, failure, key, start]);

  useEffect(() => {
    if (connection.current && (!enabled || runtime !== 'ready' || mode !== connection.current.mode && !saving)) stop();
  }, [enabled, mode, runtime, saving, stop]);

  async function setMode(next) {
    if (activeMode(next) && !available) return;
    if (!activeMode(next)) stop();
    if (!setting) return;
    if (change.current) {
      if (!activeMode(next)) change.current.pause = next;
      return;
    }
    if (next === mode) {
      if (activeMode(next)) void start(next);
      return;
    }
    stop();
    setFailure(null);
    setSaving(true);
    const controller = new AbortController();
    const action = { controller, pause: null };
    change.current = action;
    const persist = async (desired = next, confirmed = setting) => {
      const updated = await client.saveMode({ version: 1, commandId: crypto.randomUUID(), expectedRevision: confirmed.revision,
        mode: desired, consent: confirmed.consented || !activeMode(desired) ? null : voiceConsentPolicy }, controller.signal);
      cache.setQueryData(key, current => current && { ...current, preference: updated });
    };
    const showError = error => {
      if (controller.signal.aborted) return;
      clearDeniedSession(error);
      setFailure(error?.status === 409 ? 'changed' : 'connection');
      void read.refetch();
    };
    try {
      if (activeMode(next) && runtime === 'ready') await start(next, persist);
      else await persist();
    } catch (error) {
      showError(error);
    } finally {
      if (action.pause && change.current === action) {
        try {
          const saved = await readSession({ client: cache, queryKey: key, signal: controller.signal });
          const desired = action.pause;
          cache.setQueryData(key, saved);
          if (saved.preference.mode !== desired && (desired === 'text' || saved.preference.consented)) {
            await persist(desired, saved.preference);
          }
        } catch (error) { showError(error); }
      }
      if (change.current === action) {
        change.current = null;
        setSaving(false);
      }
    }
  }

  async function press(value) {
    const active = connection.current;
    if (!active?.ready || active.mode !== 'push_to_talk') return;
    if (!value) {
      active.pressed = false;
      active.audio.stopCapture();
      if (active.socket.readyState === WebSocket.OPEN) active.socket.send(JSON.stringify({ kind: 'talk', active: false }));
      setPressing(false);
      if (phase === 'requesting_permission') setPhase('listening');
      return;
    }
    if (active.pressed) return;
    active.pressed = true;
    setPhase('requesting_permission');
    try {
      if (!await active.audio.capture() || connection.current !== active || !active.pressed) return;
      setPermission('granted');
      active.socket.send(JSON.stringify({ kind: 'talk', active: true }));
      setPressing(true);
      setPhase('listening');
    } catch (error) {
      if (connection.current === active) stop(microphoneError(error));
    }
  }

  function control(kind) {
    const active = connection.current;
    if (!active?.ready || active.socket.readyState !== WebSocket.OPEN) return;
    if (kind === 'interrupt') active.audio.stopPlayback();
    active.socket.send(JSON.stringify({ kind }));
  }

  async function reconnect() {
    if (!enabled || document.hidden) return;
    // Returning to the tab resets lastAttempt. This session still needs an explicit start after a readiness check.
    manualStartFor.current = key;
    const result = await read.refetch({ cancelRefetch: false });
    if (result.isSuccess && result.data?.runtime === 'ready') {
      setFailure(reason => reason === 'connection' || reason === 'changed' ? null : reason);
    }
  }

  return { phase, runtime, failure, permission, mode, turn, saving, pressing, loaded: Boolean(setting), setMode, press, control, reconnect };
}
