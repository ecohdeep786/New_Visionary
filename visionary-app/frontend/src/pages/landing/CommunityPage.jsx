import { useState } from "react";
import { Link } from "react-router-dom";
import { Pause, Play } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFAQ from "@/components/landing/LandingFAQ";
import LazyImage from "@/components/landing/LazyImage";
import QuietLink from "@/components/landing/QuietLink";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import "./community.css";
import imgM1 from "@/assets/student-primary.webp";
import imgM2 from "@/assets/student-vocational.webp";
import imgM3 from "@/assets/organization-problem-3-1600w.webp";
import imgM4 from "@/assets/problem-practice.webp";
import imgM5 from "@/assets/teacher-problem-2.webp";
import imgM6 from "@/assets/student-secondary.webp";
import imgM7 from "@/assets/student-competitive.webp";
import imgM8 from "@/assets/problem-understanding.webp";
import imgM9 from "@/assets/organization-problem-2-1600w.webp";
import imgM10 from "@/assets/professional-problem-1-1600w.webp";
import imgM11 from "@/assets/student-higher.webp";
import imgM12 from "@/assets/organization-problem-1-1600w.webp";
import { fontStack, CTA_LAW } from "@/components/landing/system/tokens";

const MARQUEE_TOP = [
  { img: imgM1, alt: "" }, { img: imgM2, alt: "" }, { img: imgM3, alt: "" },
  { img: imgM4, alt: "" }, { img: imgM5, alt: "" }, { img: imgM6, alt: "" },
];
const MARQUEE_BOTTOM = [
  { img: imgM7, alt: "" }, { img: imgM8, alt: "" }, { img: imgM9, alt: "" },
  { img: imgM10, alt: "" }, { img: imgM11, alt: "" }, { img: imgM12, alt: "" },
];

