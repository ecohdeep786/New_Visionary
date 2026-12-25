import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import ValuesStrip from "@/components/landing/ValuesStrip";
import SpotIllustration from "@/components/landing/SpotIllustration";
import QuietLink from "@/components/landing/QuietLink";
import LocalNav from "@/components/landing/LocalNav";
import CinematicHero from "@/components/landing/CinematicHero";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import stageImage from "@/assets/brand/hero-stage.webp";
import stageAvif from "@/assets/brand/hero-stage.avif";
import "./accessibility.css";

const topics = [
  ["vision", "Seeing and reading"], ["motor", "Keyboard and touch"],
  ["voice", "Hearing and speaking"], ["language", "Language choices"], ["sync", "Using another device"],
];
const localItems = [
  { to: "/accessibility", label: "Overview" },
  { to: "/accessibility#ways", label: "Topics", fragments: [
    "#ways-title", "#resources", "#resources-title", ...topics.flatMap(([id]) => ["#" + id, "#" + id + "-title"]),
  ] },
  { to: "/accessibility#feedback", label: "Feedback", fragments: ["#closing-title", "#commitment-title"] },
];
const email = "accessibility@visionary.org.in";
const arrow = <ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" />;

function Topic({ id, title, children }) {
  return <section id={id} className="access-topic" aria-labelledby={id + "-title"}>
    <header><h2 id={id + "-title"} tabIndex={-1} className="text-[28px]">{title}</h2></header>
    <div className="access-answer">{children}</div>
  </section>;
}

function Instructions({ summary, children }) {
  return <details className="access-instructions">
    <summary>{summary}<ChevronDown size={18} aria-hidden="true" /></summary>
    <div>{children}</div>
  </details>;
}

export default function AccessibilityPage() {
  return <div className="page-accessibility min-h-screen bg-white" style={{ fontFamily: fontStack }}>
    <LandingNav /><LocalNav title="Accessibility" items={localItems} className="access-local" />
    <main id="main" tabIndex={-1}>
      <CinematicHero title="Help every learner learn" accent="how they learn best."
        image={{ src: stageImage, avifSrcSet: stageAvif, alt: "A learner holding a laptop, ready to learn" }} inFlow={56} />

      <section id="ways" className="access-opening" aria-labelledby="ways-title">
        <div className="access-frame access-opening-grid">
          <div><h2 id="ways-title" tabIndex={-1}>Ways to use Visionary.</h2>
            <p>Make the page easier to read, find your way with a keyboard or check the language saved to your account.</p>
            <QuietLink to="/accessibility#feedback">Report an accessibility barrier {arrow}</QuietLink></div>
          <div className="access-symbol" aria-hidden="true"><SpotIllustration subject="accessibility" className="access-art" /></div>
        </div>
        <nav className="access-frame access-topics-nav" aria-label="Accessibility topics">
          {topics.map(([id, label]) => <Link key={id} to={`/accessibility#${id}`}>{label} {arrow}</Link>)}
        </nav>
      </section>

      <div className="access-frame access-guide">
        <Topic id="vision" title="Seeing and reading">
          <p>Use your browser’s zoom to enlarge this page. Text wraps within the reading column. If you use a screen reader, its headings list lets you move directly to a topic.</p>
          <Instructions summary="Text size and motion">
            <p>In a desktop browser, open the menu and choose Zoom. On Windows you can also press <kbd>Ctrl</kbd> and <kbd>+</kbd>. On a Mac, use <kbd>Command</kbd> and <kbd>+</kbd>. Use the same modifier with <kbd>0</kbd> to return to the default zoom.</p>
            <p>If movement is distracting, enable reduced motion in your device settings. This page then jumps directly to the section you choose.</p>
          </Instructions>
        </Topic>
        <Topic id="motor" title="Keyboard and touch">
          <p>Press <kbd>Tab</kbd> to move forward through links and controls. Use <kbd>Shift</kbd> with <kbd>Tab</kbd> to go back. A focus outline shows where you are.</p>
          <Instructions summary="Skip navigation and open details">
            <p>From the top of the page, press <kbd>Tab</kbd> to reveal “Skip to content,” then <kbd>Enter</kbd> to move to the main content. Use <kbd>Enter</kbd> on a focused link. Press <kbd>Space</kbd> to open or close these details.</p>
            <p>In Safari on a Mac, use <kbd>Option</kbd> with <kbd>Tab</kbd> if Tab skips links. To use Tab on its own, open Safari settings, choose Advanced and enable tabbing to every item.</p>
            <p>On a touch screen, tap the topic name or the disclosure label to open it.</p>
          </Instructions>
        </Topic>
        <Topic id="voice" title="Hearing and speaking">
          <p>The learning example is available in writing. You can read it without using sound or a microphone. Live voice lessons and spoken answers are still in development.</p>
          <QuietLink to="/how-it-works#example-title">Read the learning example {arrow}</QuietLink>
        </Topic>
        <Topic id="language" title="Language choices">
          <p>Choose a preferred learning language during account setup. The signed-in workspace has interface text in English, Hindi and Bengali. Your profile shows the saved choice. Switching the interface language from the profile is still in development.</p>
          <QuietLink to="/dashboard/profile">View your profile language {arrow}</QuietLink>
        </Topic>
        <Topic id="sync" title="Using another device">
          <p>Open Visionary in a browser on your phone, tablet or computer. Sign in with the same account to see your profile and saved learning history. Continuing an active lesson or project on another device is still in development.</p>
          <div className="access-links"><QuietLink to="/dashboard/learn">Open saved learning {arrow}</QuietLink>
            <QuietLink to="/dashboard/settings">Review browser sessions {arrow}</QuietLink></div>
        </Topic>
      </div>

      <section id="feedback" className="access-feedback" aria-labelledby="closing-title">
        <div className="access-frame access-feedback-grid">
          <div><header><h2 id="closing-title" tabIndex={-1}>Tell us what got in the way.</h2></header>
            <p>Send the page, what you were trying to do and what happened. You can include your browser or assistive technology if it helps explain the barrier.</p>
            <div className="access-links"><a href="mailto:accessibility@visionary.org.in?subject=Accessibility%20barrier" className={CTA_LAW.inkPill}>Draft a barrier report</a>
              <QuietLink href="mailto:accessibility@visionary.org.in">{email} {arrow}</QuietLink></div></div>
          <div className="access-commitment"><h3 id="commitment-title" tabIndex={-1}>What happens to your report</h3>
            <p>The accessibility team reads and responds to every barrier report. Your description helps the team understand which task needs attention.</p></div>
        </div>
      </section>
      <section id="resources" className="access-frame access-resources" aria-labelledby="resources-title">
        <h2 id="resources-title" className="text-[28px]" tabIndex={-1}>More ways to get help</h2>
        <div className="access-links"><QuietLink to="/help">Help center {arrow}</QuietLink><QuietLink to="/download">Browser and app availability {arrow}</QuietLink>
          <QuietLink to="/security">Account security {arrow}</QuietLink><QuietLink to="/privacy">Privacy policy {arrow}</QuietLink></div>
      </section>
    </main>
    <ValuesStrip current="/accessibility" /><LandingFooter variant="quiet" compactOnMobile />
  </div>;
}
