import { useEffect, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import VisionaryLogo from '@/components/VisionaryLogo';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { Spinner, primaryBtnAutoClass } from '@/components/auth/AuthUI';
import './product-onboarding.css';

export default function OnboardingLayout({ step = 1, totalSteps = 4, title, subtitle,
  onBack, onContinue, canContinue, isSubmitting, children, illustration = 'compass',
  continueLabel = 'Continue', optional = false, onSkip, accountEmail, onChangeAccount, isSwitchingAccount }) {
  const heading = useRef(null);
  useEffect(() => {
    const previous = document.title;
    document.title = title + ' | Visionary';
    window.scrollTo({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
    return () => { document.title = previous; };
  }, [title]);

  return <div className="setup-page" data-font-surface="product">
    <header className="setup-top"><div className="setup-frame"><VisionaryLogo /><span>Account setup</span></div></header>
    <main id="main" tabIndex={-1} className="setup-main" aria-labelledby="onboarding-title">
      <form className="setup-form" aria-busy={isSubmitting || undefined} onSubmit={event => {
        event.preventDefault();
        if (canContinue && !isSubmitting) onContinue?.();
      }}>
        <div className="setup-intro">
          <div className="setup-art" aria-hidden="true"><SpotIllustration subject={illustration} className="h-full w-full" /></div>
          <div className="setup-progress" role="progressbar" aria-label="Account setup" aria-valuemin={0} aria-valuemax={totalSteps} aria-valuenow={step - 1} aria-valuetext={`Step ${step} of ${totalSteps}`}>
            <span aria-current="step">Step {step} of {totalSteps}</span>
            <span className="setup-segments" aria-hidden="true">{Array.from({length: totalSteps}, (_, index) => <i key={index} data-active={index < step} />)}</span>
          </div>
          <h1 ref={heading} tabIndex={-1} id="onboarding-title">{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <fieldset disabled={isSubmitting} className="setup-fields">{children}</fieldset>
        <div className="setup-actions">
          <button type="submit" disabled={!canContinue || isSubmitting} className={primaryBtnAutoClass}>{isSubmitting ? <><Spinner />{isSwitchingAccount ? 'Signing out…' : 'Saving…'}</> : continueLabel}</button>
          {(onBack || (optional && onSkip)) && <div className="setup-secondary">
            {onBack && <button type="button" disabled={isSubmitting} onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Back</button>}
            {optional && onSkip && <button type="button" disabled={isSubmitting} onClick={onSkip}>Skip for now</button>}
          </div>}
        </div>
      </form>
    </main>
    {accountEmail && <footer className="setup-account"><div className="setup-frame">
      <span>Signed in as <strong>{accountEmail}</strong></span>
      {onChangeAccount && <button type="button" disabled={isSubmitting} onClick={onChangeAccount}>{isSwitchingAccount ? 'Signing out…' : 'Use a different account'}</button>}
    </div></footer>}
  </div>;
}
