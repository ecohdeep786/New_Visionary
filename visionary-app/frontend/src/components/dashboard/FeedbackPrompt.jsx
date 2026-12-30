import { useImperativeHandle, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, MessageSquare, ThumbsUp, ThumbsDown } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createFeedbackClient } from '@/services/feedbackClient';
import ProductAction from '@/components/ui/ProductAction';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { feedbackCopy } from '@/lib/feedbackCopy';
import '@/styles/feedback.css';

/* Phase 0 shell: feedback is a quiet footer utility on the shell, not a form
 * that expands inside page content. The trigger sits on the same reading edge
 * as the page above it; the form opens in the shared sheet surface with the
 * same idempotent server command, retry and privacy contract as before. */
export default function FeedbackPrompt({ accountId, locale = 'en', surface = 'general', launcher = undefined }) {
  const [open, setOpen] = useState(false), [rating, setRating] = useState(''), [comment, setComment] = useState('');
  const [sending, setSending] = useState(false), [saved, setSaved] = useState(false), [error, setError] = useState('');
  const attempt = useRef(null), busy = useRef(false), mounted = useRef(true), openedSurface = useRef(surface);
  const trigger = useRef(null);
  const id = useId(), t = feedbackCopy(locale);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const client = useMemo(() => createFeedbackClient({ getAccountId: () => firebaseAuth.currentProfile?.()?.id === accountId ? accountId : null }), [accountId]);
  function reset() {
    setRating(''); setComment(''); setError(''); setSaved(false); attempt.current = null;
  }
  function changeOpen(next) {
    if (next) { setOpen(true); return; }
    if (busy.current) return;
    reset();
    setOpen(false);
  }
  function close() { changeOpen(false); }
  async function submit(event) {
    event.preventDefault();
    if (busy.current || !rating) return;
    busy.current = true; setSending(true); setError('');
    try {
      // Keep the exact command after an ambiguous network failure. Explicit retry
      // gets the existing receipt even when the first response was lost.
      attempt.current ||= { version: 1, commandId: crypto.randomUUID(), surface: openedSurface.current, rating, comment, locale: ['en', 'hi', 'bn'].includes(locale) ? locale : 'en' };
      await client.submit(attempt.current);
      if (mounted.current) { setSaved(true); setComment(''); }
    } catch (cause) {
      if (mounted.current) setError(cause.status === 429 ? t.limited : cause.status === 409 || cause.status === 401 ? t.changed : t.failed);
    } finally { busy.current = false; if (mounted.current) setSending(false); }
  }
  const ratings = [['good', t.good, ThumbsUp], ['needs_improvement', t.improve, ThumbsDown]];
  // Full-height apps open the same private sheet from the account menu.
  function launch() {
    openedSurface.current = surface;
    reset();
    setOpen(true);
  }
  useImperativeHandle(launcher, () => origin => {
    trigger.current = origin;
    launch();
  });
  return <>
    {!launcher && <footer className="workspace-feedback-footer" lang={locale} aria-label={t.open}>
      <div className="workspace-feedback">
        <ProductAction ref={trigger} variant="quiet" className="workspace-feedback-trigger" aria-haspopup="dialog" aria-expanded={open}
          onClick={launch}>
          <MessageSquare className="shrink-0" size={16} strokeWidth={1.75} aria-hidden="true" />{t.open}
        </ProductAction>
      </div>
    </footer>}
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent lang={locale} className="v-feedback-dialog"
        onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}
        onEscapeKeyDown={event => { if (busy.current) event.preventDefault(); }}
        onInteractOutside={event => { if (busy.current) event.preventDefault(); }}>
        <DialogHeader className="v-feedback-head">
          <DialogTitle className="v-feedback-title">{t.title}</DialogTitle>
          <DialogDescription className="sr-only">{t.privacy}</DialogDescription>
        </DialogHeader>
        {saved
          ? <div className="v-feedback-done">
              <span className="v-feedback-done-icon" aria-hidden="true"><Check size={22} strokeWidth={2} /></span>
              <p role="status">{t.thanks}</p>
              <div className="v-feedback-actions">
                <ProductAction variant="primary" onClick={close}>{t.cancel}</ProductAction>
              </div>
            </div>
          : <form className="v-feedback-form" onSubmit={submit} aria-busy={sending}>
              <fieldset disabled={sending || !!attempt.current}>
                <legend className="sr-only">{t.title}</legend>
                <div className="v-feedback-ratings">
                  {ratings.map(([value, label, Icon]) =>
                    <label key={value} className="v-feedback-rating" data-checked={rating === value || undefined}>
                      <input className="v-feedback-radio" type="radio" name={id + '-rating'} value={value}
                        checked={rating === value} onChange={() => setRating(value)} required />
                      <Icon className="shrink-0" size={18} strokeWidth={1.75} aria-hidden="true" />
                      <span className="v-feedback-rating-label">{label}</span>
                    </label>)}
                </div>
                <label className="v-feedback-note-label" htmlFor={id + '-note'}>{t.note}</label>
                <textarea id={id + '-note'} className="v-feedback-note" value={comment} maxLength={1000} rows={4}
                  onChange={event => setComment(event.target.value)} aria-describedby={id + '-privacy'} />
              </fieldset>
              <p id={id + '-privacy'} className="v-feedback-privacy">{t.privacy}</p>
              {error && <p className="v-notice v-error" role="alert">{error}</p>}
              <div className="v-feedback-actions">
                <ProductAction variant="primary" type="submit" disabled={!rating} busy={sending}>
                  {sending ? t.sending : attempt.current ? t.retry : t.send}
                </ProductAction>
                <ProductAction variant="quiet" disabled={sending} onClick={close}>{t.cancel}</ProductAction>
              </div>
            </form>}
      </DialogContent>
    </Dialog>
  </>;
}
