import { Link } from "react-router-dom";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import Breadcrumb from "@/components/landing/Breadcrumb";
import CinematicHero from "@/components/landing/CinematicHero";
import QuietLink from "@/components/landing/QuietLink";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { fontStack } from "@/components/landing/system/tokens";
import botAvif from "@/assets/brand/visionary-bot.avif";
import botWebp from "@/assets/brand/visionary-bot.webp";
import readerAvif from "@/assets/problem-understanding.avif";
import readerWebp from "@/assets/problem-understanding.webp";
import "./research.css";

const questions = [
  ["Explanations", "When does a second explanation help?", "A diagram, a different example or an explanation in a familiar language might make an idea clearer. Which change helps someone use the idea on their own?"],
  ["Continuity", "Where should the next lesson begin?", "A learner comes back after a week away. Which part of their previous work would help them pick up the thread?"],
  ["Sharing", "What would help someone offer support?", "A teacher might need to see a submitted exercise. A parent might need a short update. How can each see what they need while the learner keeps private questions to themselves?"],
];

const audiences = [
  ["Student", "/student", "Can a learner explain a new example in their own words?"],
  ["Teacher", "/teacher", "What can a piece of classwork tell a teacher about the next lesson?"],
  ["Parent", "/parent", "Which agreed update would make a conversation at home easier?"],
  ["Professional", "/professional", "Can someone apply an idea to a decision at work?"],
  ["Organization", "/organization", "Which group-level patterns would help an institution support learning?"],
];

function ResearchLink({ children, ...target }) {
  return <QuietLink {...target}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

export default function ResearchNewsPage() {
  return (
    <div className="page-research min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Research" />
        <CinematicHero title="One intelligence," accent="every learner."
          image={{ src: botWebp, avifSrcSet: botAvif, alt: "Visionary’s mentor illustration" }} inFlow={60} />
        <section id="origin" tabIndex={-1} className="research-chapter research-ground" aria-labelledby="research-question">
          <div className="research-frame research-opening">
            <div>
              <p data-type="label">Research at Visionary</p>
              <h2 data-type="section" id="research-question">What helps an idea make sense?</h2>
              <p className="research-lead">An explanation can feel clear until you try to use it. We’re exploring how Visionary’s mentor could help people carry an idea from a lesson into their own work.</p>
              <p>These are open questions. Visionary has no published research papers yet.</p>
              <ResearchLink to="/research#latest">Explore the research questions</ResearchLink>
            </div>
            <picture><source type="image/avif" srcSet={readerAvif} /><img src={readerWebp} width="700" height="700" alt="A reader looking closely at an open book" loading="lazy" decoding="async" /></picture>
          </div>
        </section>
        <section id="latest" tabIndex={-1} className="research-chapter" aria-labelledby="research-current">
          <div className="research-frame">
            <h2 data-type="section" id="research-current">Questions guiding the work.</h2>
            <dl className="research-questions">{questions.map(([area, question, detail]) => (
              <div key={area}><dt><span>{area}</span>{question}</dt><dd>{detail}</dd></div>
            ))}</dl>
          </div>
        </section>
        <section id="projects" tabIndex={-1} className="research-chapter research-ink public-section-dark" aria-labelledby="research-example">
          <div className="research-frame research-example">
            <div>
              <p className="research-kicker">An example from learning</p>
              <h2 id="research-example">How would we tell if it helped?</h2>
            </div>
            <div>
              <p>A learner can repeat that one half equals two quarters. Could they draw both fractions, then use the same idea to explain two thirds and four sixths?</p>
              <p>That’s the kind of question we would use to test an explanation. The learner’s reasoning would tell us more than counting one correct answer.</p>
              <ResearchLink to="/how-it-works" dark>How Visionary approaches learning</ResearchLink>
            </div>
          </div>
        </section>
        <section id="areas" tabIndex={-1} className="research-chapter" aria-labelledby="research-roles">
          <div className="research-frame research-audiences">
            <div>
              <h2 data-type="section" id="research-roles">One question looks different in every setting.</h2>
              <p className="research-lead">Explore how these questions shape the Visionary experience for each audience.</p>
            </div>
            <ul>{audiences.map(([name, to, question]) => (
              <li key={to}><ResearchLink to={to}>{name}</ResearchLink><p>{question}</p></li>
            ))}</ul>
          </div>
        </section>
        <figure className="research-quote research-frame">
          <blockquote>“A person should not have to start over every time life asks them to learn something new.”</blockquote>
          <figcaption>Md Shahid Ali · Founder and CEO</figcaption>
        </figure>
        <section id="future" tabIndex={-1} className="research-chapter research-ground" aria-labelledby="research-record">
          <div className="research-frame research-example">
            <h2 data-type="section" id="research-record">The public record.</h2>
            <div>
              <p>When we publish a study, we’ll link the method, contributors, evidence and limitations here. For now, product updates describe the work in progress.</p>
              <div className="research-links"><ResearchLink to="/updates">Read product updates</ResearchLink><ResearchLink href="mailto:research@visionary.org.in?subject=Research%20question">Email the research team</ResearchLink></div>
              <p className="research-related">For questions about learner information, read our <Link to="/privacy">privacy policy</Link> and <Link to="/safety">safety approach</Link>. You can also explore the <Link to="/community">community</Link> or the <Link to="/careers#teams">teams behind Visionary</Link>.</p>
            </div>
          </div>
        </section>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
