import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { LiveVoiceAudio } from '@/services/liveVoiceAudio';
import { guideClipMinimumBytes, guideClipPacketBytes, guideClipSeconds } from '@/services/guideClient';

const frameLimit = guideClipSeconds * 50;
const clipCopy = {
  'Voice clip': ['आवाज़ की क्लिप', 'ভয়েস ক্লিপ'],
  'Record a clip': ['क्लिप रिकॉर्ड करें', 'ক্লিপ রেকর্ড করুন'],
  'Stop recording': ['रिकॉर्डिंग रोकें', 'রেকর্ডিং থামান'],
  'Transcribe clip': ['क्लिप का पाठ बनाएँ', 'ক্লিপের প্রতিলিপি তৈরি করুন'],
  'Retry upload': ['फिर अपलोड करें', 'আবার আপলোড করুন'],
  'Discard recording': ['रिकॉर्डिंग हटाएँ', 'রেকর্ডিং বাতিল করুন'],
  'Add to draft': ['मसौदे में जोड़ें', 'খসড়ায় যোগ করুন'],
  'Cancel recording': ['रिकॉर्डिंग रद्द करें', 'রেকর্ডিং বাতিল করুন'],
  'Your clip is uploaded for transcription. You can review the text before adding it to your draft.':
    ['पाठ बनाने के लिए क्लिप अपलोड होती है। मसौदे में जोड़ने से पहले पाठ की समीक्षा कर सकते हैं।',
     'প্রতিলিপি তৈরির জন্য ক্লিপ আপলোড হয়। খসড়ায় যোগ করার আগে লেখাটি দেখে নিতে পারবেন।'],
  'Pause live voice to record a clip.': ['क्लिप रिकॉर्ड करने के लिए लाइव आवाज़ रोकें।', 'ক্লিপ রেকর্ড করতে লাইভ ভয়েস থামান।'],
  'Opening the microphone…': ['माइक्रोफ़ोन खोला जा रहा है…', 'মাইক্রোফোন চালু হচ্ছে…'],
  'Recording…': ['रिकॉर्ड हो रहा है…', 'রেকর্ড হচ্ছে…'],
  'Recording ready to upload': ['रिकॉर्डिंग अपलोड के लिए तैयार है', 'রেকর্ডিং আপলোডের জন্য প্রস্তুত'],
  'Microphone access is unavailable.': ['माइक्रोफ़ोन की अनुमति उपलब्ध नहीं है।', 'মাইক্রোফোন ব্যবহারের অনুমতি নেই।'],
  'Record a little longer, then try again.': ['थोड़ा और रिकॉर्ड करके फिर कोशिश करें।', 'একটু বেশি সময় রেকর্ড করে আবার চেষ্টা করুন।'],
  'Uploading your recording…': ['रिकॉर्डिंग अपलोड हो रही है…', 'রেকর্ডিং আপলোড হচ্ছে…'],
  'Upload unconfirmed. Retry to check the same recording.':
    ['अपलोड की पुष्टि नहीं हुई। उसी रिकॉर्डिंग को जाँचने के लिए फिर कोशिश करें।', 'আপলোড নিশ্চিত হয়নি। একই রেকর্ডিং যাচাই করতে আবার চেষ্টা করুন।'],
  'Clip saved. Waiting for transcription.': ['क्लिप सहेजी गई। पाठ का इंतज़ार है।', 'ক্লিপ সংরক্ষিত। প্রতিলিপির অপেক্ষায়।'],
  'Transcribing your recording…': ['रिकॉर्डिंग का पाठ बनाया जा रहा है…', 'রেকর্ডিংয়ের প্রতিলিপি তৈরি হচ্ছে…'],
  'Transcript ready to review': ['पाठ समीक्षा के लिए तैयार है', 'প্রতিলিপি দেখার জন্য প্রস্তুত'],
  'Transcript added to your draft.': ['पाठ आपके मसौदे में जोड़ा गया।', 'প্রতিলিপি আপনার খসড়ায় যোগ হয়েছে।'],
  'Transcription was interrupted. You can record again.':
    ['पाठ बनाना रुक गया। आप फिर रिकॉर्ड कर सकते हैं।', 'প্রতিলিপি তৈরি বাধাপ্রাপ্ত হয়েছে। আবার রেকর্ড করতে পারেন।'],
  'Clip transcription is waiting for the voice service.':
    ['क्लिप का पाठ बनाने के लिए आवाज़ सेवा का इंतज़ार है।', 'ক্লিপের প্রতিলিপি তৈরির জন্য ভয়েস পরিষেবার অপেক্ষায়।'],
  'Clip transcription is currently unavailable.':
    ['क्लिप का पाठ अभी उपलब्ध नहीं है।', 'ক্লিপের প্রতিলিপি এখন উপলব্ধ নয়।'],
  'The conversation changed. Review the latest draft.':
    ['बातचीत बदल गई। नवीनतम मसौदे की समीक्षा करें।', 'কথোপকথন বদলেছে। সর্বশেষ খসড়াটি দেখে নিন।'],
  'Shorten your draft before adding this transcript.':
    ['यह पाठ जोड़ने से पहले मसौदा छोटा करें।', 'এই প্রতিলিপি যোগ করার আগে খসড়াটি ছোট করুন।'],
  'Action unconfirmed. Retry to check the same change.':
    ['बदलाव की पुष्टि नहीं हुई। उसी बदलाव को जाँचने के लिए फिर कोशिश करें।', 'পরিবর্তন নিশ্চিত হয়নি। একই পরিবর্তন যাচাই করতে আবার চেষ্টা করুন।'],
  'Retry action': ['कार्रवाई फिर करें', 'কাজটি আবার চেষ্টা করুন'],
};
const statuses = {
  queued: 'Clip saved. Waiting for transcription.', running: 'Transcribing your recording…',
  ready: 'Transcript ready to review', applied: 'Transcript added to your draft.',
  failed: 'Transcription was interrupted. You can record again.',
};

