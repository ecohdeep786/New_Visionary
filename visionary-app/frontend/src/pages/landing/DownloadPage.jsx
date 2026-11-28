import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import LandingNav from "@/components/landing/LandingNav";
import Breadcrumb from "@/components/landing/Breadcrumb";
import LandingFooter from "@/components/landing/LandingFooter";
import { ChevronIcon } from "@/components/landing/persona/PersonaSections";
import { CTA_LAW, fontStack } from "@/components/landing/system/tokens";
import { DOWNLOAD_PLATFORMS, releaseDraft, releaseEmail } from "@/data/downloadPlatforms";
import { useAuth } from "@/lib/AuthContext";
import deviceAvif from "@/assets/achivenment-build.avif";
import deviceWebp from "@/assets/achivenment-build.webp";
import "./download.css";

function WebAccess() {
  const { authChecked, account } = useAuth();
  const signedIn = authChecked && account;
  return (
    <section id="web" tabIndex={-1} className="download-web" aria-labelledby="download-title">
      <div className="download-frame download-hero-grid">
        <div className="download-web-copy">
          <h1 id="download-title">Use Visionary on the web.</h1>
          <p>{signedIn
            ? "Use the same sign-in to open your account on another device. Native apps are in development."
            : "Open an account on your phone, tablet or computer using a current browser. Native apps are in development."}</p>
          <div className="download-actions">
            {signedIn ? (
              <Link to={account.onboarding_complete ? "/dashboard/home" : "/onboarding"} className={CTA_LAW.inkPill}>
                {account.onboarding_complete ? "Open Visionary" : "Continue setup"}
              </Link>
            ) : <>
              <Link to="/register" className={CTA_LAW.inkPill}>Create a free account</Link>
              <Link to="/login" className={CTA_LAW.quietLink}>Sign in <ChevronIcon className="h-4 w-4" /></Link>
            </>}
          </div>
        </div>
        <picture className="download-portrait">
          <source srcSet={deviceAvif} type="image/avif" />
          <img src={deviceWebp} width="896" height="1200" alt="A woman using a handheld device" {...{ fetchpriority: "high" }} />
        </picture>
      </div>
    </section>
  );
}

function Devices() {
  return (
    <section id="platforms" className="download-platforms" tabIndex={-1} aria-labelledby="download-devices">
      <div className="download-frame">
        <h2 id="download-devices" data-type="section">Check your device.</h2>
        <p className="download-lead" data-type="editorial-body">Choose your device to see which browsers you can use.</p>
        <div className="download-groups">
          {[["mobile", "Phones and tablets"], ["desktop", "Computers"]].map(([group, label]) => (
            <div key={group} className="download-group">
              <h3 data-type="label">{label}</h3>
              {DOWNLOAD_PLATFORMS.filter(item => item.group === group).map(({ id, Icon, device, guidance }) => (
                <details key={id} id={id} className="download-device">
                  <summary><Icon size={21} strokeWidth={1.6} aria-hidden="true" /><span>{device}</span><ChevronDown size={17} aria-hidden="true" /></summary>
                  <p>{guidance}</p>
                </details>
              ))}
            </div>
          ))}
        </div>
        <div className="download-release">
          <div>
            <h3 data-type="feature">Ask about a native release.</h3>
            <p>A draft opens in your email app. Add your device and preferred reply address, then send it to {releaseEmail}.</p>
          </div>
          <a href={releaseDraft} className={CTA_LAW.quietLink}>Prepare an email <ChevronIcon className="h-4 w-4" /></a>
        </div>
      </div>
    </section>
  );
}

function DeviceContinuity() {
  return (
    <section className="download-continuity" aria-labelledby="download-account">
      <div className="download-frame download-account-grid">
        <h2 id="download-account" data-type="section">Moving to another device?</h2>
        <div>
          <p data-type="editorial-body">Use the same sign-in method to find your profile and any saved learning history. Picking up an active lesson or project where you left off is still in development.</p>
          <div className="download-text-links">
            <Link to="/help?topic=devices#help-articles" className={CTA_LAW.quietLink}>Get device help <ChevronIcon className="h-4 w-4" /></Link>
            <Link to="/how-it-works" className={CTA_LAW.quietLink}>See how Visionary works <ChevronIcon className="h-4 w-4" /></Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function DownloadPage() {
  const { hash, key } = useLocation();
  useEffect(() => {
    const target = document.getElementById(hash.slice(1));
    if (!target?.matches(".download-device, .download-web, .download-platforms")) return;
    const isDevice = target.matches(".download-device");
    if (isDevice) target.open = true;

    // Place focus after the browser has applied its native fragment navigation.
    const frame = requestAnimationFrame(() => {
      if (window.location.hash !== hash) return;
      const focusTarget = isDevice ? target.querySelector("summary") : target;
      focusTarget.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, key]);

  return (
    <div className="page-download download-page bg-white" style={{ fontFamily: fontStack }}>
      <LandingNav />
      <Breadcrumb page="Download" />
      <main id="main" tabIndex={-1}>
        <WebAccess />
        <Devices />
        <DeviceContinuity />
      </main>
      <LandingFooter variant="quiet" compactOnMobile />
    </div>
  );
}
