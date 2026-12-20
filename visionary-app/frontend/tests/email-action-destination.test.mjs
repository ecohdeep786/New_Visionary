import test from "node:test";
import assert from "node:assert/strict";
import { authDestination, emailActionDestination, emailActionLink, emailContinueUrl, linkForDestination, personaAuthLink, setupRole } from "../src/lib/authReturnTo.js";

const origin = "https://visionary.test";
function visit(path) { globalThis.window = { location: new URL(path, origin) }; }

test("email continuations retain the workspace section and leave invitation details with the original tab", () => {
  visit("/forgot-password?returnTo=" + encodeURIComponent("/dashboard/profile?invite=private-fixture"));
  const issued = emailContinueUrl();
  assert.equal(issued, origin + "/login?returnTo=%2Fdashboard%2Fprofile");
  visit("/auth/action?continueUrl=" + encodeURIComponent(issued));
  assert.equal(emailActionDestination(), "/dashboard/profile");
  assert.equal(linkForDestination("/reset-password?oobCode=example", emailActionDestination()), "/reset-password?oobCode=example&returnTo=%2Fdashboard%2Fprofile");
});

test("only a Visionary sign-in continuation restores the account destination", () => {
  for (const next of ["https://example.org/login", origin + "/contact", "invalid"]) {
    visit("/auth/action?continueUrl=" + encodeURIComponent(next));
    assert.equal(emailActionDestination(), "/dashboard/home");
  }
  visit("/login?returnTo=" + encodeURIComponent("/dashboard/subscription?plan=family&billing=annual&invite=fixture"));
  assert.equal(new URL(emailContinueUrl()).searchParams.get("returnTo"), "/dashboard/subscription?plan=family&billing=annual");
  visit("/reset-password?returnTo=" + encodeURIComponent("/dashboard/learn"));
  assert.equal(emailActionDestination(), "/dashboard/learn");
});

test("direct role hosts preserve new account intent and respect the saved account", () => {
  for (const role of ["teacher", "student"]) {
    const host = "http://" + role + ".localhost:5198";
    visit(host + "/login");
    assert.equal(setupRole(), role);
    assert.equal(authDestination({ id: "new" }), "/onboarding?setupRole=" + role);
    assert.equal(authDestination({ id: "saved", onboarding_complete: true }), "/dashboard/home");
    assert.equal(emailContinueUrl(), host + "/login?setupRole=" + role);
    visit(host + "/register?setupRole=parent");
    assert.equal(setupRole(), "parent");
    visit(host + "/login?setupRole=student&setupRole=teacher");
    assert.equal(setupRole(), undefined);
  }
  visit("https://student.localhost.example.org/login");
  assert.equal(setupRole(), undefined);
});

test("persona intent survives email verification and stays a setup suggestion", () => {
  for (const role of ["student", "teacher", "parent", "professional", "organization"]) {
    const signup = personaAuthLink("/register", "/" + role);
    assert.equal(signup, "/register?setupRole=" + role);
    visit(signup);
    const continuation = emailContinueUrl();
    visit("/auth/action?continueUrl=" + encodeURIComponent(continuation));
    visit(emailActionLink("/login"));
    assert.equal(setupRole(), role);
    assert.equal(authDestination({ id: "new-user" }), "/onboarding?setupRole=" + role);
    assert.equal(authDestination({ id: "existing-user", onboarding_complete: true }), "/dashboard/home");
  }
});

test("unknown or ambiguous role hints are ignored and workspace destinations are preserved", () => {
  visit("/login?setupRole=constructor");
  assert.equal(setupRole(), undefined);
  visit("/login?setupRole=student&setupRole=organization");
  assert.equal(setupRole(), undefined);
  visit("/login?setupRole=teacher&returnTo=%2Fdashboard%2Fprofile");
  assert.equal(authDestination({ id: "new-user" }), "/onboarding?returnTo=%2Fdashboard%2Fprofile&setupRole=teacher");
  visit("/auth/action?continueUrl=" + encodeURIComponent("https://example.org/login?setupRole=teacher"));
  assert.equal(emailActionLink("/login"), "/login");
});