export default function GuideClipComposer({ detail, client, locale, ready, onRead, draftPending, onCaptureChange, voiceBusy, readOnly }) {
  const t = key => clipCopy[key]?.[locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1] ?? key;
  const { clip, state } = detail.voiceClips;
  const id = detail.conversation.id;
  const [recording, setRecording] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [staged, setStaged] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [retry, setRetry] = useState(null);
  const capture = useRef(null);
  const request = useRef(null);
  // A classwork conversation can stay readable after its assigned curriculum is withdrawn.
  const writableSource = ready && !readOnly && detail.context?.state !== 'unavailable' &&
    detail.context?.curriculum?.status !== 'unavailable';
  const canTranscribe = writableSource && state === 'ready';

  const endCapture = useCallback(keep => {
    const active = capture.current;
    if (!active) return;
    capture.current = null;
    clearTimeout(active.timer);
    active.audio?.close();
    onCaptureChange?.(false);
    setRecording(null);
    if (!keep) return;
    const audio = new Blob(active.parts, { type: 'application/octet-stream' });
    if (audio.size < guideClipMinimumBytes) {
      setNotice('Record a little longer, then try again.');
      return;
    }
    setStaged({ clipId: active.id, audio });
  }, [onCaptureChange]);

  useEffect(() => {
    const hidden = () => { if (document.hidden) endCapture(false); };
    const close = () => endCapture(false);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', close);
    window.addEventListener('offline', close);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', close);
      window.removeEventListener('offline', close);
      request.current?.abort();
      const active = capture.current;
      capture.current = null;
      clearTimeout(active?.timer);
      active?.audio?.close();
      onCaptureChange?.(false);
    };
  }, [endCapture, onCaptureChange]);
  useEffect(() => { if (!canTranscribe) endCapture(false); }, [endCapture, canTranscribe]);
  useEffect(() => {
    if (!staged || staged.clipId !== clip?.id) return;
    setStaged(null);
    setNotice(null);
  }, [staged, clip?.id]);

  const pendingClip = ['queued', 'running', 'ready'].includes(clip?.status);
  const activeAsk = ['pending', 'running'].includes(detail.run?.status);
  const canRecord = canTranscribe && !staged && !busy && !pendingClip;
  const canApply = writableSource && !draftPending && !activeAsk && clip?.status === 'ready';

  async function record() {
    if (capture.current || voiceBusy || !canRecord || document.hidden) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) {
      setNotice('Microphone access is unavailable.');
      return;
    }
    const active = { id: crypto.randomUUID(), parts: [] };
    capture.current = active;
    setSeconds(0);
    setNotice(null);
    setRecording('opening');
    onCaptureChange?.(true);
    try {
      active.audio = new LiveVoiceAudio(packet => {
        if (capture.current !== active || !(packet instanceof ArrayBuffer) || packet.byteLength !== guideClipPacketBytes) return;
        active.parts.push(packet);
        if (active.parts.length % 50 === 0) setSeconds(active.parts.length / 50);
        if (active.parts.length === frameLimit) endCapture(true);
      }, () => {
        if (capture.current !== active) return;
        endCapture(false);
        setNotice('Microphone access is unavailable.');
      });
      if (!await active.audio.capture() || capture.current !== active) return;
      setRecording('listening');
      active.timer = window.setTimeout(() => endCapture(true), guideClipSeconds * 1000 + 250);
    } catch {
      if (capture.current !== active) return;
      endCapture(false);
      setNotice('Microphone access is unavailable.');
    }
  }

  async function upload() {
    if (!staged || !canTranscribe || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy('upload');
    setNotice(null);
    try {
      await client.uploadClip(id, staged.clipId, staged.audio, controller.signal);
      await onRead(await client.detail(id, controller.signal));
      controller.signal.throwIfAborted();
      setStaged(null);
    } catch {
      if (!controller.signal.aborted) setNotice('Upload unconfirmed. Retry to check the same recording.');
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  async function review(decision) {
    if (!clip || !ready || !pendingClip || request.current || (decision === 'apply' && !canApply)) return;
    const command = retry?.clipId === clip.id && retry.command.decision === decision ? retry.command : {
      commandId: crypto.randomUUID(), decision, expectedRevision: decision === 'apply' ? detail.draft?.revision ?? 0 : null,
    };
    const controller = new AbortController();
    request.current = controller;
    setBusy(decision);
    setNotice(null);
    try {
      await client.reviewClip(id, clip.id, command, controller.signal);
      await onRead(await client.detail(id, controller.signal));
      controller.signal.throwIfAborted();
      setRetry(null);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if ([400, 401, 403, 404, 409, 422].includes(failure?.status)) {
        setRetry(null);
        await client.detail(id, controller.signal).then(onRead).catch(() => undefined);
        if (controller.signal.aborted) return;
        setNotice(failure.code === 'guide_clip_draft_limit' ? 'Shorten your draft before adding this transcript.'
          : 'The conversation changed. Review the latest draft.');
      } else {
        setRetry({ clipId: clip.id, command });
        setNotice('Action unconfirmed. Retry to check the same change.');
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  const message = notice ?? (busy === 'upload' ? 'Uploading your recording…' : recording === 'opening' ? 'Opening the microphone…'
    : recording ? 'Recording…' : staged ? 'Recording ready to upload' : statuses[clip?.status] ??
    (state === 'degraded' ? 'Clip transcription is currently unavailable.'
      : state !== 'ready' ? 'Clip transcription is waiting for the voice service.' : null));
  const retrying = retry?.clipId === clip?.id;
  return <section className="guide-clip mt-3 space-y-2" aria-label={t('Voice clip')}>
    {message && <p className="v-muted text-sm" role="status">{t(message)}</p>}
    {recording === 'listening' && <div className="flex items-center gap-3">
      <progress aria-label={t('Recording…')} value={seconds} max={guideClipSeconds} />
      <ProductAction onClick={() => endCapture(true)}><Square size={15} aria-hidden="true" />{t('Stop recording')}</ProductAction>
    </div>}
    {recording && <ProductAction variant="quiet" onClick={() => endCapture(false)}>{t('Cancel recording')}</ProductAction>}
    {canRecord && !recording && <>
      <ProductAction disabled={voiceBusy} onClick={record}><Mic size={15} aria-hidden="true" />{t('Record a clip')}</ProductAction>
      <p className="v-muted text-sm">{t(voiceBusy ? 'Pause live voice to record a clip.'
        : 'Your clip is uploaded for transcription. You can review the text before adding it to your draft.')}</p>
    </>}
    {staged && <div className="flex flex-wrap gap-2">
      <ProductAction variant="primary" busy={busy === 'upload'} disabled={!canTranscribe} onClick={upload}>
        {t(notice ? 'Retry upload' : 'Transcribe clip')}
      </ProductAction>
      <ProductAction variant="quiet" disabled={Boolean(busy)} onClick={() => { setStaged(null); setNotice(null); }}>
        {t('Discard recording')}
      </ProductAction>
    </div>}
    {clip?.status === 'ready' && <p className="whitespace-pre-wrap break-words text-sm">{clip.transcript}</p>}
    {pendingClip && <div className="flex flex-wrap gap-2">
      {clip.status === 'ready' && !readOnly && <ProductAction busy={busy === 'apply'}
        disabled={!canApply || busy === 'discard'}
        onClick={() => review('apply')}>{t(retrying && retry.command.decision === 'apply' ? 'Retry action' : 'Add to draft')}</ProductAction>}
      <ProductAction variant="quiet" busy={busy === 'discard'} disabled={!ready || Boolean(busy)}
        onClick={() => review('discard')}>{t(retrying && retry.command.decision === 'discard' ? 'Retry action' : 'Discard recording')}</ProductAction>
    </div>}
  </section>;
}
