import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import Breadcrumb from "@/components/landing/Breadcrumb";
import QuietLink from "@/components/landing/QuietLink";
import LandingFAQ from "@/components/landing/LandingFAQ";
import SpotIllustration from "@/components/landing/SpotIllustration";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { RESPONSE_TIMES } from "@/data/legalMeta";
import "./partners.css";

const mailbox = "partnerships@visionary.org.in";
const draft = `mailto:${mailbox}?subject=Partnership%20enquiry&body=${encodeURIComponent("Hello Visionary team,\n\nOur organization or area of work:\n\nThe learners we support:\n\nThe learning need we would like to discuss:\n")}`;
const examples = [
  { subject: "loop", title: "A classroom need", copy: "A school might want to understand why a lesson makes sense in class but gets harder during independent practice. Describe the task and where learners get stuck." },
  { subject: "languages", title: "A local language", copy: "A regional expert might notice that a familiar example loses its meaning in translation. Share the language, the idea and an example of what would make it clearer." },
  { subject: "research", title: "A question about evidence", copy: "A college or workplace might want to know whether someone can use a new idea on a project. Describe the work that would show a change in understanding." },
];
const contributors = [
  ["Schools and educators", "Describe the classroom, subject and learning need."],
  ["Colleges, coaching teams and workplaces", "Describe the group you support and what you hope it can do."],
  ["Regional and language experts", "Share the local context or language people rely on."],
  ["Technology teams", "Explain the connection you have in mind and who it would help."],
];
const questions = [
  { q: "Is there a fee to enquire?", a: "You can start a conversation without a programme fee. Any costs for a specific piece of work would need a written agreement before it begins." },
  { q: "Is there a public partner directory?", a: "Visionary has no public partner directory today. Write to the partnerships team if you need support for a school, college or workplace." },
  { q: "Does an enquiry make us a partner?", a: "Sending an email begins a conversation. Both teams would agree on the work, responsibilities and any public acknowledgement in writing." },
  { q: "What information should we share?", a: "Describe the learning need at group level. Keep names, grades, contact lists and individual learner records out of your enquiry." },
];

function TopicLink({ to, children }) {
  return <QuietLink to={to}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

function Examples() {
  const [current, setCurrent] = useState(0);
  const step = (delta) => setCurrent(index => (index + delta + examples.length) % examples.length);
  return (
    <div className="partners-examples" role="region" aria-roledescription="carousel" aria-label="Examples of a partnership enquiry">
      <div className="partners-slides">{examples.map(({ subject, title, copy }, index) => (
        <div key={subject} className="partners-slide" role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${examples.length}`} aria-hidden={current !== index}>
          <div aria-hidden="true"><SpotIllustration subject={subject} className="partners-spot" /></div>
          <div><h3>{title}</h3><p>{copy}</p></div>
        </div>
      ))}</div>
      <div className="partners-controls">
        <button type="button" className="h-11 w-11" aria-label="Previous example" onClick={() => step(-1)}><ChevronLeft aria-hidden="true" size={19} /></button>
        {examples.map(({ title }, index) => <button type="button" key={title} className="h-11 w-11" aria-pressed={current === index} aria-label={`Show ${title.toLowerCase()}`} onClick={() => setCurrent(index)}>
          <span className="h-2" aria-hidden="true" />
        </button>)}
        <button type="button" className="h-11 w-11" aria-label="Next example" onClick={() => step(1)}><ChevronRight aria-hidden="true" size={19} /></button>
      </div>
      <span className="sr-only" role="status">{examples[current].title}, {current + 1} of {examples.length}</span>
    </div>
  );
}

export default function PartnersPage() {
  return (
    <div className="page-partners min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Partners" />
        <section data-section="01-hero" className="partners-frame partners-hero" aria-labelledby="partners-title">
          <div>
            <p data-type="label">Visionary partnerships</p>
            <h1 id="partners-title" className="text-[48px]">Better learning, <span className="accent-gradient">together.</span></h1>
            <p>What would help the people you teach or support? Tell us about one learning need and we can explore whether there’s a fit.</p>
            <div className="partners-actions"><a className={CTA_LAW.inkPill} href={draft}>Open an enquiry email</a><TopicLink to="/partners#what">See example enquiries</TopicLink></div>
            <p className="partners-note">Your email app opens a draft. You choose when to send it.</p>
          </div>
          <div aria-hidden="true"><SpotIllustration subject="collab" className="partners-art" /></div>
        </section>
        <section id="what" tabIndex={-1} className="partners-chapter partners-ground" aria-labelledby="partners-examples">
          <div className="partners-frame"><h2 data-type="section" id="partners-examples">Start with a question.</h2><Examples /></div>
        </section>
        <section id="who" tabIndex={-1} className="partners-chapter" aria-labelledby="partners-people">
          <div className="partners-frame partners-split">
            <div><h2 data-type="section" id="partners-people">Who can get in touch?</h2><TopicLink to="/organization">Visionary for organizations</TopicLink></div>
            <dl className="partners-list">{contributors.map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}</dl>
          </div>
        </section>
        <section id="includes" tabIndex={-1} className="partners-chapter partners-line" aria-labelledby="partners-agreement">
          <div className="partners-frame partners-split">
            <h2 data-type="section" id="partners-agreement">What would we agree together?</h2>
            <div id="depth" tabIndex={-1} className="partners-prose"><h3>Before a pilot</h3><p>If an idea fits, both teams would need to agree on the participants, responsibilities, data permissions, cost and a practical way to evaluate the work.</p>
              <h3>After a pilot</h3><p>The review would guide any decision to continue. Sharing findings publicly or using a partner’s name would need a separate agreement.</p>
              <TopicLink to="/privacy">Read the privacy policy</TopicLink>
            </div>
          </div>
        </section>
        <section id="journey" tabIndex={-1} className="partners-chapter partners-ground" aria-labelledby="partners-write">
          <div className="partners-frame partners-split">
            <h2 data-type="section" id="partners-write">What to put in your first email.</h2>
            <div><p>Tell us who you work with, the problem you see and what a useful outcome would look like. A short note is enough.</p>
              <a className="partners-mail" href={draft}>{mailbox}</a><p className="partners-note">{RESPONSE_TIMES.partners}</p>
            </div>
          </div>
        </section>
        <section id="faq" tabIndex={-1} className="partners-chapter" aria-labelledby="partners-faq">
          <div className="partners-frame partners-split"><h2 data-type="section" id="partners-faq">Partnership questions.</h2><LandingFAQ faqs={questions} defaultOpen={0} multiple showExpandAll /></div>
        </section>
        <section id="support" tabIndex={-1} className="partners-support" aria-labelledby="partners-help">
          <div className="partners-frame"><h2 id="partners-help">Looking for product support?</h2><div className="partners-actions"><TopicLink to="/help">Search Help</TopicLink><TopicLink to="/contact#organization-enquiries">Contact the organization team</TopicLink><TopicLink to="/how-it-works">How Visionary works</TopicLink></div></div>
        </section>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
