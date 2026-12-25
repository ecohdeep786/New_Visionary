import { useCurrentLink } from '@/hooks/useCurrentLink';
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import portraitAvif from "@/assets/pro-face-main-1600w.avif";
import portraitWebp from "@/assets/pro-face-main-1600w.webp";
import learnerAvif from "@/assets/student-competitive.avif";
import learnerWebp from "@/assets/student-competitive.webp";
import "./careers.css";

const mailbox = "careers@visionary.org.in";
const sections = [
  ["overview", "Overview"], ["why", "Why Visionary"], ["teams", "Teams"],
  ["hiring", "Introductions"], ["roles", "Open roles"], ["contact", "Contact"],
];
const teams = [
  ["Engineering", "Build the systems that make learning tools work."],
  ["Product and strategy", "Decide which learner problems the product should solve first."],
  ["Design", "Make each explanation, choice and next step easier to use."],
  ["Learning and evaluation", "Examine how people understand an idea and how to test an explanation."],
  ["Teaching and curriculum", "Bring classroom experience and subject knowledge to the product."],
  ["Company operations", "Coordinate the practical work of building an education product."],
];

function introductionDraft(area) {
  const subject = area ? `Introduction — ${area}` : "General introduction — Visionary";
  const interest = area ? `I am interested in ${area}.` : "I would like to introduce myself.";
  const body = `Hello Visionary team,\n\n${interest}\n\nA little about my work:\n\nAn example I would like to share:\n\nPreferred reply address (if different): `;
  return `mailto:${mailbox}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function PageNavigation() {
  const [active, setActive] = useState("overview");
  const row = useCurrentLink(active);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
    }, { rootMargin: "-20% 0px -60% 0px" });
    sections.forEach(([id]) => observer.observe(document.getElementById(id)));
    return () => observer.disconnect();
  }, []);
  return (
    <nav aria-label="Careers sections" className="careers-navigation">
      <div ref={row} className="careers-frame">{sections.map(([id,label]) => (
        <Link key={id} to={`/careers#${id}`} aria-current={active === id ? "location" : undefined}>{label}</Link>
      ))}</div>
    </nav>
  );
}

function CareerIntroduction() {
  const [area, setArea] = useState("");
  return (
    <section id="roles" tabIndex={-1} className="careers-band careers-soft" aria-labelledby="career-vacancies">
      <div className="careers-frame careers-split">
        <div>
          <p data-type="label">Open roles</p>
          <h2 data-type="section" id="career-vacancies">No public roles listed right now.</h2>
          <p className="careers-lead">You can still introduce yourself. Choose an area and prepare a draft for the careers team.</p>
        </div>
        <div className="careers-draft">
          <label htmlFor="career-interest">Area of interest</label>
          <select id="career-interest" value={area} onChange={event => setArea(event.target.value)}>
            <option value="">General introduction</option>
            {teams.map(([name]) => <option key={name}>{name}</option>)}
            <option>Something else</option>
          </select>
          <p id="career-draft-help">Your email app opens a draft addressed to {mailbox}. Add a short introduction and send it when you’re ready.</p>
          <a className={CTA_LAW.inkPill} href={introductionDraft(area)} aria-describedby="career-draft-help">Open email draft</a>
        </div>
      </div>
    </section>
  );
}

export default function CareersPage() {
  return (
    <div className="page-careers careers-page" style={{ fontFamily:fontStack }}>
      <LandingNav />
      <PageNavigation />
      <main id="main" tabIndex={-1}>
        <section id="overview" tabIndex={-1} aria-labelledby="career-title">
          <div className="careers-frame careers-hero">
            <div>
              <p data-type="label">Careers at Visionary</p>
              <h1 id="career-title" data-hero-law="careers">Build the <span className="accent-gradient">future of learning.</span></h1>
              <p className="careers-lead">There are no public vacancies today. Explore the work behind Visionary or introduce yourself to the team by email.</p>
              <div className="careers-actions">
                <Link className={CTA_LAW.inkPill} to="/careers#teams">Explore the teams</Link>
                <Link className={CTA_LAW.quietLink} to="/careers#roles">Prepare an introduction <ChevronIcon className="h-4 w-4" /></Link>
              </div>
            </div>
            <picture><source srcSet={portraitAvif} type="image/avif" /><img src={portraitWebp} alt="" width="1600" height="1600" {...{ fetchpriority: "high" }} /></picture>
          </div>
        </section>
        <section id="why" tabIndex={-1} className="careers-band careers-soft" aria-labelledby="career-why">
          <div className="careers-frame careers-story">
            <picture><source srcSet={learnerAvif} type="image/avif" /><img src={learnerWebp} loading="lazy" decoding="async" alt="A learner working through a question on paper" /></picture>
            <div>
              <h2 data-type="section" id="career-why">Start with a learner’s question.</h2>
              <p className="careers-lead">An explanation can make sense in class and slip away when it is time to use it. Our small team is building Visionary to help people carry that understanding into their next lesson or project.</p>
              <Link to="/about#mission" className={CTA_LAW.quietLink}>Read our mission <ChevronIcon className="h-4 w-4" /></Link>
            </div>
          </div>
        </section>
        <section id="teams" tabIndex={-1} className="careers-band" aria-labelledby="career-teams">
          <div className="careers-frame">
            <h2 data-type="section" id="career-teams">The teams behind Visionary.</h2>
            <p className="careers-lead">Six areas shape the product. Choose one to prepare an email about the work that interests you.</p>
            <ul className="careers-teams">{teams.map(([name,description]) => (
              <li key={name}>
                <a href={introductionDraft(name)}>
                  <div><h3>{name}</h3><p>{description}</p></div><ChevronIcon className="h-4 w-4" />
                </a>
              </li>
            ))}</ul>
          </div>
        </section>
        <section id="hiring" tabIndex={-1} className="careers-band careers-line" aria-labelledby="career-intro">
          <div className="careers-frame careers-split">
            <h2 data-type="section" id="career-intro">What to share with us.</h2>
            <div className="careers-prose">
              <p>Tell us which learning problem you’d like to work on. Include an example of something you’ve taught, designed, built or organized, and explain your part in it.</p>
              <p>When a vacancy is published, its listing will describe the role and how to apply. General introductions are welcome in the meantime.</p>
              <a className={CTA_LAW.quietLink} href={`mailto:${mailbox}?subject=Hiring%20process%20question`}>Ask a hiring question <ChevronIcon className="h-4 w-4" /></a>
            </div>
          </div>
        </section>
        <CareerIntroduction />
        <section id="contact" tabIndex={-1} className="careers-band" aria-labelledby="career-contact">
          <div className="careers-frame careers-split">
            <h2 data-type="section" id="career-contact">Talk to the careers team.</h2>
            <div className="careers-prose">
              <p>For an accessible format or an adjustment to a hiring conversation, write to <a href={`mailto:${mailbox}?subject=Accessibility%20request%20%28Careers%29`}>{mailbox}</a>. Describe the adjustment you need. Please leave medical records and other sensitive information out of your message.</p>
              <div className="careers-actions">
                <Link className={CTA_LAW.quietLink} to="/accessibility">Product accessibility <ChevronIcon className="h-4 w-4" /></Link>
                <Link className={CTA_LAW.quietLink} to="/about#team">About the team <ChevronIcon className="h-4 w-4" /></Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
