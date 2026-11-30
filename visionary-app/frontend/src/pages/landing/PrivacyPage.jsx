import { useState } from "react";
import { ShieldCheck, ChevronDown } from "lucide-react";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import LocalNav from "@/components/landing/LocalNav";
import CinematicHero from "@/components/landing/CinematicHero";
import QuietLink from "@/components/landing/QuietLink";
import ValuesStrip from "@/components/landing/ValuesStrip";
import PolicyContents from "@/components/landing/PolicyContents";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { color, CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { LEGAL_META, GRIEVANCE_OFFICER } from "@/data/legalMeta";
import stageHeroWebp from "@/assets/brand/hero-stage.webp";
import stageHeroAvif from "@/assets/brand/hero-stage.avif";
import "./privacy.css";

const COLORS = { navy: color.link };
const request = `mailto:${GRIEVANCE_OFFICER.email}?subject=Privacy%20request`;
const sections = [
  ["what-we-collect", "What we collect"], ["purpose", "Why we use it"],
  ["sharing", "Who can see it"], ["your-controls", "Your controls"],
  ["security", "How we protect it"], ["data-requests", "Access and deletion requests"],
  ["retention", "How long we keep it"], ["younger-learners", "Younger learners"],
  ["explainers", "Common questions"], ["grievance-officer", "Contact and grievances"],
];
const dataTypes = [
  ["Account information", "Identity and contact details used to create or open a workspace, and the role used to show the relevant learning tools."],
  ["Learning activity", "Questions, materials, practice activity, progress and projects you provide or save when using a supported feature."],
  ["Device and technical details", "Basic browser, device and diagnostic information that helps keep the service reliable, secure and compatible with your device."],
  ["Preferences", "Choices such as language, accessibility, audio interaction and optional learning memory where these settings are supported."],
];
const permissions = [
  ["Learners", "Learners can review their own work. The proposed family and teacher progress views exclude private conversation text."],
  ["Teachers", "In the classroom design, a teacher’s access to learning evidence is limited to assigned classes."],
  ["Parents and guardians", "Proposed summaries require a verified connection and permission to share the learner’s progress and activity."],
  ["Institutions", "The organization view is designed for aggregate information appropriate to the institution’s role."],
  ["Service providers", "Trusted providers may process information only to operate, secure, support or improve Visionary under appropriate contractual safeguards."],
];
const questions = [
  ["What information does Visionary collect?", "Depending on the features you use, this can include account details, questions and content you provide, learning activity, progress, projects and information needed to operate the service."],
  ["Why does Visionary use personal information?", "To provide, maintain and improve the service, keep saved work available, protect people and the service from misuse, and communicate with you."],
  ["Who can see my learning information?", "Access depends on authorization and a verified learning relationship. Selecting a role does not by itself grant access to someone else’s records."],
  ["How long is information retained?", "Account data is kept for the purposes described in this policy. Records held only in a browser remain there until you remove them or clear its storage."],
  ["Can I request deletion?", "Yes. Contact the Grievance Officer to request access, correction or deletion. Visionary may need to verify your account and any applicable retention requirements."],
  ["Does information sync across devices?", "Information held only in a browser stays on that device. Account-linked information can be available on another device after you securely sign in."],
];
const terms = [
  ["Workspace", "The learning environment you use in a browser."],
  ["Learning records", "Questions, practice, projects and progress associated with your device or account."],
  ["Browser-local storage", "Information saved by a browser on one device."],
  ["Account services", "Connected features that use your signed-in identity and permissions."],
  ["Grievance Officer", "The named person responsible for reviewing privacy requests and grievances."],
  ["DPDP Act", "India’s Digital Personal Data Protection Act."],
];

const arrow = <ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" />;

function Chapter({ id, title, children }) {
  return <section className="privacy-chapter" aria-labelledby={id}>
    <h2 className="text-[28px]" id={id} tabIndex={-1}>{title}</h2><div className="privacy-chapter-body">{children}</div>
  </section>;
}

function Definitions({ items }) {
  return <dl className="privacy-definitions">{items.map(([label, description]) =>
    <div key={label}><dt>{label}</dt><dd>{description}</dd></div>)}</dl>;
}

function Questions() {
  const [open, setOpen] = useState(null);
  return <div className="privacy-questions">{questions.map(([question, answer], index) =>
    <div key={question}>
      <h3><button id={`privacy-faq-trigger-${index}`} type="button" aria-expanded={open === index}
        aria-controls={`privacy-faq-${index}`} onClick={() => setOpen(open === index ? null : index)}>
        {question}<ChevronDown size={18} aria-hidden="true" />
      </button></h3>
      <div id={`privacy-faq-${index}`} role="region" aria-labelledby={`privacy-faq-trigger-${index}`} hidden={open !== index}><p>{answer}</p></div>
    </div>)}</div>;
}

export default function PrivacyPage() {
  return <div className="page-privacy min-h-screen bg-white" style={{ fontFamily: fontStack }}>
    <LandingNav /><LocalNav title="Privacy" />
    <main id="main" tabIndex={-1}>
      <CinematicHero title="Your learning is personal." accent="Privacy should be clear."
        image={{ src: stageHeroWebp, avifSrcSet: stageHeroAvif, alt: "A learner holding a laptop, ready to learn" }} inFlow={56} />
      <section className="privacy-intro" aria-labelledby="privacy-summary-title">
        <div className="privacy-frame privacy-intro-grid">
          <div><p className="privacy-date">Effective {LEGAL_META.privacy.lastUpdated}</p>
            <h2 id="privacy-summary-title" tabIndex={-1}>Privacy policy.</h2>
            <div className="privacy-pledge"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.8} style={{ color: COLORS.navy }} aria-hidden="true" />
              <p>Visionary will never show ads or sell your personal information. We honor verified deletion requests, subject to applicable retention requirements.</p></div>
          </div>
          <div className="privacy-overview-actions">
            <p>Read what Visionary uses, who can access it and how to make a request.</p>
            <div className="privacy-actions"><a href={request} className={CTA_LAW.inkPill}>Email a privacy request</a>
              <QuietLink to="/privacy#your-controls">Review your choices{arrow}</QuietLink></div>
          </div>
        </div>
      </section>
      <div className="privacy-frame privacy-reader">
        <PolicyContents title="In this policy" sections={sections} />
        <article className="privacy-copy" aria-label="Privacy policy">
          <Chapter id="what-we-collect" title="What we collect">
            <p>The information involved depends on the features you use. Some records stay in your browser. Account services use information needed to sign you in and provide connected features.</p>
            <Definitions items={dataTypes} />
          </Chapter>
          <Chapter id="purpose" title="Why we use it">
            <p>We use personal information to provide your workspace and keep the work you choose to save available. This includes supporting questions and practice where the relevant feature is available.</p>
            <p>We also use it to diagnose issues, improve service performance, prevent misuse, respond to requests and send service communications or updates you choose to receive.</p>
          </Chapter>
          <Chapter id="sharing" title="Who can see it">
            <p>Visibility depends on authorization and an explicit learning relationship. A role selected at setup is not permission to see another person’s learning records.</p>
            <Definitions items={permissions} />
            <p>We may also share information to meet legal obligations under Indian law. Legal demands are handled through the grievance process below.</p>
          </Chapter>
          <Chapter id="your-controls" title="Your controls">
            <p>Sign in to see the data policy available to your account and review its sharing consents. The profile page lets you review your account details. Setup is required before entering a workspace.</p>
            <div className="privacy-actions"><QuietLink to="/dashboard/privacy">Open account privacy{arrow}</QuietLink><QuietLink to="/dashboard/profile">Open your profile{arrow}</QuietLink></div>
            <p>Browser-local records stay on the device that stores them. Clearing browser storage removes those local records. Self-service account export is unavailable. You can ask the Grievance Officer about access, correction or deletion.</p>
            <QuietLink to="/cookies">Read about browser storage and cookies{arrow}</QuietLink>
          </Chapter>
          <Chapter id="security" title="How we protect it">
            <p>Visionary uses access controls, secure transport and appropriate storage safeguards to protect information. We review these protections as the service changes and limit access to people and providers who need it for their work.</p>
            <QuietLink to="/security">Read about security{arrow}</QuietLink>
          </Chapter>
          <Chapter id="data-requests" title="Access and deletion requests">
            <p>You can request access to personal information associated with your use of Visionary, ask for a correction or request deletion. Describe the account or record concerned. The Grievance Officer may need to verify your identity and confirm any applicable retention requirements before acting.</p>
            <a href={request} className={CTA_LAW.inkPill}>Email a privacy request</a>
          </Chapter>
          <Chapter id="retention" title="How long we keep it">
            <p>Account information is retained only as long as needed to provide the service, meet legal obligations, resolve disputes and protect Visionary. Records saved locally stay in this browser until you remove them or clear its storage.</p>
            <p>On a shared device, sign out when you finish. Clearing local storage does not delete your account or its server-held records.</p>
          </Chapter>
          <Chapter id="younger-learners" title="Younger learners">
            <p>Where a learner is a child under the DPDP Act, Visionary applies the relevant consent and safeguard requirements, including age-appropriate experiences and verified consent where required.</p>
            <p>Under-18 workspace activation is currently unavailable while the verified guardian setup is in development.</p>
            <QuietLink to="/safety">Read the learner safety guidance{arrow}</QuietLink>
          </Chapter>
          <Chapter id="explainers" title="Common questions"><Questions /></Chapter>
          <Chapter id="grievance-officer" title="Contact and grievances">
            <p>For a question about this policy or a formal privacy grievance, email the officer below. Include enough detail to identify your request. Keep passwords, verification codes and private learning records out of the first message.</p>
            <div className="privacy-officer"><h3>{GRIEVANCE_OFFICER.name}</h3><p>{GRIEVANCE_OFFICER.role}</p>
              <QuietLink href={`mailto:${GRIEVANCE_OFFICER.email}`}>{GRIEVANCE_OFFICER.email}{arrow}</QuietLink>
              <p>{GRIEVANCE_OFFICER.response}</p></div>
            <QuietLink to="/contact">Other contact options{arrow}</QuietLink>
          </Chapter>
          <Chapter id="key-terms-title" title="Key terms"><Definitions items={terms} /></Chapter>
        </article>
      </div>
    </main>
    <ValuesStrip current="/privacy" /><LandingFooter variant="quiet" compactOnMobile />
  </div>;
}
