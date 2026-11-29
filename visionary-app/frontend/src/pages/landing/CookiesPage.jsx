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

const index = [
  ["preferences", "Your cookie choices"], ["what-cookies-are", "Cookies and browser storage"],
  ["managing", "Manage site data"], ["contact", "Cookie questions"], ["key-terms-title", "Key terms"],
];
const kinds = [
  ["Essential cookies", "Required for sign-in", "They keep you signed in, recognize the browser session and protect account requests."],
  ["Preference cookies", "Off", "These would remember choices such as language or appearance on this device."],
  ["Analytics cookies", "Off", "These would measure how people use the service."],
];
const guides = [
  ["Safari on iPhone", "https://support.apple.com/en-in/105082"],
  ["Safari on Mac", "https://support.apple.com/en-ie/guide/safari/sfri11471/mac"],
  ["Chrome", "https://support.google.com/chrome/answer/95647?hl=en"],
  ["Microsoft Edge", "https://support.microsoft.com/en-us/edge/manage-cookies-in-microsoft-edge-view-allow-block-delete-and-use"],
  ["Firefox", "https://support.mozilla.org/en-US/kb/clear-cookies-and-site-data-firefox"],
];
const glossary = [
  ["Cookie", "A small piece of information that a website asks your browser to store."],
  ["Essential cookie", "A cookie needed for functions such as secure sign-in and account access."],
  ["Preference cookie", "An optional cookie that remembers a choice between visits."],
  ["Analytics cookie", "An optional cookie used to understand how people use a service."],
  ["Browser storage", "Data a site can keep on one device, including local records stored separately from cookies."],
  ["Consent", "An explicit choice to allow an optional use. You can decline or withdraw it."],
];
const arrow = <ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" />;

function Heading({ id, children }) {
  return <header><h2 className="text-[28px]" id={id} tabIndex={-1}>{children}</h2></header>;
}

export default function CookiesPage() {
  return <div className="page-cookies policy-reading min-h-screen bg-white" style={{ fontFamily: fontStack }}>
    <LandingNav /><LocalNav title="Cookies" />
    <main id="main" tabIndex={-1}>
      <CinematicHero title="How we use cookies. And how" accent="you control them."
        image={{ src: stageImage, avifSrcSet: stageAvif, alt: "A learner holding a laptop, ready to learn" }} inFlow={56} />
      <section className="policy-opening" aria-labelledby="cookies-summary-title">
        <div className="policy-measure policy-opening-grid">
          <div><p className="policy-date">Effective {LEGAL_META.cookies.lastUpdated}</p>
            <h2 id="cookies-summary-title" tabIndex={-1}>Cookie policy.</h2></div>
          <div><p>Essential cookies keep sign-in working. Optional preference and analytics cookies are off. Your browser controls what stays on this device.</p>
            <div className="policy-actions"><Link className={CTA_LAW.inkPill} to="/cookies#preferences">See current cookie use</Link>
              <QuietLink to="/cookies#managing">Manage site data {arrow}</QuietLink></div></div>
        </div>
      </section>
      <div className="policy-measure policy-columns">
        <PolicyContents title="In this policy" sections={index} />
        <article className="policy-prose" aria-label="Cookie policy">
          <section aria-labelledby="preferences">
            <Heading id="preferences">Your cookie choices</Heading>
            <p>There are no optional cookies to enable or disable in Visionary today.</p>
            <h3 id="types" tabIndex={-1}>Current cookie use</h3>
            <dl className="policy-definitions">{kinds.map(([name, status, explanation]) =>
              <div key={name}><dt>{name}</dt><dd><strong>{status}.</strong> {explanation}</dd></div>)}</dl>
            <h3 id="principles" tabIndex={-1}>No advertising cookies</h3>
            <p>Visionary will never use cookies to show you ads. We do not track you across other sites. We will ask for your consent before using any optional cookies. You can decline or withdraw consent and continue using the service.</p>
          </section>
          <section aria-labelledby="what-cookies-are">
            <Heading id="what-cookies-are">Cookies and browser storage</Heading>
            <p>A cookie helps a website recognize a request from your browser. A sign-in cookie can have an expiry date and may remain when you close the browser. Sign out when you finish on a shared device.</p>
            <p>Other site data, such as a locally saved preference or learning record, can stay in browser storage. Account-linked information is kept separately. The privacy policy explains how Visionary uses personal information and how to request access or deletion.</p>
            <QuietLink to="/privacy">Read the privacy policy {arrow}</QuietLink>
          </section>
          <section aria-labelledby="managing">
            <Heading id="managing">Manage site data</Heading>
            <p>Open your browser’s privacy or website-data settings to inspect, remove or block cookies for Visionary. Blocking essential cookies can prevent sign-in. Removing all site data can also erase records saved only in that browser.</p>
            <p>To remove data for this site alone, find Visionary in the browser’s list of stored sites and select its entry. Clearing that data does not delete your Visionary account. Choose your browser for its instructions.</p>
            <ul className="policy-guide-links" aria-label="Browser instructions">{guides.map(([name, href]) =>
              <li key={name}><QuietLink href={href}>{name} {arrow}</QuietLink></li>)}</ul>
          </section>
          <section aria-labelledby="contact">
            <Heading id="contact">Cookie questions</Heading>
            <p>Email the team with a question about cookies or site storage. For help with signed-in browsers, visit the account security guide.</p>
            <div className="policy-actions"><QuietLink href="mailto:hello@visionary.org.in?subject=Cookie%20question">hello@visionary.org.in {arrow}</QuietLink>
              <QuietLink to="/security#sync-devices">Read about browser sessions {arrow}</QuietLink></div>
          </section>
          <section aria-labelledby="key-terms-title">
            <Heading id="key-terms-title">Key terms</Heading>
            <dl className="policy-definitions">{glossary.map(([word, meaning]) =>
              <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl>
          </section>
        </article>
      </div>
    </main>
    <ValuesStrip current="/cookies" /><LandingFooter variant="quiet" compactOnMobile />
  </div>;
}
