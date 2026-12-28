import LandingNav from "@/components/landing/LandingNav";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFooter from "@/components/landing/LandingFooter";
import QuietLink from "@/components/landing/QuietLink";
import ValuesStrip from "@/components/landing/ValuesStrip";
import SpotIllustration from "@/components/landing/SpotIllustration";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { LEGAL_META, RESPONSE_TIMES } from "@/data/legalMeta";
import { learnerActivation } from "@/data/learnerAccess";
import "./safety.css";

const mailbox = "safety@visionary.org.in";
const subject = encodeURIComponent("Safety concern");
const body = encodeURIComponent("Where it happened (page or feature):\n\nWhat happened and when:\n\n");
const reportDraft = `mailto:${mailbox}?subject=${subject}&body=${body}`;

function MoreLink({ to, href, children }) {
  return <QuietLink to={to} href={href}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

export default function SafetyPage() {
  return (
    <div className="page-safety min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Safety" />
        <section data-section="01-hero" className="safety-frame safety-opening">
          <div>
            <h1 className="text-[48px] font-normal leading-[1.06] tracking-[-0.045em] sm:text-[64px] lg:text-[76px]">Learner <span className="accent-gradient">safety.</span></h1>
            <p>If something on Visionary puts a learner at risk, you can tell the safety team directly. Anyone can report a concern.</p>
            <div className="safety-actions">
              <a className={CTA_LAW.inkPill} href={reportDraft}>Email a safety concern</a>
              <MoreLink to="/safety#reporting">What to include</MoreLink>
            </div>
            <p className="safety-note">Opens a draft to {mailbox}.</p>
          </div>
          <div aria-hidden="true"><SpotIllustration subject="shield" className="safety-art" /></div>
        </section>
        <section className="safety-report" aria-labelledby="reporting">
          <div className="safety-frame safety-columns">
            <div>
              <h2 id="reporting" tabIndex={-1}><span id="reporting-title">Tell us what happened.</span></h2>
              <p className="safety-timing">{RESPONSE_TIMES.safety}</p>
            </div>
            <div className="safety-prose">
              <h3>Where and when</h3>
              <p>Name the page or feature and describe what you saw. Include when it happened and what concerned you.</p>
              <h3 id="share" tabIndex={-1}>Before you send</h3>
              <p>Leave out passwords, verification codes, payment details and private learner records. If someone asks for these and claims to be from Visionary, describe the request in your report.</p>
              <a href={reportDraft} className="safety-address">{mailbox}</a>
            </div>
          </div>
        </section>
        <section className="safety-chapter" aria-labelledby="protections">
          <div className="safety-frame safety-columns">
            <div id="statement-title"><h2 id="protections" tabIndex={-1}><span id="protections-title">Age and account setup.</span></h2></div>
            <div className="safety-prose">
              <p>Setup asks for an age range. Adults can finish setup after verifying their account. {learnerActivation}</p>
              <p>Where verification is available, an independent reviewer checks both people’s ages and their relationship. The guardian must then confirm consent. Sharing progress reports requires separate permission.</p>
              <p>Choosing a parent, teacher or organization role alone gives someone no access to another learner’s account.</p>
              <MoreLink to="/help">Get help with an account</MoreLink>
            </div>
          </div>
        </section>
        <section className="safety-family" aria-labelledby="family">
          <div className="safety-frame safety-columns">
            <div><p data-type="label">In development</p>
              <h2 id="family" tabIndex={-1}><span id="family-title">What families and schools could see.</span></h2></div>
            <div className="safety-prose">
              <h3>For a family</h3>
              <p>Visionary is designing progress summaries around a verified connection and permission to share. A family could see the progress it is authorized to see.</p>
              <MoreLink to="/parent">Explore the parent experience</MoreLink>
              <h3>For a school</h3>
              <p>The proposed school reports would bring together patterns across a group, so educators could see where a class needs support.</p>
              <MoreLink to="/organization">Explore the organization experience</MoreLink>
            </div>
          </div>
        </section>
        <section className="safety-related" aria-labelledby="closing-title">
          <div className="safety-frame">
            <h2 id="closing-title" tabIndex={-1}>Other questions.</h2>
            <div className="safety-actions">
              <MoreLink href={`mailto:${mailbox}?subject=Safety%20question`}>Ask a safety question</MoreLink>
              <MoreLink to="/privacy">Read the privacy policy</MoreLink>
              <MoreLink to="/contact#grievance">Contact the Grievance Officer</MoreLink>
              <MoreLink to="/terms">Read the terms</MoreLink>
            </div>
            <p className="safety-note">Safety guidance updated {LEGAL_META.safety.lastUpdated}.</p>
          </div>
        </section>
      </main>
      <ValuesStrip current="/safety" />
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
