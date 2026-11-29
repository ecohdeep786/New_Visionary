import { Link } from "react-router-dom";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFAQ from "@/components/landing/LandingFAQ";
import QuietLink from "@/components/landing/QuietLink";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { GRIEVANCE_OFFICER, RESPONSE_TIMES } from "@/data/legalMeta";
import { fontStack } from "@/components/landing/system/tokens";
import "./contact.css";

const teams = [
  { title: "Product and account help", detail: "Tell us which step you tried and what happened.", email: "hello@visionary.org.in", subject: "General question" },
  { id: "organization-enquiries", title: "Schools and organizations", detail: "Tell the partnerships team about your institution and the learning needs you’d like to discuss.", email: "partnerships@visionary.org.in", subject: "Organization enquiry" },
  { title: "Safety concerns", detail: "Describe the concern and where you encountered it. Leave sensitive learner details out of the first message.", email: "safety@visionary.org.in", subject: "Safety or privacy concern" },
  { title: "Press and media", detail: "Include your publication, the topic and any deadline.", email: "press@visionary.org.in", subject: "Press enquiry" },
  { title: "Research", detail: "Write about a learning question or ask about the work described on our Research page.", email: "research@visionary.org.in", subject: "Research enquiry" },
  { title: "Careers", detail: "For a general introduction, share the area of work that interests you.", email: "careers@visionary.org.in", subject: "Careers introduction" },
];

const audiences = [
  ["Student", "/student"], ["Teacher", "/teacher"], ["Parent", "/parent"],
  ["Professional", "/professional"], ["Organization", "/organization"],
];

const questions = [
  { q: "What should I include in an email?", a: "Describe the question in your own words. For a product issue, name the page and the step you were trying to complete. Keep passwords, payment information and private learner records out of your message." },
  { q: "When should I expect a reply?", a: [RESPONSE_TIMES.general, RESPONSE_TIMES.partners, RESPONSE_TIMES.safety].join(" ") },
  { q: "What if an email app doesn’t open?", a: "Copy the team’s address into a new message in your usual email service. Review the recipient and contents before sending." },
];

function TopicLink({ to, children }) {
  return <QuietLink to={to}>{children}<ChevronIcon className="h-4 w-4 shrink-0" aria-hidden="true" /></QuietLink>;
}

function EmailLink({ email, subject }) {
  return <a className="contact-email" href={`mailto:${email}?subject=${encodeURIComponent(subject)}`}>{email}</a>;
}

export default function ContactPage() {
  return (
    <div className="page-contact min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <main id="main" tabIndex={-1}>
        <Breadcrumb page="Contact" />
        <section data-section="01-hero" className="contact-frame contact-hero" aria-labelledby="contact-title">
          <h1 id="contact-title" className="text-[48px]">Contact <span className="accent-gradient">Visionary.</span></h1>
          <p>Choose the team for your question. Each email address opens a draft in your email app for you to review and send.</p>
          <div className="contact-links"><TopicLink to="/help">Search the Help center</TopicLink><TopicLink to="/contact#grievance">Formal privacy grievances</TopicLink></div>
        </section>
        <section id="routes" tabIndex={-1} className="contact-frame contact-directory" aria-labelledby="contact-teams">
          <h2 data-type="section" id="contact-teams">Team email addresses.</h2>
          <div className="contact-teams">{teams.map(({ id, title, detail, email, subject }) => (
            <article key={email} id={id} tabIndex={id ? -1 : undefined}>
              <h3>{title}</h3><p>{detail}</p><EmailLink email={email} subject={subject} />
            </article>
          ))}</div>
        </section>
        <section id="grievance" tabIndex={-1} className="contact-chapter contact-soft" aria-labelledby="contact-grievance">
          <div className="contact-frame contact-split">
            <div><p data-type="label">Privacy grievances</p><h2 data-type="section" id="contact-grievance">Contact the Grievance Officer.</h2>
              <TopicLink to="/privacy">Read the privacy policy</TopicLink>
            </div>
            <div className="contact-officer">
              <h3>{GRIEVANCE_OFFICER.name}</h3><p>{GRIEVANCE_OFFICER.role}</p>
              <EmailLink email={GRIEVANCE_OFFICER.email} subject="Privacy grievance" />
              <p>{GRIEVANCE_OFFICER.response}</p>
            </div>
          </div>
        </section>
        <section id="resources" tabIndex={-1} className="contact-chapter" aria-labelledby="contact-guides">
          <div className="contact-frame contact-split">
            <h2 data-type="section" id="contact-guides">Find an answer on Visionary.</h2>
            <div>
              <p>For setup or access questions, <Link to="/help">search Help</Link>. To understand the learning experience, choose the page for your role.</p>
              <ul className="contact-roles">{audiences.map(([name,to]) => <li key={to}><TopicLink to={to}>{name}</TopicLink></li>)}</ul>
              <p>Read about <Link to="/community">class community plans</Link>, <Link to="/partners">institutional partnerships</Link>, <Link to="/careers">working at Visionary</Link>, or <Link to="/research">our research</Link>.</p>
              <div className="contact-links"><TopicLink to="/safety">Safety</TopicLink><TopicLink to="/security">Security</TopicLink><TopicLink to="/updates">Product updates</TopicLink></div>
            </div>
          </div>
        </section>
        <section id="faq" tabIndex={-1} className="contact-chapter contact-soft" aria-labelledby="contact-email-help">
          <div className="contact-frame contact-split"><h2 data-type="section" id="contact-email-help">Before you send.</h2><LandingFAQ faqs={questions} defaultOpen={0} multiple showExpandAll /></div>
        </section>
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
