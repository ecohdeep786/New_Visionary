import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Blocks, BookOpen, ChartColumn, Compass, HeartHandshake, Library, ShieldCheck, UsersRound, X } from 'lucide-react';
import { Spinner } from '@/components/auth/AuthUI';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import ClassBooks from '@/components/ui/ClassBooks';
import { useThemeColor } from '@/hooks/useThemeColor';
import { gettingStartedCopy } from '@/lib/gettingStartedCopy';
import { authErrorMessage } from '@/lib/authErrors';
import heroBotWebp from '@/assets/brand/visionary-bot.webp';
import heroBotAvif from '@/assets/brand/visionary-bot.avif';
import './product-onboarding.css';

const introductions = {
  teacher: {
    description: 'Plan a lesson, share an assignment, and review student work from your classes.',
    privacy: 'Only you can see your lesson drafts.',
  },
  parent: {
    left: [HeartHandshake, 'Family'], right: [ChartColumn, 'Reports'],
    description: 'Start on Home to connect with a child and follow their progress.',
    privacy: 'Sharing requires verification and consent.',
  },
  organization: {
    left: [UsersRound, 'People'], right: [Library, 'Content'],
    description: 'Start on Home to set up your team’s workspace.',
    privacy: 'Organization tools require approved access.',
  },
  learner: {
    left: [BookOpen, 'Learn'], right: [Blocks, 'Build'],
    description: 'A place to learn, explore ideas, and build what comes next.',
    privacy: 'Your goals and privacy belong to you.',
  },
};

export default function GettingStarted() {
  const { account } = useAuth();
  return account?.onboarding_complete && account.getting_started_complete === false
    ? <ProductIntroduction key={account.id} /> : null;
}

