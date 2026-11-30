import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import Breadcrumb from "@/components/landing/Breadcrumb";
import QuietLink from "@/components/landing/QuietLink";
import SpotIllustration from "@/components/landing/SpotIllustration";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import "./updates.css";

const topics = {
  product: "Product updates",
  language: "Languages and access",
  research: "Research and learning",
  community: "Community and events",
};

const archive = [
  {
    date: "2026-09", month: "September 2026",
    notes: [
      { topic: "product", title: "Designing the learning loop", copy: "Learn, Ask, Practice and Build are the four parts of the workspace Visionary is developing." },
      { topic: "language", title: "Learning in three languages", copy: "Development focuses on English, Hindi and Bengali. Language support can vary with the learning activity." },
      { topic: "product", title: "What a family can see", copy: "The proposed family summary starts with a learner’s permission to share progress. A parent role alone would never grant access." },
      { topic: "product", title: "Patterns across a class", copy: "The organization team is exploring how a school could spot shared difficulties while protecting individual learners." },
    ],
  },
  {
    date: "2026-08", month: "August 2026",
    notes: [
      { topic: "community", title: "A space for class discussions", copy: "Class discussions and teacher moderation are in development.", to: "/community", link: "Explore the community plans" },
      { topic: "research", title: "How would we know an explanation worked?", copy: "Visionary’s research page sets out its open questions. Formal papers have yet to be published.", to: "/research", link: "Read the research questions" },
    ],
  },
  {
    date: "2026-07", month: "July 2026",
    notes: [
      { topic: "language", title: "Preparing lessons in a familiar language", copy: "The teacher workspace is being designed around classroom materials that teachers can write in their own language." },
      { topic: "product", title: "Where to find safety guidance", copy: "Visionary’s safety page explains its approach to learner protection and how to raise a concern.", to: "/safety", link: "Read the safety guidance" },
    ],
  },
];

function MoreLink({ to, children }) {
  return <QuietLink to={to}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

function DevelopmentNotes({ topic, onTopicChange }) {
  const months = archive.map(month => ({
    ...month, notes: month.notes.filter(note => topic === "all" || note.topic === topic),
  })).filter(month => month.notes.length);
  const count = months.reduce((total, month) => total + month.notes.length, 0);
  return (
    <section className="updates-notes" aria-labelledby="latest">
      <div className="updates-frame">
        <div className="updates-index-head">
          <h2 id="latest" tabIndex={-1}><span id="latest-title">Development notes.</span></h2>
          <label className="updates-filter">Filter by topic
            <select value={topic} onChange={event => onTopicChange(event.target.value)}>
              <option value="all">All topics</option>
              {Object.entries(topics).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        <p className="sr-only" role="status">{count} {count === 1 ? "note" : "notes"} shown for {topics[topic] || "all topics"}.</p>
        {months.map(({ date, month, notes }) => (
          <div className="updates-month" key={date}>
            <h3><time dateTime={date}>{month}</time></h3>
            <ul>{notes.map(note => <li key={note.title}>
              <article>
                <p className="updates-category">{topics[note.topic]}</p>
                <h4 id={note.topic === "research" ? "research-band-title" : undefined} tabIndex={note.topic === "research" ? -1 : undefined}>{note.title}</h4><p>{note.copy}</p>
                {note.to && <MoreLink to={note.to}>{note.link}</MoreLink>}
              </article>
            </li>)}</ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function EmailRequest({ selected, onToggle }) {
  const labels = Object.entries(topics).filter(([key]) => selected.includes(key)).map(([, label]) => label);
  const body = `Hello Visionary,\n\nPlease email me about these topics:\n${labels.map(label => "• " + label).join("\n")}\n\nThank you.`;
  const mail = `mailto:hello@visionary.org.in?subject=${encodeURIComponent("Visionary updates request")}&body=${encodeURIComponent(body)}`;
  return (
    <section className="updates-request" aria-labelledby="signup">
      <div className="updates-frame updates-request-grid">
        <div>
          <h2 id="signup" tabIndex={-1}><span id="signup-title">Request email updates.</span></h2>
          <p>Choose the topics you care about. Your email app will prepare a message to the Visionary team for you to review and send.</p>
          <MoreLink to="/privacy">Read the privacy policy</MoreLink>
        </div>
        <div className="updates-preferences">
          <fieldset>
            <legend>Topics to include</legend>
            {Object.entries(topics).map(([id, label]) => <label key={id}>
              <input type="checkbox" checked={selected.includes(id)} onChange={() => onToggle(id)} />
              <span>{label}</span>
            </label>)}
          </fieldset>
          {selected.length > 0 ? <a href={mail} className={CTA_LAW.inkPill}>Open an email draft</a> :
            <p role="status">Choose at least one topic to prepare a draft.</p>}
          <p className="updates-address">Send to hello@visionary.org.in</p>
        </div>
      </div>
    </section>
  );
}

const defaultView = { topic: "all", selected: ["product", "language"] };

function saveView(view) {
  // React Router owns the remaining history fields. This entry holds only topic choices.
  window.history.replaceState({ ...window.history.state, updatesView: view }, "");
}

export default function UpdatesPage() {
  const { hash, key } = useLocation();
  const [view, setView] = useState(() => window.history.state?.updatesView ?? defaultView);
  const currentView = useRef(view);
  useLayoutEffect(() => {
    const saved = window.history.state?.updatesView ?? currentView.current;
    const revealResearch = hash === "#research-band-title" && !["all", "research"].includes(saved.topic);
    const restored = revealResearch ? { ...saved, topic: "research" } : saved;
    currentView.current = restored;
    setView(restored);
    saveView(restored);
  }, [hash, key]);

  function changeView(change) {
    const next = { ...currentView.current, ...change };
    currentView.current = next;
    setView(next);
    saveView(next);
  }

  function toggleTopic(id) {
    const { selected } = currentView.current;
    changeView({ selected: selected.includes(id) ? selected.filter(topic => topic !== id) : [...selected, id] });
  }

  return (
    <div className="page-updates min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Updates" />
        <section className="updates-frame updates-opening" data-section="01-hero">
          <div>
            <h1 className="text-[48px] font-normal leading-[1.06] tracking-[-0.045em] sm:text-[64px] lg:text-[76px]">What’s <span className="accent-gradient">new</span> at Visionary.</h1>
            <p>Follow the work behind Visionary, from a learner’s first question to the people helping them learn.</p>
            <div className="updates-actions">
              <Link to="#latest" className={CTA_LAW.inkPill}>Browse the notes</Link>
              <MoreLink to="#signup">Request email updates</MoreLink>
            </div>
          </div>
          <div className="updates-feature">
            <div aria-hidden="true"><SpotIllustration subject="loop" className="updates-spot" /></div>
            <p className="updates-category" data-type="label"><time dateTime="2026-09">September 2026</time></p>
            <h2 id="featured-title" tabIndex={-1}>From a question to a project.</h2>
            <p>How could a learner carry one idea through a lesson, a question, a practice task and a project?</p>
            <MoreLink to="/how-it-works">Explore the learning loop</MoreLink>
          </div>
        </section>
        <DevelopmentNotes topic={view.topic} onTopicChange={topic => changeView({ topic })} />
        <EmailRequest selected={view.selected} onToggle={toggleTopic} />
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
