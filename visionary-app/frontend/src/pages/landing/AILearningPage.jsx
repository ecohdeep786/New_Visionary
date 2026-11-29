import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import LandingNav from "@/components/landing/LandingNav";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFooter from "@/components/landing/LandingFooter";
import LandingFAQ from "@/components/landing/LandingFAQ";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { AUDIENCE_PATHS, PLANS, PRICING_FAQ, formatPrice } from "@/data/pricingConfig";
import { billingPath } from "@/lib/billingIntent";
import { readBillingPreview } from "@/services/billingClient";
import { useAuth } from "@/lib/AuthContext";
import learnerAvif from "@/assets/student-higher.avif";
import learnerWebp from "@/assets/student-higher.webp";
import "./pricing.css";

const paidPlans = PLANS.filter(plan => plan.id !== "start");

const accountIntro = {
  visitor: ["Start with a free account.", "Choose a role and set up your learning profile. Anyone 18 or older can start without a payment card."],
  setup: ["Finish setting up your account.", "Choose your role to finish your free profile. You can explore the billing previews along the way."],
  member: ["Explore your plan options.", "Open your workspace or compare the Personal and Family billing previews for your account."],
};

function FreeAccount() {
  const { account, authChecked } = useAuth();
  const signedIn = authChecked && account;
  const state = signedIn ? (account.onboarding_complete ? "member" : "setup") : "visitor";
  const [title, description] = accountIntro[state];
  return (
    <section className="pricing-intro" aria-labelledby="pricing-title">
      <div className="pricing-frame pricing-intro-grid">
        <div className="pricing-intro-copy">
          <h1 id="pricing-title">{title}</h1>
          <p>{description}</p>
          <div className="pricing-intro-actions">
            {signedIn ? (
              <Link to={account.onboarding_complete ? "/dashboard/home" : "/onboarding"} className={CTA_LAW.inkPill}>
                {account.onboarding_complete ? "Open Visionary" : "Continue setup"}
              </Link>
            ) : (
              <Link to="/register" className={CTA_LAW.inkPill}>Create a free account</Link>
            )}
            <a href="#plan-previews" className={CTA_LAW.quietLink}>Compare plans <ChevronDown aria-hidden="true" size={16} /></a>
          </div>
        </div>
        <picture className="pricing-portrait">
          <source type="image/avif" srcSet={learnerAvif} />
          <img src={learnerWebp} width="900" height="514" alt="A learner working on his laptop beside a window" {...{ fetchpriority: "high" }} />
        </picture>
      </div>
    </section>
  );
}

function PlanPreviews() {
  const [period, setPeriod] = useState("monthly");
  const [attempt, setAttempt] = useState(0);
  const [catalog, setCatalog] = useState(null);
  const [failed, setFailed] = useState(false);
  const annual = period === "annual";

  useEffect(() => {
    if (!attempt) return;
    let active = true;
    readBillingPreview().then(
      plans => { if (active) setCatalog(plans); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt]);

  function retry() {
    setFailed(false);
    setAttempt(current => current + 1);
  }
  return (
    <section id="plan-previews" className="pricing-offers" aria-labelledby="preview-heading">
      <div className="pricing-frame">
        <div className="pricing-section-head">
          <div>
            <h2 id="preview-heading" data-type="section">Plan previews.</h2>
            <p data-type="editorial-body">Compare Personal and Family in Indian rupees. These are test prices while Visionary develops its learning tools.</p>
          </div>
          <fieldset className="pricing-period">
            <legend className="sr-only">Billing period</legend>
            {["monthly", "annual"].map(value => (
              <label key={value}>
                <input type="radio" name="billing-period" value={value} checked={period === value} onChange={() => setPeriod(value)} />
                <span>{value === "monthly" ? "Monthly" : "Annual"}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <div className="pricing-cards">
          {paidPlans.map(plan => (
            <article key={plan.id} aria-labelledby={`plan-${plan.id}`} className="pricing-card">
              <h3 id={`plan-${plan.id}`} data-type="feature">{plan.name}</h3>
              <p className="pricing-audience">{plan.audience}</p>
              <div className="pricing-amount"><strong>{formatPrice(catalog?.find(item => item.id === plan.id) ?? plan, period)}</strong><span>per {annual ? "year" : "month"}</span></div>
              <details className="pricing-detail" onToggle={event => {
                if (event.currentTarget.open) setAttempt(current => current || 1);
              }}>
                <summary>{plan.name} billing details <ChevronDown aria-hidden="true" size={18} /></summary>
                <div>
                  <p>{plan.detail} {annual ? "The annual total covers a full year in one payment." : "The monthly amount covers one month."}</p>
                  {catalog ? (
                    <Link to={billingPath(plan.id, period)} className={CTA_LAW.quietLink}>Review {plan.name} in your account <ChevronIcon className="h-4 w-4" /></Link>
                  ) : (
                    <div className="pricing-availability">
                      <span role="status">{failed ? "Account billing is currently unavailable." : "Checking account billing…"}</span>
                      {(failed || attempt > 1) && <button type="button" aria-disabled={!failed} onClick={() => { if (failed) retry(); }} className={CTA_LAW.quietLink}>Check again</button>}
                    </div>
                  )}
                </div>
              </details>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function InstitutionEnquiries() {
  return (
    <section className="pricing-institutions" aria-labelledby="institution-heading">
      <div className="pricing-frame pricing-institution-row">
        <div>
          <h2 id="institution-heading" data-type="feature">For schools and organizations.</h2>
          <p data-type="editorial-body">Tell us who you support and what you’d like them to learn. We’ll discuss options for your school, college or workplace.</p>
        </div>
        <Link to="/contact#organization-enquiries" className={CTA_LAW.quietLink}>Discuss your organization <ChevronIcon className="h-4 w-4" /></Link>
      </div>
    </section>
  );
}

function PricingQuestions() {
  return (
    <section className="pricing-questions" aria-labelledby="pricing-questions-heading">
      <div className="pricing-frame pricing-questions-grid">
        <h2 id="pricing-questions-heading" data-type="section">Pricing questions.</h2>
        <LandingFAQ faqs={PRICING_FAQ} variant="row" defaultOpen={-1} />
      </div>
    </section>
  );
}

export default function AILearningPage() {
  return (
    <div className="page-pricing min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <Breadcrumb page="Pricing" />
      <main id="main" tabIndex={-1}>
        <FreeAccount />
        <PlanPreviews />
        <InstitutionEnquiries />
        <PricingQuestions />
        <nav aria-label="Visionary by audience" className="pricing-audiences">
          <div className="pricing-frame">
            <h2>Explore by role</h2>
            <ul>{AUDIENCE_PATHS.map(({ label, to }) => (
              <li key={to}><Link to={to} className={CTA_LAW.quietLink}>{label} <ChevronIcon className="h-4 w-4" /></Link></li>
            ))}</ul>
          </div>
        </nav>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
