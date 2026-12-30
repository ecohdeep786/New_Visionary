import { Mic, MicOff } from 'lucide-react';
import { useState } from 'react';
import { useLiveVoice } from '@/hooks/useLiveVoice';
import ProductAction from '@/components/ui/ProductAction';
import GuideClipComposer from './GuideClipComposer';

const voiceCopy = {
  'Live voice': ['लाइव आवाज़', 'লাইভ ভয়েস'],
  'Checking live voice…': ['लाइव आवाज़ जाँची जा रही है…', 'লাইভ ভয়েস যাচাই হচ্ছে…'],
  'Voice is unavailable right now.': ['अभी आवाज़ की सुविधा उपलब्ध नहीं है।', 'এই মুহূর্তে ভয়েস পরিষেবা পাওয়া যাচ্ছে না।'],
  'Live voice could not connect': ['लाइव आवाज़ कनेक्ट नहीं हो सकी', 'লাইভ ভয়েস সংযুক্ত করা যায়নি'],
  'Microphone permission needed': ['माइक्रोफ़ोन की अनुमति चाहिए', 'মাইক্রোফোনের অনুমতি প্রয়োজন'],
  'Microphone unavailable': ['माइक्रोफ़ोन उपलब्ध नहीं है', 'মাইক্রোফোন পাওয়া যাচ্ছে না'],
  'Reload this lesson or conversation to enable the microphone.': ['माइक्रोफ़ोन चालू करने के लिए यह पृष्ठ फिर खोलें।', 'মাইক্রোফোন চালু করতে এই পৃষ্ঠা আবার খুলুন।'],
  'Voice settings changed on another device.': ['आवाज़ की सेटिंग दूसरे डिवाइस पर बदली है।', 'অন্য ডিভাইসে ভয়েস সেটিং বদলেছে।'],
  'Connecting live voice…': ['लाइव आवाज़ कनेक्ट हो रही है…', 'লাইভ ভয়েস সংযুক্ত হচ্ছে…'],
  'Waiting for your microphone…': ['माइक्रोफ़ोन की प्रतीक्षा है…', 'মাইক্রোফোনের জন্য অপেক্ষা হচ্ছে…'],
  'Listening': ['सुन रहा है', 'শুনছে'],
  'Thinking': ['सोच रहा है', 'ভাবছে'],
  'Speaking': ['बोल रहा है', 'বলছে'],
  'Interrupted': ['बीच में रुका', 'মাঝপথে থেমেছে'],
  'Muted': ['माइक बंद', 'মাইক বন্ধ'],
  'Text mode': ['टेक्स्ट मोड', 'টেক্সট মোড'],
  'Voice ready': ['आवाज़ तैयार है', 'ভয়েস প্রস্তুত'],
  'Voice uses your microphone in this open tab. Spoken questions and replies are saved as private text.': [
    'आवाज़ इस खुले टैब में माइक्रोफ़ोन का उपयोग करती है। बोले गए सवाल और जवाब निजी टेक्स्ट के रूप में सहेजे जाते हैं।',
    'এই খোলা ট্যাবে ভয়েস মাইক্রোফোন ব্যবহার করে। বলা প্রশ্ন ও উত্তর ব্যক্তিগত লেখা হিসেবে সংরক্ষিত হয়।',
  ],
  'Enable voice': ['आवाज़ चालू करें', 'ভয়েস চালু করুন'],
  'Push to talk': ['दबाकर बोलें', 'চেপে ধরে বলুন'],
  'Hold to talk': ['बोलने के लिए दबाए रखें', 'বলতে চেপে ধরে রাখুন'],
  'Pause voice': ['आवाज़ रोकें', 'ভয়েস বিরতি দিন'],
  'Interrupt reply': ['जवाब बीच में रोकें', 'উত্তর থামান'],
  'Resume reply': ['जवाब फिर सुनें', 'উত্তর আবার শুনুন'],
  'Retry spoken question': ['बोला हुआ सवाल फिर भेजें', 'বলা প্রশ্ন আবার পাঠান'],
  'Your spoken question is saved.': ['आपका बोला हुआ सवाल सहेजा गया है।', 'আপনার বলা প্রশ্ন সংরক্ষিত আছে।'],
  'Use text only': ['केवल टेक्स्ट उपयोग करें', 'শুধু লেখা ব্যবহার করুন'],
  'Try voice again': ['आवाज़ फिर आज़माएँ', 'ভয়েস আবার চেষ্টা করুন'],
};