function PhotoMarquee() {
  const [paused, setPaused] = useState(false);
  return (
    <div className="community-photos" data-paused={paused ? "true" : undefined}>
      <style>{`
        @keyframes community-marquee-left { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes community-marquee-right { from { transform: translateX(-50%); } to { transform: translateX(0); } }
        .cm-left { animation: community-marquee-left 60s linear infinite; }
        .cm-right { animation: community-marquee-right 60s linear infinite; }
        /* Reduced motion: the rows hold still and stay fully visible. The global
           contract cannot win here alone because a class selector would out-
           specify its universal kill, so the component carries the guard. */
        @media (prefers-reduced-motion: reduce) {
          .cm-left, .cm-right { animation: none; }
        }
      `}</style>
      {[{ cls: "cm-left mb-5", photos: MARQUEE_TOP }, { cls: "cm-right", photos: MARQUEE_BOTTOM }].map((row) => (
        <div key={row.cls} aria-hidden="true" className="overflow-hidden">
          <div className={`flex w-max ${row.cls}`}>
            {[...row.photos, ...row.photos].map((photo, i) => (
              <div key={row.cls + i} className="mr-6 shrink-0 overflow-hidden rounded-[24px]">
                <LazyImage src={photo.img} alt="" className="community-tile object-cover" />
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="community-motion">
        <button type="button" onClick={() => setPaused(value => !value)} aria-label={paused ? "Play photo movement" : "Pause photo movement"}>
          {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

const sections = [
  ["learners", "Learners"], ["teachers", "Teachers"], ["families", "Families and organizations"],
  ["more", "Available today"], ["faq", "Questions"],
];

const questions = [
  { q: "Can I join a class community today?", a: "Class communities are in development. Creating a Visionary account gives you a personal workspace. Class membership and discussion tools are planned separately." },
  { q: "Who is a class discussion designed for?", a: "The proposed space is for enrolled class members and their assigned teacher. The design would keep a learner’s private questions and personal projects separate from a class discussion." },
  { q: "How would a teacher handle a reported post?", a: "We’re designing a review process for the assigned teacher. For a safety concern today, use the contact details on the Safety page." },
  { q: "Which languages will discussions support?", a: "We’ll publish language availability with the community release. Product updates are the place to check." },
];

function TopicLink({ to, children }) {
  return <QuietLink to={to}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

function WorkspaceLink() {
  const { authChecked, account } = useAuth();
  if (!authChecked) return <span role="status">Checking your account…</span>;
  if (!account) return <Link className={CTA_LAW.inkPill} to="/register">Create a personal account</Link>;
  return account.onboarding_complete
    ? <Link className={CTA_LAW.inkPill} to="/dashboard/home">Open your workspace</Link>
    : <Link className={CTA_LAW.inkPill} to="/onboarding">Continue setup</Link>;
}

export default function CommunityPage() {
  return (
    <div className="page-community min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Community" />
        <section data-section="01-hero" className="community-hero" aria-labelledby="community-title">
          <div className="community-frame">
            <p data-type="label">Visionary communities</p>
            <h1 id="community-title" className="text-[48px]">A shared space <span className="accent-gradient">for your class.</span></h1>
            <p>Class communities are in development. We’re designing a place where classmates could compare ideas and a teacher could guide the conversation.</p>
            <div className="community-actions">
              <Link className={CTA_LAW.inkPill} to="/community#learners">Explore the plan</Link>
              <TopicLink to="/safety">Community safety</TopicLink>
            </div>
          </div>
          <PhotoMarquee />
        </section>
        <nav className="community-nav" aria-label="Community sections"><div className="community-frame">
          {sections.map(([id, title]) => <Link key={id} to={`/community#${id}`}>{title}</Link>)}
        </div></nav>
        <section className="community-chapter" aria-labelledby="community-design">
          <div className="community-frame community-story">
            <div><p data-type="label">Inside the proposed space</p><h2 data-type="section" id="community-design">A conversation around the lesson.</h2></div>
            <div className="community-topics">
              <article id="learners" tabIndex={-1}>
                <h3>For classmates</h3>
                <p>Two people can solve the same problem in different ways. The plan is to give enrolled learners a place to share the steps they choose and ask each other about the difference.</p>
                <TopicLink to="/student">The student experience</TopicLink>
              </article>
              <article id="teachers" tabIndex={-1}>
                <h3>With a teacher</h3>
                <p>A teacher could bring a useful question back to the whole class and review a reported post. These moderation tools are part of the proposed design.</p>
                <TopicLink to="/teacher">The teacher experience</TopicLink>
              </article>
              <article id="families" tabIndex={-1}>
                <h3>For families and organizations</h3>
                <p>A family update and a class conversation serve different purposes. We’re designing separate permissions for parents and institutions. A public account does not grant access to a learner’s discussions or private work.</p>
                <div className="community-links"><TopicLink to="/parent">For parents</TopicLink><TopicLink to="/organization">For organizations</TopicLink></div>
              </article>
            </div>
          </div>
        </section>
        <section id="more" tabIndex={-1} className="community-chapter community-soft" aria-labelledby="community-today">
          <div className="community-frame community-story">
            <div><p data-type="label">Available today</p><h2 data-type="section" id="community-today">Start with your own workspace.</h2></div>
            <div>
              <p>You can create a personal account or return to your learning workspace. When class communities become available, the release details will appear in product updates.</p>
              <div className="community-actions"><WorkspaceLink /><TopicLink to="/updates">Read product updates</TopicLink></div>
              <div className="community-links"><TopicLink to="/how-it-works">How Visionary works</TopicLink><TopicLink to="/help">Account help</TopicLink></div>
            </div>
          </div>
        </section>
        <section id="faq" tabIndex={-1} className="community-chapter" aria-labelledby="community-questions">
          <div className="community-frame community-story">
            <div><h2 data-type="section" id="community-questions">Questions about class spaces.</h2><TopicLink to="/safety">Safety and reporting</TopicLink></div>
            <LandingFAQ faqs={questions} defaultOpen={0} />
          </div>
        </section>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
