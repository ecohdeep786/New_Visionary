import { Link } from "react-router-dom";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import LocalNav from "@/components/landing/LocalNav";
import CinematicHero from "@/components/landing/CinematicHero";
import QuietLink from "@/components/landing/QuietLink";
import ValuesStrip from "@/components/landing/ValuesStrip";
import PolicyContents from "@/components/landing/PolicyContents";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { LEGAL_META } from "@/data/legalMeta";
import stageImage from "@/assets/brand/hero-stage.webp";
import stageAvif from "@/assets/brand/hero-stage.avif";
import "@/components/landing/policy-reading.css";

const sections = [
  ["sync-devices", "Your signed-in browsers"],
  ["your-information", "Your learning records"],
  ["protected-in-transit", "Connection, storage and access"],
  ["report-security", "Report a concern"],
  ["key-terms-title", "Key terms"],
];
const glossary = [
  ["Browser session", "A sign-in to Visionary from a browser. One device can have more than one browser session."],
  ["Encryption", "A way of encoding information so it can be read only with the appropriate key."],
  ["HTTPS", "The encrypted connection between your browser and the service."],
  ["Role-based access", "Permissions limited to the information and actions a person or service needs for an authorized role."],
  ["Workspace records", "Questions, practice or projects saved in a browser or linked to an account."],
  ["Vulnerability", "A weakness in a system that could put information or access at risk."],
];
const address = "security@visionary.org.in";
const draft = `mailto:${address}?subject=Security%20report`;
const arrow = <ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" />;

function TopicHeading({ id, children }) {
  return <header><h2 id={id} tabIndex={-1} className="text-[28px]">{children}</h2></header>;
}

export default function SecurityPage() {
  return <div className="page-security policy-reading min-h-screen bg-white" style={{ fontFamily: fontStack }}>
    <LandingNav /><LocalNav title="Security" />
    <main id="main" tabIndex={-1}>
      <CinematicHero title="Secure by design," accent="with secure connections."
        image={{ src: stageImage, avifSrcSet: stageAvif, alt: "A learner holding a laptop, ready to learn" }} inFlow={56} />
      <section className="policy-opening" aria-labelledby="security-summary-title">
        <div className="policy-measure policy-opening-grid">
          <div><p className="policy-date">Effective {LEGAL_META.security.lastUpdated}</p>
            <h2 id="security-summary-title" tabIndex={-1}>Account security.</h2></div>
          <div><p>Check where you’ve signed in, learn how your records are protected or tell us about a security concern.</p>
            <div className="policy-actions"><Link to="/dashboard/settings" className={CTA_LAW.inkPill}>Review browser sessions</Link>
              <QuietLink to="/security#report-security">Report a concern {arrow}</QuietLink></div></div>
        </div>
      </section>
      <div className="policy-measure policy-columns">
        <PolicyContents title="In this guide" sections={sections} />
        <article className="policy-prose" aria-label="Security guide">
          <section aria-labelledby="sync-devices">
            <TopicHeading id="sync-devices">Your signed-in browsers</TopicHeading>
            <p>Open Account security to see the browser sessions associated with your account. Use your usual sign-in method and finish account setup to reach the list.</p>
            <h3 id="your-control" tabIndex={-1}>If a session looks unfamiliar</h3>
            <p>Refresh the list. Where your account offers “Sign out on all devices,” you can end the other sessions and sign out of this browser too. On a shared device, sign out when you finish.</p>
            <QuietLink to="/dashboard/settings">Open account security {arrow}</QuietLink>
          </section>
          <section aria-labelledby="your-information">
            <TopicHeading id="your-information">Your learning records</TopicHeading>
            <p>Sign in to the same account on another device to see your account details and saved learning history. Browser-local records stay on the device that holds them. Resuming a lesson, conversation or project across devices is still in development.</p>
            <div className="policy-actions"><QuietLink to="/dashboard/learn">Open saved learning {arrow}</QuietLink>
              <QuietLink to="/privacy">Read the privacy policy {arrow}</QuietLink></div>
          </section>
          <section aria-labelledby="protected-in-transit">
            <TopicHeading id="protected-in-transit">Connection, storage and access</TopicHeading>
            <p>Visionary uses HTTPS to protect information as it travels between your browser and the service. Keeping your browser and operating system up to date helps them use current connection protections.</p>
            <h3 id="protected-when-stored" tabIndex={-1}>Stored information</h3>
            <p>Technical and organizational safeguards protect stored account information. They include controls on infrastructure, credentials and access. The privacy policy explains which records Visionary keeps and why.</p>
            <h3 id="access-controlled" tabIndex={-1}>Who can see a record</h3>
            <p>Access requires an authorized identity and is limited to the task. Selecting a teacher, parent or organization role does not grant access to another person’s learning records.</p>
            <h3 id="security-over-time" tabIndex={-1}>Ongoing protection</h3>
            <p id="commitments" tabIndex={-1}>Our commitments are to limit access, protect information, investigate reported concerns and explain what our safeguards cover. We aim to keep dependencies current and review configurations as the service changes.</p>
          </section>
          <section aria-labelledby="report-security">
            <TopicHeading id="report-security">Report a security concern</TopicHeading>
            <p>If you notice unexpected access or a possible weakness, email the security team. Include the affected page and a short description of what happened. Leave out passwords, verification codes and other people’s records.</p>
            <div className="policy-contact" id="contact" tabIndex={-1}>
              <h3>Security team</h3><QuietLink href={`mailto:${address}`}>{address} {arrow}</QuietLink>
              <div><a href={draft} className={CTA_LAW.inkPill}>Draft a security report</a></div>
            </div>
            <div className="policy-actions"><QuietLink to="/help">Get help with your account {arrow}</QuietLink>
              <QuietLink to="/contact">Other contact options {arrow}</QuietLink></div>
          </section>
          <section aria-labelledby="key-terms-title">
            <TopicHeading id="key-terms-title">Key terms</TopicHeading>
            <dl className="policy-definitions">{glossary.map(([word, meaning]) =>
              <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl>
          </section>
        </article>
      </div>
    </main>
    <ValuesStrip current="/security" /><LandingFooter variant="quiet" compactOnMobile />
  </div>;
}
