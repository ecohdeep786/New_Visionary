import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AuthAwareLink from "@/components/landing/AuthAwareLink";
import { ArrowRight } from "lucide-react";
import LandingFooter from "@/components/landing/LandingFooter";
import LandingNav from "@/components/landing/LandingNav";
import { useAuth } from "@/lib/AuthContext";
import AboutUsHero from "@/components/landing/AboutUsHero";
import SpotIllustration from "@/components/landing/SpotIllustration";
import heroBotWebp from "@/assets/brand/visionary-bot.webp";
import heroBotAvif from "@/assets/brand/visionary-bot.avif";
import LazyImage from "@/components/landing/LazyImage";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import imgStagePrimary from "@/assets/student-primary.webp";
import imgStageSecondary from "@/assets/student-secondary.webp";
import imgStageCompetitive from "@/assets/student-competitive.webp";
import imgStageHigher from "@/assets/student-higher.webp";
import { fontStack } from "@/components/landing/system/tokens";
import "./about.css";

/* ═══ Tokens — the shared premium dialect (#1d1d1f ink, #0066cc/#0066cc
   accents, #f5f5f7 fields under borderless white cards, pill buttons). ═══ */

const ROLES = [
  { to: "/student", label: "Students", line: "Make sense of a difficult idea." },
  { to: "/teacher", label: "Teachers", line: "Find another way to explain a lesson." },
  { to: "/parent", label: "Parents", line: "Support learning at home." },
  { to: "/professional", label: "Professionals", line: "Put a skill to work." },
  { to: "/organization", label: "Organizations", line: "Bring learning to a school or team." },
];

/* The difference we want to make — quiet white cards on the grey field:
   accent label, big illustration, problem headline, and the building-toward
   answer. */
const IMPACT = [
  { problem: "A missed idea can follow someone for years.", answer: "Give each person a way to revisit what they missed, ask in their own words, and keep moving with more confidence.", subject: "ask" },
  { problem: "The people helping them see different pieces.", answer: "Make learning easier to understand for educators and families, so their support can meet the person where they are.", subject: "community" },
  { problem: "A new direction can feel like starting from zero.", answer: "Help people connect what they already know to the skills, decisions, and opportunities in front of them.", subject: "briefcase" },
];

/* A life in motion — photo cards: real photography of the stages, white
   cards, label + title below the photo. */
const LIFE_STAGES = [
  { number: "01", title: "Find a way in", copy: "An early question becomes something a person can understand.", photo: imgStagePrimary, alt: "A young learner taking a first step into a new idea" },
  { number: "02", title: "Grow with support", copy: "Teachers, families, and mentors help progress take shape.", photo: imgStageSecondary, alt: "A student growing through school years with support" },
  { number: "03", title: "Choose what comes next", copy: "Learning becomes a skill, a project, or a new direction.", photo: imgStageCompetitive, alt: "A student preparing for the choices ahead" },
  { number: "04", title: "Keep growing", copy: "Experience continues through work, change, and helping others.", photo: imgStageHigher, alt: "A learner carrying understanding into what comes next" },
];

const EXPLORE = [
  { to: "/careers#teams", label: "Explore our teams", copy: "The work in teaching, design, engineering and operations." },
  { to: "/research", label: "Read our research", copy: "The learning questions that guide the product." },
  { to: "/safety", label: "Read about safety", copy: "Our approach to safer use and how to report a concern." },
  { to: "/updates", label: "Get product updates", copy: "Where to find news from Visionary." },
];

