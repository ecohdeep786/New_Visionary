import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const getHashId = (hash) => {
  const rawId = hash.slice(1);

  try {
    return decodeURIComponent(rawId);
  } catch {
    return rawId;
  }
};

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const focusTargets = {
  "/dashboard/cohorts": { "#cohort-editor-title": "cohort-editor-title" },
  "/dashboard/curriculum": { "#assign-curriculum-title": "assign-curriculum-title" },
  "/dashboard/subscription": { "#plan-seats": "seat-heading", "#plan-pending-seats": "pending-seat-title" },
  "/": { "#audiences": "audiences", "#intelligence": "intelligence", "#lesson-example": "intelligence" },
  "/about": { "#mission": "mission", "#team": "team" },
  "/careers": Object.fromEntries(["overview", "why", "teams", "hiring", "roles", "contact"].map(id => [`#${id}`, id])),
  "/research": Object.fromEntries(["origin", "latest", "projects", "areas", "future"].map(id => [`#${id}`, id])),
  "/community": Object.fromEntries(["learners", "teachers", "families", "more", "faq"].map(id => [`#${id}`, id])),
  "/updates": { "#latest": "latest", "#latest-title": "latest", "#signup": "signup", "#signup-title": "signup", "#featured-title": "featured-title", "#research-band-title": "research-band-title" },
  "/referral": { "#share": "share", "#share-title": "share", "#point-title": "share", "#how": "how", "#how-title": "how", "#faq": "faq", "#faq-title": "faq", "#honest-title": "faq", "#closing-title": "closing-title" },
  "/safety": { "#reporting": "reporting", "#reporting-title": "reporting", "#share": "share", "#protections": "protections", "#protections-title": "protections", "#statement-title": "protections", "#family": "family", "#family-title": "family", "#closing-title": "closing-title" },
  "/how-it-works": { "#example-title": "example-title" },
  "/accessibility": { ...Object.fromEntries(["ways", "vision", "motor", "voice", "language", "sync", "resources"].flatMap(id => [[`#${id}`, `${id}-title`], [`#${id}-title`, `${id}-title`]])), "#feedback": "closing-title", "#closing-title": "closing-title", "#commitment-title": "commitment-title" },
  "/cookies": Object.fromEntries(["preferences", "what-cookies-are", "types", "principles", "managing", "contact", "key-terms-title", "cookies-summary-title"].map(id => [`#${id}`, id])),
  "/terms": Object.fromEntries(["who-can-use", "what-you-can-do", "what-you-cannot-do", "what-we-provide", "your-content", "your-account", "plans-payments", "changes", "restriction", "responsibility", "disputes", "contact", "terms-summary-title", "key-terms-title"].map(id => [`#${id}`, id])),
  "/security": Object.fromEntries(["security-summary-title", "sync-devices", "your-control", "your-information", "protected-in-transit", "protected-when-stored", "access-controlled", "security-over-time", "commitments", "report-security", "contact", "key-terms-title"].map(id => [`#${id}`, id])),
  "/privacy": Object.fromEntries(["what-we-collect", "purpose", "sharing", "your-controls", "security", "data-requests", "retention", "younger-learners", "explainers", "grievance-officer", "privacy-summary-title", "key-terms-title"].map(id => [`#${id}`, id])),
  "/partners": Object.fromEntries(["what", "who", "includes", "depth", "journey", "support", "faq"].map(id => [`#${id}`, id])),
  "/contact": Object.fromEntries(["organization-enquiries", "routes", "grievance", "resources", "faq"].map(id => [`#${id}`, id])),
};

export default function ScrollToTop() {
  const { pathname, hash, key } = useLocation();
  const navigationType = useNavigationType();
  /* F-09-D1: the browser's native anchor scroll on a direct URL load runs
   * against the pre-hydration layout; fonts and images then grow the page
   * above the target, leaving it above the viewport (measured: /download#platforms
   * landed at -110px and never corrected, while a post-settle scrollIntoView
   * landed correctly). Re-land the hash target once after the first content
   * paint, honoring the user's motion preference. */
  const pendingHashLanding = useRef(Boolean(hash));

  useEffect(() => {
    const focusId = focusTargets[pathname]?.[hash];
    if (focusId) {
      pendingHashLanding.current = false;
      let observer;
      let timer;
      let frame;
      let cancelled = false;
      const cancel = () => {
        cancelled = true;
        window.clearTimeout(timer);
        window.cancelAnimationFrame(frame);
      };
      const focusSection = (restore = navigationType === "POP") => {
        const section = document.getElementById(focusId);
        if (!section || !section.getClientRects().length) return false;
        section.focus({ preventScroll: true });
        section.scrollIntoView({ block: "start", behavior: restore || prefersReducedMotion() ? "instant" : "smooth" });
        const policyBar = document.querySelector("[data-policy-local-nav]");
        if (restore || (policyBar && prefersReducedMotion()) || (pathname === "/how-it-works" && focusId === "example-title")) {
          // History restoration and lazy route layout can both move a focused heading.
          document.fonts.ready.then(() => {
            if (cancelled) return;
            timer = window.setTimeout(() => {
              const top = section.getBoundingClientRect().top;
              const visibleTop = policyBar?.getBoundingClientRect().bottom ?? 0;
              if (document.activeElement === section && (top < visibleTop - 1 || top >= innerHeight)) {
                section.scrollIntoView({ block: "start", behavior: "instant" });
              }
            }, 350);
          });
        }
        return true;
      };
      // Back can cancel a lazy route transition before React commits the destination.
      // The original heading is still mounted, so the location effect may not rerun.
      const onHistoryReturn = () => {
        if (window.location.pathname === pathname && window.location.hash === hash) {
          frame = window.requestAnimationFrame(() => focusSection(true));
        }
      };
      window.addEventListener("popstate", onHistoryReturn);
      const interrupts = ["pointerdown", "wheel", "keydown"];
      interrupts.forEach(event => window.addEventListener(event, cancel, { passive: true, once: true }));
      if (!focusSection()) {
        observer = new MutationObserver(() => {
          if (focusSection()) observer.disconnect();
        });
        observer.observe(document.getElementById("root"), { childList: true, subtree: true, attributeFilter: ["hidden", "style"] });
      }
      return () => {
        cancel();
        observer?.disconnect();
        window.removeEventListener("popstate", onHistoryReturn);
        interrupts.forEach(event => window.removeEventListener(event, cancel));
      };
    }
    if (pendingHashLanding.current && hash) {
      pendingHashLanding.current = false;
      const id = getHashId(hash);
      const timer = window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }, 350);
      return () => window.clearTimeout(timer);
    }
    pendingHashLanding.current = false;

    if (navigationType === "POP") return;

    if (hash) {
      const id = getHashId(hash);
      const timer = window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }, 50);
      return () => window.clearTimeout(timer);
    }

    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname, hash, key, navigationType]);

  return null;
}
