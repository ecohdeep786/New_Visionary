import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import LandingNav from "@/components/landing/LandingNav";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFooter from "@/components/landing/LandingFooter";
import LandingFAQ from "@/components/landing/LandingFAQ";
import QuietLink from "@/components/landing/QuietLink";
import SpotIllustration from "@/components/landing/SpotIllustration";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { CATEGORIES } from "@/data/landingCategories";
import "./referral.css";

const pageChoices = [
  { path: "/register", label: "Registration", action: "Open registration" },
  { path: "/how-it-works", label: "How it works", action: "Open the learning guide" },
  ...CATEGORIES.map(({ path, label }) => ({ path, label, action: `Open the ${label.toLowerCase()} page` })),
];
const questions = [
  { q: "Does sharing a link earn a reward?", a: "Visionary currently offers no referral rewards, discounts or account credits." },
  { q: "Can I see who opened my link?", a: "Everyone shares the same public address. It contains no personal referral code, and Visionary provides no list of people who opened it or signed up." },
  { q: "What details do I need to share?", a: "The page address is enough. Send it directly to someone who would welcome it. Keep other people’s names, contact details and learning records private." },
];

function MoreLink({ to, href, children }) {
  return <QuietLink to={to} href={href}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

function ShareActions({ choice }) {
  const field = useRef(null);
  const operation = useRef(0);
  const [status, setStatus] = useState("");
  const [origin, setOrigin] = useState("https://visionary.org.in");
  const [shareAvailable, setShareAvailable] = useState(false);
  useEffect(() => {
    setOrigin(window.location.origin);
    setShareAvailable(typeof navigator.share === "function");
  }, []);
  const url = new URL(choice.path, origin).href;
  function selectAddress(message) {
    if (!field.current) return;
    field.current.focus();
    field.current.select();
    setStatus(message);
  }
  async function copyLink() {
    const id = ++operation.current;
    try {
      await navigator.clipboard.writeText(url);
      if (id === operation.current) setStatus("Link copied.");
    } catch {
      if (id === operation.current) selectAddress("Select Copy in your device’s menu to copy this address.");
    }
  }
  async function shareLink() {
    const id = ++operation.current;
    setStatus("");
    try {
      await navigator.share({ title: "Visionary", url });
    } catch (error) {
      if (id === operation.current && error?.name !== "AbortError") {
        selectAddress("Sharing is unavailable. You can copy the selected address.");
      }
    }
  }
  return (
    <>
      <label htmlFor="referral-signup-link" className="referral-label">Page address</label>
      <input ref={field} id="referral-signup-link" readOnly type="url" value={url} onFocus={event => event.currentTarget.select()} />
      <div className="referral-actions">
        <button type="button" className={CTA_LAW.inkPill} onClick={copyLink}>Copy link</button>
        {shareAvailable && <button type="button" className={CTA_LAW.greyPill} onClick={shareLink}>Share…</button>}
        <MoreLink to={choice.path}>{choice.action}</MoreLink>
      </div>
      <p role="status" className="referral-status">{status}</p>
    </>
  );
}

function SharePicker() {
  const { key } = useLocation();
  const lastChoice = useRef("/register");
  const [path, setPath] = useState("/register");
  useLayoutEffect(() => {
    const saved = window.history.state?.referralPath ?? lastChoice.current;
    const restored = pageChoices.some(option => option.path === saved) ? saved : "/register";
    lastChoice.current = restored;
    setPath(restored);
    window.history.replaceState({ ...window.history.state, referralPath: restored }, "");
  }, [key]);
  function choosePath(event) {
    const next = event.target.value;
    lastChoice.current = next;
    setPath(next);
    window.history.replaceState({ ...window.history.state, referralPath: next }, "");
  }
  const choice = pageChoices.find(option => option.path === path);
  return (
    <div className="referral-picker">
      <h2 id="share" tabIndex={-1}><span id="share-title">Choose a page to share.</span></h2>
      <label htmlFor="referral-destination" id="point-title" className="referral-label">Destination</label>
      <select id="referral-destination" value={path} onChange={choosePath}>
        {pageChoices.map(option => <option key={option.path} value={option.path}>{option.label}</option>)}
      </select>
      <ShareActions key={path} choice={choice} />
    </div>
  );
}

export default function ReferralPage() {
  return (
    <div className="page-referral min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Referral" />
        <section data-section="01-hero" className="referral-frame referral-opening">
          <div>
            <p data-type="label">Refer a friend</p>
            <h1 className="text-[48px] font-normal leading-[1.06] tracking-[-0.045em] sm:text-[64px] lg:text-[76px]">Share <span className="accent-gradient">Visionary.</span></h1>
            <p>A classmate, a teacher and a parent may want a different introduction. Send the page that fits the person you have in mind.</p>
            <MoreLink to="/referral#how">What happens when they open it?</MoreLink>
          </div>
          <SharePicker />
        </section>
        <section className="referral-story" aria-labelledby="how">
          <div className="referral-frame referral-story-grid">
            <div aria-hidden="true"><SpotIllustration subject="teamwork" className="referral-art" /></div>
            <div>
              <h2 id="how" tabIndex={-1}><span id="how-title">On the other end of the link.</span></h2>
              <p>Your friend can explore how Visionary is being designed for them before deciding whether to join.</p>
              <h3>When someone is ready to join</h3>
              <p>The registration link opens account creation for a new visitor. They choose whether to create an account and set it up themselves.</p>
              <MoreLink to="/how-it-works">Explore how Visionary works</MoreLink>
            </div>
          </div>
        </section>
        <section className="referral-questions" aria-labelledby="faq">
          <div className="referral-frame referral-columns">
            <h2 id="faq" tabIndex={-1}><span id="faq-title">Questions about sharing.</span></h2>
            <div id="honest-title"><LandingFAQ faqs={questions} defaultOpen={0} multiple showExpandAll /></div>
          </div>
        </section>
        <section className="referral-contact" aria-labelledby="closing-title">
          <div className="referral-frame">
            <h2 id="closing-title" tabIndex={-1}>Have a question?</h2>
            <div className="referral-actions">
              <MoreLink href="mailto:hello@visionary.org.in?subject=Referral%20question">Email the team</MoreLink>
              <MoreLink to="/updates">Read product updates</MoreLink>
              <MoreLink to="/community">Explore community plans</MoreLink>
              <MoreLink to="/partners">Institutional enquiries</MoreLink>
            </div>
          </div>
        </section>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
