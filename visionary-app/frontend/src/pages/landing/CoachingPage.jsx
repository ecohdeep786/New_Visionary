import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown } from "lucide-react";
import student from "@/assets/audience-portraits/student-lineup.webp";
import teacher from "@/assets/audience-portraits/teacher.webp";
import parent from "@/assets/audience-portraits/parent.webp";
import professional from "@/assets/audience-portraits/professional.webp";
import organization from "@/assets/audience-portraits/organization.webp";
import photo from "@/assets/student-secondary.webp";
import photoAvif from "@/assets/student-secondary.avif";
import LandingNav from "@/components/landing/LandingNav";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFooter from "@/components/landing/LandingFooter";
import { useAuth } from "@/lib/AuthContext";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import "./how-it-works.css";

const AUDIENCES = [
  { path: "/student", name: "Students", portrait: student, idea: "Take a question from class into a project of your own." },
  { path: "/teacher", name: "Teachers", portrait: teacher, idea: "Plan a lesson around a question your class shares." },
  { path: "/parent", name: "Parents", portrait: parent, idea: "Use a shared update to start a conversation at home." },
  { path: "/professional", name: "Professionals", portrait: professional, idea: "Practise a skill on a problem from work." },
  { path: "/organization", name: "Organizations", portrait: organization, idea: "Plan shared practice around a skill your team needs." },
];

function HowHeroSection() {
  return (
    <section className="how-hero" data-section="01-hero" aria-labelledby="how-title">
      <picture className="how-hero-photo">
        <source type="image/avif" srcSet={photoAvif} />
        <img src={photo} width="900" height="514" loading="eager" {...{ fetchpriority: "high" }}
          alt="A learner working out an idea with pencil and paper" />
      </picture>
      <div className="how-frame how-hero-copy">
        <h1 id="how-title" data-type="display">How a question becomes a project.</h1>
        <p>We’re designing Visionary to connect learning with making. See how a question about scale can become a floor plan you can use.</p>
        <a className="how-example-link" href="#learning-loop">Follow the example <ArrowDown size={17} aria-hidden="true" /></a>
      </div>
    </section>
  );
}

const STAGES = [
  { id: "learn", label: "Learn", title: "Start with one wall.",
    copy: "At a scale of 1 to 50, each centimetre on paper stands for 50 centimetres in the room. A wall 3 metres long becomes a line 6 centimetres long.",
    caption: "A 3 m wall drawn as a 6 cm line." },
  { id: "ask", label: "Ask", title: "Why divide by 50?",
    copy: "Three metres is 300 centimetres. Split it into six lengths of 50 centimetres. Each of those lengths needs just one centimetre on your drawing.",
    caption: "Six equal lengths of 50 cm, each represented by 1 cm." },
  { id: "practise", label: "Practise", title: "Draw the next wall.",
    copy: "The room is 2 metres wide. How long should that line be? Divide 200 centimetres by 50 and you get 4 centimetres. Join the four corners to finish the room.",
    caption: "A 6 cm by 4 cm rectangle represents the 3 m by 2 m room." },
  { id: "build", label: "Build", title: "Give the desk a place.",
    copy: "On paper, cut a rectangle 2.4 by 1.2 centimetres for a desk 120 by 60 centimetres. Place it along the long wall. That leaves 1.8 metres of wall free.",
    caption: "The 1.2 m desk fits in the top right corner." },
];

function RoomPlan({ stage }) {
  const fullRoom = stage.id === "practise" || stage.id === "build";
  return (
    <figure className="how-paper" aria-label="Room plan at a scale of 1 to 50">
      <div className="how-paper-key"><span>Room plan</span><span>Scale 1:50</span></div>
      <div className="how-drawing" aria-hidden="true">
        <div className={`how-room${fullRoom ? " is-measured" : ""}`}>
          <span className="how-length">{stage.id === "ask" ? "6 × 50 cm" : "3 m"}</span>
          {stage.id === "ask" && <div className="how-segments">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>}
          {fullRoom && <span className="how-depth">2 m</span>}
          {stage.id === "build" && <span className="how-desk">Desk</span>}
        </div>
      </div>
      <figcaption>{stage.caption}</figcaption>
    </figure>
  );
}