function status(voice) {
  const { phase, turn, mode, runtime, failure, permission } = voice;
  if (failure === 'changed') return 'Voice settings changed on another device.';
  if (failure === 'reload') return 'Reload this lesson or conversation to enable the microphone.';
  if (failure === 'permission' || permission === 'denied') return 'Microphone permission needed';
  if (failure === 'microphone') return 'Microphone unavailable';
  if (failure === 'connection' || runtime === 'degraded') return 'Live voice could not connect';
  if (runtime === 'awaiting_model_runtime') return 'Voice is unavailable right now.';
  if (!voice.loaded) return 'Checking live voice…';
  if (phase === 'connecting') return 'Connecting live voice…';
  if (phase === 'requesting_permission') return 'Waiting for your microphone…';
  if (mode === 'paused') return 'Muted';
  if (phase === 'listening') {
    if (turn?.status === 'thinking' || turn?.status === 'pending') return 'Thinking';
    if (turn?.status === 'speaking') return 'Speaking';
    if (turn?.status === 'interrupted') return 'Interrupted';
    return mode === 'push_to_talk' && !voice.pressing ? 'Voice ready' : 'Listening';
  }
  return 'Text mode';
}

export default function LiveVoiceControls({ uid, workspaceId, sessionId, locale, enabled, available = true, onTurn, clipProps }) {
  const [capturingClip, setCapturingClip] = useState(false);
  const voice = useLiveVoice({ uid, workspaceId, sessionId, enabled: enabled && !capturingClip, available, onTurn });
  const t = key => voiceCopy[key]?.[locale === 'hi' ? 0 : locale === 'bn' ? 1 : -1] ?? key;
  const active = voice.phase === 'listening' || voice.phase === 'requesting_permission';
  const ready = voice.runtime === 'ready' && enabled;
  const Icon = active ? Mic : MicOff;
  const pending = voice.saving || voice.phase === 'connecting';
  // Keep the clip composer mounted across Ask/voice health changes. Its
  // capture, staged recording and retry are independent of live calls.
  if (!available && !clipProps && !voice.turn?.input && (!voice.loaded || voice.mode === 'text')) return null;
  return <section className="v-product-notice my-3 flex flex-wrap items-start gap-3" aria-label={t('Live voice')}>
    <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="mt-1 shrink-0" />
    <div className="min-w-0 flex-1">
      <p className="font-medium" role="status">{t(status(voice))}</p>
      {ready && voice.mode === 'text' && <p className="v-muted mt-1 text-sm">
        {t('Voice uses your microphone in this open tab. Spoken questions and replies are saved as private text.')}
      </p>}
      {voice.turn?.input && ['pending', 'failed'].includes(voice.turn.status) && <div className="mt-2 text-sm">
        <p>{t('Your spoken question is saved.')}</p>
        <p className="v-muted break-words">{voice.turn.input}</p>
      </div>}
      {!capturingClip && voice.loaded && (ready || voice.mode !== 'text') && <div className="mt-2 flex flex-wrap gap-2">
        {ready && !active && <ProductAction busy={pending} onClick={() => voice.setMode('hands_free')}>{t('Enable voice')}</ProductAction>}
        {ready && voice.mode !== 'push_to_talk' && <ProductAction disabled={pending} onClick={() => voice.setMode('push_to_talk')}>{t('Push to talk')}</ProductAction>}
        {ready && active && voice.mode === 'push_to_talk' && <ProductAction
          aria-pressed={voice.pressing}
          onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); void voice.press(true); }}
          onPointerUp={() => void voice.press(false)}
          onPointerCancel={() => void voice.press(false)}
          onBlur={() => void voice.press(false)}
          onKeyDown={event => { if ([' ', 'Enter'].includes(event.key)) { event.preventDefault(); if (!event.repeat) void voice.press(true); } }}
          onKeyUp={event => { if ([' ', 'Enter'].includes(event.key)) { event.preventDefault(); void voice.press(false); } }}
          onClick={event => { if (event.detail === 0) void voice.press(!voice.pressing); }}
        >{t('Hold to talk')}</ProductAction>}
        {active && voice.turn?.status === 'speaking' && <ProductAction onClick={() => voice.control('interrupt')}>{t('Interrupt reply')}</ProductAction>}
        {active && ['failed', 'interrupted'].includes(voice.turn?.status) && <ProductAction onClick={() => voice.control('retry')}>
          {t(voice.turn.input ? 'Retry spoken question' : 'Resume reply')}
        </ProductAction>}
        {(active || voice.phase === 'connecting') && <ProductAction onClick={() => voice.setMode('paused')}>{t('Pause voice')}</ProductAction>}
        {voice.mode !== 'text' && <ProductAction disabled={voice.saving} variant="quiet" onClick={() => voice.setMode('text')}>{t('Use text only')}</ProductAction>}
      </div>}
      {!capturingClip && available && !ready && voice.failure && enabled && <ProductAction className="mt-2" onClick={voice.reconnect}>{t('Try voice again')}</ProductAction>}
      {clipProps && <GuideClipComposer {...clipProps} onCaptureChange={setCapturingClip}
        voiceBusy={pending || active || ready && (voice.mode === 'hands_free' || voice.mode === 'push_to_talk')} />}
    </div>
  </section>;
}
