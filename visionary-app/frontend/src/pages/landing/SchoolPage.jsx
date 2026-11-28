import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, Search, X } from "lucide-react";
import LandingNav from "@/components/landing/LandingNav";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFooter from "@/components/landing/LandingFooter";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { HELP_TOPICS, findHelpArticles } from "@/data/helpTopics";
import { useAuth } from "@/lib/AuthContext";
import "./help.css";

const shortcuts = [
  { label: "Reset your password", to: "/forgot-password" },
  { label: "Compare plan prices", to: "/pricing" },
  { label: "Check app availability", to: "/download" },
];

function ArticleLink({ article }) {
  const { account, authChecked } = useAuth();
  if (article.to.startsWith("mailto:")) {
    return <a href={article.to} className={CTA_LAW.quietLink}>{article.action} <ChevronIcon className="h-4 w-4" /></a>;
  }
  let { to, action } = article;
  if (authChecked && account && (to === "/register" || to === "/login")) {
    to = account.onboarding_complete ? "/dashboard/home" : "/onboarding";
    action = account.onboarding_complete ? "Open Visionary" : "Continue setup";
  }
  return <Link to={to} className={CTA_LAW.quietLink}>{action} <ChevronIcon className="h-4 w-4" /></Link>;
}

function Answers({ articles }) {
  return (
    <div className="help-answers">
      {articles.map(article => (
        <details key={article.q}>
          <summary>{article.q}<ChevronDown size={18} aria-hidden="true" /></summary>
          <p>{article.a}</p>
          <ArticleLink article={article} />
        </details>
      ))}
    </div>
  );
}

function ContactTeam() {
  return (
    <section className="help-contact" aria-labelledby="help-contact-title">
      <div className="help-frame">
        <h2 id="help-contact-title" data-type="section">Contact the team.</h2>
        <p data-type="editorial-body">Choose an address to open a message in your email app.</p>
        <div className="help-contact-options">
          <div>
            <h3 data-type="feature">Product and account questions</h3>
            <a href="mailto:hello@visionary.org.in" className={CTA_LAW.quietLink}>hello@visionary.org.in</a>
          </div>
          <div>
            <h3 data-type="feature">Safety concerns</h3>
            <a href="mailto:safety@visionary.org.in" className={CTA_LAW.quietLink}>safety@visionary.org.in</a>
          </div>
        </div>
      </div>
    </section>
  );
}

// Keep an in-page search on its own history entry so Back restores the answers.
function rememberSearch(value) {
  if ((window.history.state?.helpSearch || "") === value) return;
  window.history.replaceState({ ...window.history.state, helpSearch: value }, "");
}

export default function SchoolPage() {
  const { search, hash, key } = useLocation();
  const topicId = new URLSearchParams(search).get("topic");
  const topic = HELP_TOPICS.find(item => item.id === topicId);
  const [query, setQuery] = useState(() => window.history.state?.helpSearch || "");
  const input = useRef(null);
  const heading = useRef(null);
  const searching = Boolean(query.trim());
  const results = searching ? findHelpArticles(query) : [];
  const title = searching ? "Search results" : topic?.label || "Browse help topics.";

  useEffect(() => {
    setQuery(window.history.state?.helpSearch || "");
  }, [key]);

  useEffect(() => {
    if (hash === "#help-articles") heading.current?.focus({ preventScroll: true });
  }, [topicId, hash]);

  function clearSearch() {
    rememberSearch("");
    setQuery("");
    input.current?.focus();
  }

  return (
    <div className="page-school help-page min-h-screen bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <Breadcrumb page="Help" />
      <main id="main" tabIndex={-1}>
        <section className="help-intro" aria-labelledby="help-title">
          <div className="help-frame">
            <h1 id="help-title">How can we help?</h1>
            <form role="search" aria-label="Help articles" className="help-search" onSubmit={event => {
              event.preventDefault();
              heading.current?.focus();
              heading.current?.scrollIntoView({ block: "start" });
            }}>
              <Search size={22} aria-hidden="true" />
              <label className="sr-only" htmlFor="help-query">Search help articles</label>
              <input id="help-query" ref={input} type="search" value={query} autoComplete="off"
                placeholder="Search help articles" onBlur={event => rememberSearch(event.currentTarget.value)} onChange={event => setQuery(event.target.value)} />
              {query && <button type="button" aria-label="Clear search" onClick={clearSearch}><X size={18} aria-hidden="true" /></button>}
            </form>
            {!searching && (
              <nav aria-label="Common help tasks" className="help-shortcuts">
                {shortcuts.map(item => <Link key={item.to} to={item.to} className={CTA_LAW.quietLink}>{item.label}<ChevronIcon className="h-4 w-4" /></Link>)}
              </nav>
            )}
          </div>
        </section>
        <section id="help-articles" className="help-directory" aria-labelledby="help-directory-title">
          <div className="help-frame">
            {topic && !searching && <Link to="/help#help-articles" className={CTA_LAW.quietLink}><ChevronIcon className="h-4 w-4 rotate-180" /> All topics</Link>}
            <h2 id="help-directory-title" tabIndex={-1} ref={heading} data-type="section">{title}</h2>
            <div role="status" aria-atomic="true" className="help-count">
              {searching && (results.length ? `${results.length} ${results.length === 1 ? "answer" : "answers"}` : "No matching answers.")}
            </div>
            {searching ? (
              results.length ? <Answers articles={results} /> : (
                <div className="help-empty">
                  <p>Try a shorter phrase, such as “password” or “billing”.</p>
                  <button type="button" className={CTA_LAW.quietLink} onClick={clearSearch}>{topic ? "Return to this topic" : "Browse all topics"} <ChevronIcon className="h-4 w-4" /></button>
                </div>
              )
            ) : topic ? <Answers articles={topic.articles} /> : (
              <ul className="help-topics">
                {HELP_TOPICS.map(item => (
                  <li key={item.id}>
                    <Link to={`/help?topic=${item.id}#help-articles`} aria-labelledby={`help-${item.id}`}>
                      <div><h3 id={`help-${item.id}`} data-type="feature">{item.label}</h3><p>{item.summary}</p></div>
                      <ChevronIcon className="h-5 w-5" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        <ContactTeam />
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