function LearningExample() {
  const [selected, setSelected] = useState(STAGES[0]);
  return (
    <section className="how-example" id="learning-loop" aria-labelledby="example-title" tabIndex={-1}>
      <div className="how-frame">
        <div className="how-introduction">
          <h2 id="example-title" tabIndex={-1} data-type="section">Will the desk fit?</h2>
          <p data-type="editorial-body">Imagine moving a desk into a small room. A scale drawing lets you try the layout on paper first.</p>
        </div>
        <fieldset className="how-stages">
          <legend className="sr-only">Choose a stage of the floor plan example</legend>
          {STAGES.map(stage => (
            <label className="how-stage" key={stage.id}>
              <input className="sr-only" type="radio" name="floor-plan-stage" value={stage.id}
                checked={selected.id === stage.id} onChange={() => setSelected(stage)} aria-controls="floor-plan-example" />
              <span>{stage.label}</span>
            </label>
          ))}
        </fieldset>
        <div id="floor-plan-example" className="how-workbench">
          <RoomPlan stage={selected} />
          <div className="how-instruction" aria-live="polite" aria-atomic="true">
            <h3 data-type="card-chapter">{selected.title}</h3>
            <p data-type="editorial-body">{selected.copy}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function AudiencePaths() {
  return (
    <section className="how-people" aria-labelledby="audiences-title">
      <div className="how-frame">
        <div className="how-introduction">
          <h2 id="audiences-title" data-type="section">Where would you start?</h2>
          <p data-type="editorial-body">The same idea takes a different shape in a classroom, at home or at work. Explore what we’re designing for you.</p>
        </div>
        <ul className="how-audiences">
          {AUDIENCES.map(({ path, name, portrait, idea }) => (
            <li key={path}>
              <Link className="how-audience" to={path}>
                <img src={portrait} alt="" width="224" height="224" loading="lazy" />
                <span className="how-audience-copy">
                  <span className="how-audience-name">{name} <ChevronIcon className="how-chevron" /></span>
                  <span className="how-audience-idea">{idea}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const ACCOUNT_PATHS = {
  visitor: {
    title: "Start with a free account.", action: "Create an account", to: "/register",
    detail: "Adults can set up a profile, choose a role and revisit any learning history saved to their account.",
  },
  setup: {
    title: "Finish setting up your profile.", action: "Continue setup", to: "/onboarding",
    detail: "Choose your role and add the details for your adult profile.",
  },
  member: {
    title: "Your workspace today.", action: "Open Visionary", to: "/dashboard/home",
    detail: "Open your profile or revisit any learning history saved to your account.",
  },
};

function AccountSection() {
  const { account, authChecked } = useAuth();
  let path = ACCOUNT_PATHS.visitor;
  if (authChecked && account) {
    path = account.onboarding_complete ? ACCOUNT_PATHS.member : ACCOUNT_PATHS.setup;
  }
  return (
    <section className="how-account" id="signup" aria-labelledby="space">
      <div className="how-frame">
        <h2 id="space" data-type="section">{path.title}</h2>
        <p id="onboarding" data-type="editorial-body">
          {path.detail} Guided lessons and project tools are in development.
        </p>
        <div className="how-account-actions" id="connected">
          <Link to={path.to} className={CTA_LAW.inkPill}>{path.action}</Link>
          <Link to="/pricing" className={CTA_LAW.quietLink}>See pricing <ChevronIcon className="h-4 w-4" /></Link>
        </div>
      </div>
    </section>
  );
}

export default function CoachingPage() {
  return (
    <div className="how-page page-how-it-works min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <Breadcrumb page="How it works" />
      <main id="main" tabIndex={-1}>
        <HowHeroSection />
        <LearningExample />
        <AudiencePaths />
        <AccountSection />
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
