import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ThumbsDown, ThumbsUp } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createFeedbackClient } from '@/services/feedbackClient';
import { aiTransparencyCopy } from '@/lib/aiTransparencyCopy';
import ProductAction from '@/components/ui/ProductAction';
import '@/styles/ai-disclosure.css';

const ratings = [
  ['good', 'Helpful', ThumbsUp],
  ['needs_improvement', 'Not helpful', ThumbsDown],
];

/* Optional, one-tap feedback beside an AI reply or Build proposal. It uses the
   existing account-feedback command and idempotent retry; no transcript, reply
   text or private context is sent with the rating. */
export default function ReplyFeedback({ accountId, locale = 'en', surface = 'ask', kind = 'reply' }) {
  const t = aiTransparencyCopy(locale);
  const [result, setResult] = useState({ phase: 'idle' });
  const attempt = useRef(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const client = useMemo(() => createFeedbackClient({
    getAccountId: () => firebaseAuth.currentProfile?.()?.id === accountId ? accountId : null,
  }), [accountId]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  if (!accountId) return null;

  async function send(command) {
    if (busy.current) return;
    busy.current = true;
    setResult({ phase: 'saving', rating: command.rating });
    try {
      await client.submit(command);
      if (mounted.current) setResult({ phase: 'saved', rating: command.rating });
    } catch (error) {
      if (!mounted.current) return;
      const message = error?.status === 429 ? 'Feedback limit reached. Try again later.'
        : [401, 409].includes(error?.status) ? 'Your account changed. Reopen this page to rate this again.'
        : 'Feedback could not be saved.';
      setResult({ phase: 'error', rating: command.rating, message });
    } finally {
      busy.current = false;
    }
  }

  function choose(rating) {
    if (busy.current) return;
    if (attempt.current?.rating !== rating) attempt.current = null;
    attempt.current ||= {
      version: 1, commandId: crypto.randomUUID(), surface, rating, comment: '',
      locale: ['en', 'hi', 'bn'].includes(locale) ? locale : 'en',
    };
    void send(attempt.current);
  }

  return <div className="ai-reply-feedback" data-phase={result.phase} data-kind={kind}>
    {result.phase === 'saved'
      ? <p className="ai-reply-feedback-thanks" role="status">
          <Check size={15} strokeWidth={2} aria-hidden="true" />{t('Thanks for the feedback.')}
        </p>
      : <>
          <span className="ai-reply-feedback-prompt">{t(kind === 'plan' ? 'Was this plan helpful?' : 'Was this reply helpful?')}</span>
          <div className="ai-reply-feedback-actions" role="group" aria-label={t(kind === 'plan' ? 'Rate this plan' : 'Rate this reply')}>
            {ratings.map(([value, label, Icon]) => <ProductAction key={value} variant="quiet"
              className="ai-reply-feedback-button" disabled={result.phase === 'saving'}
              busy={result.phase === 'saving' && result.rating === value} onClick={() => choose(value)}>
              <Icon size={15} strokeWidth={1.85} aria-hidden="true" />{t(label)}
            </ProductAction>)}
          </div>
          {result.phase === 'error' && <p className="ai-reply-feedback-error" role="alert">
            {t(result.message)}
            <ProductAction variant="quiet" className="ai-reply-feedback-retry" disabled={result.phase === 'saving'}
              onClick={() => { if (attempt.current) void send(attempt.current); }}>{t('Try again')}</ProductAction>
          </p>}
        </>}
  </div>;
}