function ProductIntroduction() {
  const { account, completeIntroduction } = useAuth();
  const { data: workspace, ctx } = useWorkspace();
  const role = ctx?.role || account.identity;
  const intro = introductions[role] ?? introductions.learner;
  const theme = useThemeColor();
  const locale = workspace?.preferences?.interfaceLocale || 'en';
  const t = gettingStartedCopy(locale);
  const [open, setOpen] = useState(account.getting_started_complete === false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const title = useRef(null);

  useEffect(() => { if (open) title.current?.focus({ preventScroll: true }); }, [open]);

  async function finish() {
    if (lock.current) return;
    if (account.getting_started_complete !== false) { setOpen(false); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      const profile = await completeIntroduction();
      if (!profile?.getting_started_complete) throw new Error('Introduction could not be confirmed');
      setOpen(false);
    } catch (failure) {
      setError(authErrorMessage(failure, t('We couldn’t save your introduction. Try again; your Visionary setup is safe.')));
    } finally {
      lock.current = false; setBusy(false);
    }
  }

  return <Dialog.Root open={open} onOpenChange={value => { if (value) { setOpen(true); setError(''); } else finish(); }}>
    <Dialog.Trigger asChild><button type="button" className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-[var(--v-muted)] transition-colors hover:bg-[var(--v-soft)] hover:text-[var(--v-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v-action)]"><Compass size={18} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t('Show getting started')}</button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Content
        data-font-surface="product"
        data-accent={theme.name}
        data-testid="getting-started-screen"
        onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus(); }}
        onEscapeKeyDown={event => { event.preventDefault(); finish(); }}
        onPointerDownOutside={event => event.preventDefault()}
        className="getting-started-screen fixed inset-0 z-50 overflow-y-auto bg-[var(--v-canvas)] text-[var(--v-text)] outline-none"
      >
        <Dialog.Close asChild>
          <button type="button" disabled={busy} aria-label={t('Close introduction')} className="fixed right-4 top-4 z-20 flex h-11 w-11 items-center justify-center rounded-full text-[var(--v-muted)] transition-colors hover:bg-[var(--v-soft)] hover:text-[var(--v-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gs-action)] disabled:opacity-40 sm:right-6 sm:top-6">
            <X size={20} aria-hidden="true" />
          </button>
        </Dialog.Close>

        <div className="getting-started-content relative mx-auto flex min-h-[100dvh] w-full max-w-[1100px] flex-col items-center justify-center px-5 pb-10 pt-16 text-center sm:px-8 sm:pb-14">
          <Dialog.Title ref={title} tabIndex={-1} className="getting-started-title outline-none">
            <span id="getting-started-title" className="block text-[16px] font-medium leading-none tracking-[-0.01em] text-[var(--v-muted)] min-[380px]:text-[17px] sm:text-[19px] lg:text-[21px] xl:text-[22px] 2xl:text-[23px]">{t('Welcome to')}</span>
            <span className="mt-1.5 block text-[40px] font-semibold leading-[1.02] tracking-[-0.035em] text-[var(--v-text)] min-[380px]:text-[44px] sm:text-[56px] lg:text-[64px] xl:text-[68px] 2xl:text-[72px]">Visionary</span>
          </Dialog.Title>

          {role === 'teacher' ? <div className="setup-teacher-art"><ClassBooks /></div> :
          <div aria-hidden="true" className="mt-6 flex w-full items-end justify-center sm:mt-8 lg:mt-10">
            <WelcomeCard
              side="left"
              tone="learn"
              icon={intro.left[0]}
              label={t(intro.left[1])}
              className="mr-[-26px] h-[132px] w-[92px] min-[380px]:mr-[-32px] min-[380px]:h-[156px] min-[380px]:w-[108px] sm:mr-[-42px] sm:h-[214px] sm:w-[152px] lg:mr-[-54px] lg:h-[260px] lg:w-[186px] xl:mr-[-60px] xl:h-[290px] xl:w-[210px] 2xl:mr-[-68px] 2xl:h-[330px] 2xl:w-[240px]"
            />
            <div className="relative z-10 flex shrink-0 items-end justify-center">
              <div aria-hidden="true" className="absolute bottom-0 left-1/2 h-3 w-[54%] -translate-x-1/2 rounded-[50%] bg-[#1d1d1f]/10 blur-md sm:h-4" />
              <picture>
                <source type="image/avif" srcSet={heroBotAvif} />
                <img src={heroBotWebp} alt="" loading="eager" decoding="async" draggable="false" className="relative z-10 block h-[180px] w-auto max-w-none select-none object-contain min-[380px]:h-[210px] sm:h-[288px] lg:h-[370px] xl:h-[405px] 2xl:h-[455px]" />
              </picture>
            </div>
            <WelcomeCard
              side="right"
              tone="build"
              icon={intro.right[0]}
              label={t(intro.right[1])}
              className="ml-[-26px] h-[132px] w-[92px] min-[380px]:ml-[-32px] min-[380px]:h-[156px] min-[380px]:w-[108px] sm:ml-[-42px] sm:h-[214px] sm:w-[152px] lg:ml-[-54px] lg:h-[260px] lg:w-[186px] xl:ml-[-60px] xl:h-[290px] xl:w-[210px] 2xl:ml-[-68px] 2xl:h-[330px] 2xl:w-[240px]"
            />
          </div>}

          <Dialog.Description className="getting-started-copy mt-6 max-w-[440px] text-[15px] leading-[1.55] text-[var(--v-muted)] min-[380px]:text-[16px] sm:mt-8 sm:text-[17px] lg:text-[18px] xl:text-[19px] 2xl:text-[20px]">
            {t(intro.description)}
          </Dialog.Description>
          <p className="mt-3 flex max-w-[420px] items-center justify-center gap-1.5 text-[12px] font-medium leading-5 text-[var(--v-muted)] sm:text-[13px]">
            <ShieldCheck size={14} aria-hidden="true" className="shrink-0" />
            {t(intro.privacy)}
          </p>
          {error && <p role="alert" className="mt-4 max-w-[420px] rounded-2xl bg-[var(--v-error-soft)] px-4 py-3 text-sm leading-6 text-[var(--v-error)]">{error}</p>}
          <button type="button" disabled={busy} onClick={finish} className="getting-started-primary mt-7 flex h-12 w-full max-w-[320px] items-center justify-center gap-2 rounded-full px-7 text-[16px] font-medium tracking-[-0.011em] transition-[background-color,transform,filter] duration-200 hover:brightness-95 active:scale-[0.985] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gs-action)] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100 sm:mt-8 sm:h-[52px] sm:w-[200px] sm:text-[17px]">
            {busy ? <><Spinner />{t('Saving…')}</> : <>{t('Continue')}<ArrowRight size={18} aria-hidden="true" /></>}
          </button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function WelcomeCard({ side, tone, icon: Icon, label, className = '' }) {
  return <div className={`getting-started-card flex shrink-0 flex-col justify-between rounded-[18px] p-3 sm:rounded-[24px] sm:p-4 lg:rounded-[26px] lg:p-5 ${tone === 'learn' ? 'bg-[var(--gs-learn)]' : 'bg-[var(--gs-build)]'} ${side === 'right' ? 'items-end text-right' : 'items-start text-left'} ${className}`}>
    <Icon size={24} strokeWidth={1.5} aria-hidden="true" className="relative z-10 h-6 w-6 text-white/90 min-[380px]:h-7 min-[380px]:w-7 sm:h-9 sm:w-9 lg:h-11 lg:w-11" />
    <p className="relative z-10 text-[13px] font-semibold leading-tight tracking-[-0.01em] text-white sm:text-[16px] lg:text-[19px]">{label}</p>
  </div>;
}
