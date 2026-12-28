import { useEffect, useRef } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import VisionaryLogo from '@/components/VisionaryLogo';
import { accountContact } from '@/lib/accountContact';
import { Spinner, primaryBtnAutoClass } from '@/components/auth/AuthUI';
import './product-onboarding.css';

export default function OnboardingLayout({ step = 1, stepLabels = [], title, subtitle,
  onBack, onContinue, canContinue, isSubmitting, children, showNav = true,
  continueLabel = 'Continue', optional = false, onSkip, accountEmail, onChangeAccount, canChangeAccount = true, isSwitchingAccount }) {
  const heading = useRef(null);
  const contact = accountContact(accountEmail);
  const totalSteps = stepLabels.length;
  const completed = Math.max(0, step - 1);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  return <form data-font-surface="product" aria-busy={isSubmitting || undefined} className="setup-page"
    onSubmit={event => { event.preventDefault(); if (canContinue && !isSubmitting) onContinue?.(); }}>
    <header className="setup-bar">
      <div>
        <VisionaryLogo />
        {accountEmail && onChangeAccount && <button type="button" disabled={isSubmitting || !canChangeAccount} onClick={onChangeAccount}>
          {isSwitchingAccount ? 'Signing out…' : 'Use a different account'}
        </button>}
      </div>
    </header>
    <main id="main" tabIndex={-1} aria-labelledby="onboarding-title">
      {showNav && totalSteps > 0 && <div className="setup-progress">
        <div><span>{stepLabels[step - 1]}</span><span>Step {step} of {totalSteps}</span></div>
        <div role="progressbar" aria-label="Completed setup steps" aria-valuemin={0} aria-valuemax={totalSteps} aria-valuenow={completed}>
          <div style={{ width: `${completed / totalSteps * 100}%` }} />
        </div>
        <ol aria-label="Setup steps">{stepLabels.map((label, index) =>
          <li key={label} aria-current={index + 1 === step ? 'step' : undefined}>
            <span aria-hidden="true">{index < completed ? <Check size={14} /> : index + 1}</span>
            {index < completed && <b className="sr-only">Completed </b>}{label}
          </li>)}</ol>
      </div>}
      <section className="setup-content">
        <h1 ref={heading} tabIndex={-1} id="onboarding-title">{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {contact && <p className="setup-account">Using <bdi>{contact}</bdi></p>}
        {optional && <p className="setup-optional">Optional · You can add these details later.</p>}
        <fieldset disabled={isSubmitting}>{children}</fieldset>
        {showNav && <footer className="setup-navigation">
          {onBack && <button type="button" disabled={isSubmitting} onClick={onBack}>
            <ArrowLeft size={18} aria-hidden="true" />Back
          </button>}
          {optional && onSkip && <button type="button" disabled={isSubmitting} onClick={onSkip}>Skip for now</button>}
          <button type="submit" disabled={!canContinue || isSubmitting} className={primaryBtnAutoClass}>
            {isSubmitting ? <><Spinner />{isSwitchingAccount ? 'Signing out…' : 'Saving…'}</> : continueLabel}
          </button>
        </footer>}
      </section>
    </main>
  </form>;
}
