import { useEffect, useRef } from 'react';

// Create audio only in response to a requested transfer. Never change system
// volume or autoplay on mount. The progress panel remains authoritative.
export function useFileTransferSound(enabled) {
  const audio = useRef(null);
  const last = useRef(0);
  useEffect(() => () => {
    const context = audio.current;
    audio.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }, [enabled]);

  function prepare() {
    if (!enabled || !window.AudioContext) return;
    try {
      audio.current ??= new window.AudioContext();
      if (audio.current.state === 'suspended') void audio.current.resume().catch(() => {});
    } catch { /* Audio support is optional. */ }
  }
  function complete() {
    const ctx = audio.current;
    if (!enabled || ctx?.state !== 'running' || document.hidden || Date.now() - last.current < 1100) return;
    try {
      last.current = Date.now();
      const tone = ctx.createOscillator();
      const envelope = ctx.createGain();
      const now = ctx.currentTime;
      tone.frequency.value = 784;
      envelope.gain.setValueAtTime(0, now);
      envelope.gain.linearRampToValueAtTime(0.045, now + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      tone.connect(envelope);
      envelope.connect(ctx.destination);
      tone.start(now);
      tone.stop(now + 0.2);
    } catch { /* A suspended audio session must never fail a transfer. */ }
  }
  return { prepare, complete };
}
