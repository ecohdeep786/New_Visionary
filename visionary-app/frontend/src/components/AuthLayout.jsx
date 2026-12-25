import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Check, FilePenLine, KeyRound, Mail, MailSearch, RotateCcw } from "lucide-react";
import VisionaryLogo from "@/components/VisionaryLogo";
import { sessionText } from "@/lib/sessionRecovery";
import "./auth/identity.css";

const symbols = { student: BookOpen, teacher: FilePenLine, mail: Mail, find: MailSearch, key: KeyRound, done: Check, retry: RotateCcw };

export default function AuthLayout({ title, supportingText, accountInfo, footer, children, step = title, agreement = false, artwork = null, symbol = undefined, locale = "en" }) {
  const SymbolIcon = symbols[symbol];
  const text = key => sessionText(locale, key);
  const heading = useRef(null);
  const previousStep = useRef(step);

  useEffect(() => {
    const previous = document.title;
    const next = title.includes("Visionary") ? title : title + " | Visionary";
    document.title = next;
    return () => { if (document.title === next) document.title = previous; };
  }, [title]);

  useEffect(() => {
    if (previousStep.current !== step && document.activeElement === document.body) {
      heading.current?.focus();
    }
    previousStep.current = step;
  }, [step]);

  return (
    <div className="identity-page" data-font-surface="product" lang={locale}>
      <header className="identity-top">
        <div className="identity-frame">
          <Link to="/">
            <span aria-hidden="true"><VisionaryLogo /></span>
            <span className="sr-only">{text("home")}</span>
          </Link>
          <Link to="/help">{text("help")}</Link>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="identity-main" aria-labelledby="identity-title">
        <div className="identity-column">
          <header className="identity-intro">
            {artwork}
            {SymbolIcon && <span className="identity-symbol" data-symbol={symbol} aria-hidden="true">
              <SymbolIcon size={36} strokeWidth={symbol === "done" ? 2.7 : 1.7} />
            </span>}
            <h1 id="identity-title" ref={heading} tabIndex={-1}>{title}</h1>
            {supportingText && <p>{supportingText}</p>}
            {accountInfo && <p className="identity-address">{accountInfo}</p>}
          </header>
          <div className="identity-content">{children}</div>
          {footer && <div className="identity-switch">{footer}</div>}
        </div>
      </main>
      <footer className="identity-bottom">
        <div className="identity-frame">
          {agreement ? <p>By continuing, you agree to our <Link to="/privacy">Privacy Policy</Link> and <Link to="/terms">Terms of Service</Link>.</p>
            : <nav aria-label={text("policies")}><Link to="/privacy">{text("privacy")}</Link><Link to="/terms">{text("terms")}</Link></nav>}
          <Link to="/accessibility">{text("accessibility")}</Link>
        </div>
      </footer>
    </div>
  );
}
