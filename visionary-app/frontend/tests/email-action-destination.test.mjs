import test from "node:test";
import assert from "node:assert/strict";
import { emailActionDestination, emailContinueUrl, linkForDestination } from "../src/lib/authReturnTo.js";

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
