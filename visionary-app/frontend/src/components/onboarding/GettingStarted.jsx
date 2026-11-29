import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Compass, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { Spinner, primaryBtnAutoClass } from '@/components/auth/AuthUI';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { gettingStartedCopy } from '@/lib/gettingStartedCopy';
import { authErrorMessage } from '@/lib/authErrors';
import heroBotWebp from '@/assets/brand/visionary-bot.webp';
import heroBotAvif from '@/assets/brand/visionary-bot.avif';
import './product-onboarding.css';

const firstSteps = {
  student: { title: 'Start with something to learn', text: 'Choose a subject or learning journey. Your own interests are a good starting point.', path: '/dashboard/learn', label: 'Explore learning' },
  professional: { title: 'Turn an interest into a next step', text: 'Explore a skill, a career goal or a project you want to build.', path: '/dashboard/career', label: 'Explore career goals' },
  teacher: { title: 'Bring your next lesson to life', text: 'Prepare a lesson. Connect a class when you are ready to work with learners.', path: '/dashboard/prepare', label: 'Open lesson preparation' },
  parent: { title: 'Begin with a family connection', text: 'An approved connection determines which child learning summaries you can see.', path: '/dashboard/child', label: 'Review family connections' },
  organization: { title: 'Get your organization ready', text: 'Review your organization details. People and access are configured separately.', path: '/dashboard/cohorts', label: 'Open organization setup' },
};
const connectedFirstSteps = {
  student: { path: '/dashboard/learn', label: 'Open saved learning', text: 'Your learning history will appear here as you learn.' },
  teacher: { path: '/dashboard/connections', label: 'View workspaces', text: 'See your workspaces or join one with an invitation.' },
  parent: { path: '/dashboard/privacy', label: 'Review privacy', text: 'Review the privacy choices for your own account.' },
  professional: { path: '/dashboard/profile', label: 'Review profile', text: 'Review your profile and preferred learning language.' },
  organization: { path: '/dashboard/connections', label: 'View workspaces', text: 'See which workspaces you belong to and the role you hold in each.' },
};
export default function GettingStarted() {
  const { account } = useAuth();
  return account?.onboarding_complete ? <ProductIntroduction key={account.id} /> : null;
}
function ProductIntroduction() {
  const navigate = useNavigate();
  const { account, user, completeIntroduction } = useAuth();
  const { data: workspace } = useWorkspace();
  const locale = workspace?.preferences?.interfaceLocale || 'en';
  const t = gettingStartedCopy(locale);
  const [open, setOpen] = useState(account.getting_started_complete === false);
  const [page, setPage] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false), title = useRef(null), body = useRef(null);
  const connectedAccount = import.meta.env.PROD;
  const choices = connectedAccount ? connectedFirstSteps : firstSteps;
  const first = choices[user?.identity] || choices.student;
  useEffect(() => { if (open) focusScreen(); }, [page, open]);
  function focusScreen() {
    if (!body.current || !title.current) return;
    body.current.scrollTop = 0;
    title.current.focus({ preventScroll: true });
    const heading = title.current.getBoundingClientRect();
    const area = body.current.getBoundingClientRect();
    if (heading.bottom > area.bottom) body.current.scrollTop = Math.max(0, heading.top - area.top - 4);
  }

  async function finish(destination) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (account.getting_started_complete === false) {
        const profile = await completeIntroduction();
        if (!profile?.getting_started_complete) throw new Error('Introduction could not be confirmed');
      }
      setOpen(false);
      if (destination) navigate(destination);
    } catch (failure) {
      const fallback = t('We couldn’t save your introduction. Try again; your Visionary setup is safe.');
      const message = authErrorMessage(failure, fallback);
      const translated = t(message);
      setError(locale === 'en' || translated !== message ? translated : fallback);
    }
    finally { lock.current = false; setBusy(false); }
  }
  const screens = [
    { title: 'Welcome to Visionary', text: 'Setup is saved to this account.', art: 'bot' },
    { title: 'Find your next step', text: first.text, art: 'growth' },
    { title: 'You’re in control', text: 'Private activity is never automatically shared.', art: 'shield' },
  ];
  const screen = screens[page];
  return <Dialog.Root open={open} onOpenChange={value => { if (!lock.current) { setOpen(value); if (value) { setPage(0); setError(''); } } }}>
    <Dialog.Trigger asChild><button type="button" className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-[#0066cc] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066cc]"><Compass size={17} aria-hidden="true" />{t('Show getting started')}</button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[#1d1d1f]/45 backdrop-blur-[2px]" />
      <Dialog.Content data-font-surface="product" lang={locale} onOpenAutoFocus={event => { event.preventDefault(); focusScreen(); }}
        className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[32rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[28px] border border-[#d2d2d7]/30 bg-white shadow-[0_1px_2px_rgba(60,64,67,0.08),0_2px_6px_2px_rgba(60,64,67,0.06)] outline-none">
        <div className="flex shrink-0 items-center justify-between px-5 py-4 sm:px-8"><p className="text-xs text-[#6e6e73]">{t('Getting started · {page} of 3', { page: page + 1 })}</p><Dialog.Close asChild><button type="button" disabled={busy} aria-label={t('Close introduction')} className="flex h-11 w-11 items-center justify-center rounded-full text-[#6e6e73] hover:bg-[#f5f5f7] focus-visible:outline focus-visible:outline-2"><X size={20} /></button></Dialog.Close></div>
        <div ref={body} className="min-h-0 overflow-y-auto px-5 pb-6 sm:px-10 sm:pb-8">
          <div className="rounded-2xl px-1 pt-1 text-center">
            {screen.art === 'bot' ? (
              /* the mark — the Visionary bot (founder directive: the welcome
                 popup opens on the product's own visual voice, not a stock
                 illustration; the same bare bot the About mission card and
                 the One-intelligence promo band carry). */
              <picture>
                <source type="image/avif" srcSet={heroBotAvif} />
                <img src={heroBotWebp} alt="" aria-hidden="true" loading="lazy" decoding="async" draggable="false" className="pointer-events-none mx-auto h-20 w-20 select-none object-contain sm:h-24 sm:w-24" />
              </picture>
            ) : (
              <SpotIllustration subject={screen.art} className="mx-auto h-16 w-16 sm:h-20 sm:w-20" />
            )}
            <Dialog.Title ref={title} tabIndex={-1} id="getting-started-title" className="mt-5 text-[26px] font-medium leading-tight text-[#1d1d1f] outline-none sm:text-[34px]">{t(screen.title)}</Dialog.Title>
            <Dialog.Description className="mx-auto mt-4 max-w-[520px] text-sm leading-6 text-[#6e6e73] sm:text-base sm:leading-7">{t(screen.text)}</Dialog.Description>
          </div>
          {page === 0 && <p className="mt-4 break-words text-center text-sm text-[#515154]">{account.full_name} {account.email}</p>}
          {page < 2 && <button type="button" disabled={busy} className="setup-first-action" onClick={() => finish(first.path)}>{t(first.label)}<ArrowRight size={16} aria-hidden="true" /></button>}
          {page === 2 && <div className="mt-5 grid gap-2">
            {[{ icon: SlidersHorizontal, path: connectedAccount ? '/dashboard/profile' : '/dashboard/personalization', label: connectedAccount ? 'Review profile' : 'Review preferences' }, { icon: ShieldCheck, path: connectedAccount ? '/dashboard/settings' : '/dashboard/privacy', label: connectedAccount ? 'Review account security' : 'Review privacy' }].map(({ icon: Icon, path, label }) => <button type="button" key={path} disabled={busy} onClick={() => finish(path)} className="flex min-h-12 items-center gap-3 rounded-xl border border-[#d2d2d7] px-4 py-2 text-sm font-medium text-[#0066cc]"><Icon size={20} aria-hidden="true" />{t(label)}</button>)}
          </div>}
          {error && <p role="alert" className="mt-4 rounded-xl bg-[#fce8e6] p-4 text-sm leading-6 text-[#e30000]">{error}</p>}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#d2d2d7]/60 px-5 py-4 sm:px-8">
          {page === 0 ? <button type="button" disabled={busy} onClick={() => finish()} className="min-h-11 rounded-full px-3 text-sm font-medium text-[#0066cc] hover:underline">{t('Skip introduction')}</button> : <button type="button" disabled={busy} onClick={() => setPage(previous => previous - 1)} className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-[#0066cc] hover:underline"><ArrowLeft size={17} aria-hidden="true" />{t('Back')}</button>}
          <button type="button" disabled={busy} onClick={page === 2 ? () => finish() : () => setPage(previous => previous + 1)} className={`${primaryBtnAutoClass} disabled:cursor-not-allowed`}>{busy ? <><Spinner />{t('Saving…')}</> : page === 2 ? t('Start exploring') : t('Continue')}{!busy && <ArrowRight size={17} aria-hidden="true" />}</button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