function useReveal() {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") { setVisible(true); return undefined; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "0px 0px -8% 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

function Reveal({ children, className = "" }) {
  const { ref, visible } = useReveal();
  return <div ref={ref} className={`${className} transition duration-700 ease-apple motion-reduce:transform-none motion-reduce:transition-none ${visible ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}>{children}</div>;
}

function Eyebrow({ children }) {
  return <p className="apple-eyebrow text-[#6e6e73]">{children}</p>;
}

function MissionSection() {
  return <section id="mission" tabIndex={-1} aria-labelledby="about-mission-title" data-section="02-mission" className="scroll-mt-28 px-6 sm:px-8 lg:px-10">
    <Reveal className="mx-auto max-w-[1240px]">
      <Eyebrow>Why Visionary exists</Eyebrow>
      <div className="mt-5 grid gap-9 lg:grid-cols-[1.15fr_0.85fr] lg:items-end lg:gap-20">
        <h2 id="about-mission-title" className="max-w-[760px] text-[40px] font-normal leading-[1.07] tracking-[-0.045em] text-[#1d1d1f] sm:text-[52px] lg:text-[64px]">Understanding should open the next door.</h2>
        <p className="max-w-[480px] pb-1 text-[17px] leading-[1.65] text-[#6e6e73]">A learner can work out a fraction on paper and still hesitate when a recipe calls for half a cup. We want what someone learns in one setting to help them in the next.</p>
      </div>
      <div className="about-mission-panel relative mt-14 grid gap-3 overflow-hidden rounded-[30px] bg-[#f5f5f7] p-4 sm:p-6 md:grid-cols-[1.1fr_0.9fr] lg:p-10">
        <div className="about-mission-quote flex min-h-[320px] flex-col rounded-[20px] bg-white p-8 sm:p-10 lg:p-14">
          <p className="apple-eyebrow text-[#6e6e73]">Our mission</p>
          <span aria-hidden="true" className="mt-8 select-none text-[88px] font-medium leading-[0.55] text-[#0066cc]">"</span>
          <p className="max-w-[760px] text-[clamp(28px,2.78vw,40px)] font-normal text-[#1d1d1f]">
            Build AI intelligence for anyone, anywhere, from student to organization, in India’s native languages.
          </p>
          <p className="mt-10 text-[14px] text-[#1d1d1f]">Visionary · the mission we build toward</p>
        </div>
        {/* the mark — the Visionary bot (the same founder-approved bare bot
            the front door’s One-intelligence promo band carries), hosted in
            the mission card at the illustration slot’s exact dimensions. */}
        <div className="flex min-h-[260px] items-center justify-center rounded-[20px] bg-white p-8 pb-20 sm:pb-24"><picture><source type="image/avif" srcSet={heroBotAvif} /><img src={heroBotWebp} alt="One intelligence across every learner" loading="lazy" decoding="async" draggable="false" className="pointer-events-none h-56 w-56 select-none object-contain sm:h-72 sm:w-72" /></picture></div>
        {/* google.com card curve — the field’s cutout sweeps into the
            bottom-right of the illustration card and the action pill
            floats in it with breathing room */}
        <div aria-hidden="true" className="absolute bottom-0 right-0 h-[72px] w-[240px] rounded-tl-[28px] bg-white" />
        <Link to="/how-it-works" className="absolute bottom-3 right-3 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#1d1d1f] px-[21px] font-medium leading-[1.176] tracking-[-0.011em] text-[17px] text-white transition-all duration-200 hover:scale-[1.01] hover:bg-[#272729] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc] focus-visible:ring-offset-2">See how it works<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
      </div>
    </Reveal>
  </section>;
}

function ImpactSection() {
  return <section data-section="04-impact" className="px-6 sm:px-8 lg:px-10">
    <Reveal className="mx-auto max-w-[1240px]">
      <Eyebrow>The difference we want to make</Eyebrow>
      <div className="mt-5 grid gap-9 lg:grid-cols-[1.15fr_0.85fr] lg:items-end lg:gap-20">
        <h2 className="max-w-[790px] text-[36px] font-normal leading-[1.12] tracking-[-0.035em] text-[#1d1d1f] sm:text-[48px]">AI can make the next step clearer.</h2>
      </div>
      <div className="mt-12 rounded-[30px] bg-[#f5f5f7] p-4 sm:p-6 lg:p-10">
        <div className="grid gap-3 lg:grid-cols-3">
          {IMPACT.map((item) => <article key={item.subject} className="about-challenge rounded-[20px] bg-white p-6 sm:p-8">
            <SpotIllustration subject={item.subject} className="about-challenge-icon" />
            <h3 className="max-w-[360px] text-[25px] font-normal leading-[1.2] tracking-[-0.02em] text-[#1d1d1f]">{item.problem}</h3>
            <p className="mt-3 text-[16px] leading-[1.55] text-[#6e6e73]">{item.answer}</p>
          </article>)}
        </div>
      </div>
    </Reveal>
  </section>;
}

function RolesSection() {
  return (
    <section data-section="05-roles" className="about-rail" aria-labelledby="about-roles-title">
      <div className="about-directory">
        <div>
          <h2 id="about-roles-title" data-type="section">Different people, one connected journey.</h2>
          <p className="about-intro">Choose the page for the role you have today.</p>
        </div>
        <ul className="about-links">
          {ROLES.map(role => (
            <li key={role.to}>
              <Link to={role.to}>
                <span><strong>{role.label}</strong><span>{role.line}</span></span>
                <ChevronIcon aria-hidden="true" className="h-4 w-4" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function LifeJourneySection() {
  return <section data-section="03-journey" className="px-6 sm:px-8 lg:px-10">
    <Reveal className="mx-auto max-w-[1240px]">
      <Eyebrow>A life in motion</Eyebrow>
      <div className="mt-5 grid gap-9 lg:grid-cols-[1.15fr_0.85fr] lg:items-end lg:gap-20">
        <h2 className="max-w-[780px] text-[36px] font-normal leading-[1.12] tracking-[-0.035em] text-[#1d1d1f] sm:text-[48px]">One journey, many beginnings.</h2>
        <p className="max-w-[470px] pb-1 text-[17px] leading-[1.65] text-[#6e6e73]">A first lesson, a new skill and a change in direction each call for a different kind of support.</p>
      </div>
      <ol className="about-stages mt-14 grid gap-3 rounded-[30px] bg-[#f5f5f7] p-4 sm:p-6 md:grid-cols-2 lg:grid-cols-4 lg:p-10">
        {LIFE_STAGES.map((stage) => <li key={stage.number} className="flex flex-col overflow-hidden rounded-[20px] bg-white">
          <LazyImage src={stage.photo} alt={stage.alt} className="aspect-[4/3] w-full object-cover" />
          <div className="flex flex-1 flex-col p-6">
            <h3 className="text-[22px] font-normal leading-[1.18] tracking-[-0.02em] text-[#1d1d1f]">{stage.title}</h3>
            <p className="mt-2 text-[14px] leading-[1.6] text-[#6e6e73]">{stage.copy}</p>
          </div>
        </li>)}
      </ol>
    </Reveal>
  </section>;
}

function TeamSection() {
  return (
    <section id="team" tabIndex={-1} data-section="06-explore" className="about-team" aria-labelledby="about-team-title">
      <div className="about-rail about-directory">
        <div>
          <h2 id="about-team-title" data-type="section">The team behind Visionary.</h2>
          <p className="about-intro">We’re a small team working across teaching, curriculum, design and engineering. Our shared question is how to help someone turn confusion into understanding.</p>
        </div>
        <ul className="about-links">
          {EXPLORE.map(item => (
            <li key={item.to}>
              <Link to={item.to}>
                <span><strong>{item.label}</strong><span>{item.copy}</span></span>
                <ChevronIcon aria-hidden="true" className="h-4 w-4" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function FinalCta() {
  const { account } = useAuth();
  const setupComplete = account?.onboarding_complete;
  return <section data-section="07-cta" className="relative rounded-t-[32px] bg-[#f5f5f7] px-6 text-center sm:px-8 lg:px-10"><Reveal className="mx-auto max-w-[840px]"><Eyebrow>Start where you are</Eyebrow><h2 className="mt-5 text-[40px] font-normal leading-[1.08] tracking-[-0.04em] text-[#1d1d1f] sm:text-[56px]">There is a place for you in Visionary.</h2><div className="mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row"><AuthAwareLink to="/register" signedInTo={setupComplete ? "/dashboard/home" : "/onboarding"} signedInLabel={setupComplete ? "Open Visionary" : "Continue setup"} className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-full bg-[#1d1d1f] px-[21px] font-medium leading-[1.176] tracking-[-0.011em] text-[17px] text-white transition-all duration-200 hover:scale-[1.01] hover:bg-[#272729] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc] focus-visible:ring-offset-2 max-[390px]:w-full max-[390px]:max-w-[320px]">Get started</AuthAwareLink><Link to="/contact" className="inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap px-4 text-[17px] font-normal tracking-[-0.011em] text-[#0066cc] transition-colors duration-200 hover:text-[#0066cc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066cc] focus-visible:ring-offset-2 max-[390px]:w-full max-[390px]:max-w-[320px]">Contact Visionary<ChevronIcon className="h-4 w-4" /></Link></div><p className="mt-8 text-center font-normal tracking-[0] text-[14px] leading-[1.5] text-[#6e6e73]">Adults can create a free account and open Visionary in a browser.</p></Reveal></section>;
}

export default function AboutUsPage() {
  return <div className="page-about min-h-screen bg-white" style={{ fontFamily: fontStack }}><LandingNav /><main id="main" tabIndex={-1}><AboutUsHero /><MissionSection /><LifeJourneySection /><ImpactSection /><RolesSection /><TeamSection /><FinalCta /></main><LandingFooter variant="quiet" /></div>;
}
