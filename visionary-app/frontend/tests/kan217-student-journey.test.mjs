/** KAN-217 in the unified product — the connected student journey.
 *
 * Home, Learn, Ask and Practice read the same server-owned records: saved
 * learning sessions and the saved curriculum place. Learn is the source-backed
 * personal curriculum; a saved lesson reopens in its own view. No fixture or
 * demo state is seeded and no lesson content is simulated.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const home = read("components/dashboard/ConnectedStudentHome.jsx");
const resume = read("components/dashboard/ConnectedLessonResume.jsx");
const curriculum = read("components/dashboard/PersonalCurriculum.jsx");
const practice = read("components/dashboard/ConnectedPracticeQueue.jsx");
const guide = read("pages/dashboard/AccountGuide.jsx");
const accountHome = read("components/dashboard/AccountRoleHome.jsx");
const accountLearning = read("pages/dashboard/AccountLearning.jsx");
const overview = read("hooks/useConnectedLearningOverview.js");
const copy = read("lib/connectedSurfaceCopy.js");

test("Home renders the connected student dashboard from saved state", () => {
  assert.match(accountHome, /role === 'student'[\s\S]{0,120}<ConnectedStudentHome/);
  assert.match(home, /useConnectedLearningOverview/);
  assert.match(home, /useCurriculumProgress\(account\.id, active\.id\)/);
  assert.match(home, /sessions\.active\.length/);
  assert.match(home, /sessions\.passed\.length/);
  assert.match(home, /sessions\.practiceDue\.length/);
  assert.match(home, /sessions\.saved/);
  assert.doesNotMatch(home, /visionary_workspace_v2|localStorage|fictional/i);
});

test("Learn is the source-backed personal curriculum with a real place to return to", () => {
  assert.match(accountLearning, /<PersonalCurriculum/);
  assert.match(accountLearning, /<StudentExampleLesson/);
  assert.match(accountLearning, /resumeSession \? <ConnectedLessonResume/);
  assert.doesNotMatch(accountLearning, /ConnectedLearnHub|useLearningLibrary|StudentLibraryStatus/);
  assert.match(curriculum, /className="pc-continue"/);
  assert.match(curriculum, /Read in the \{source\}/);
  assert.doesNotMatch(curriculum, /official textbook/i);
  assert.match(resume, /useConnectedLearningOverview/);
  assert.match(resume, /The connected teaching view is being prepared/);
  assert.match(resume, /sessions\.isPending/);
  assert.match(resume, /sessions\.isError\) return <section[^>]*role="alert"[\s\S]{0,400}sessions\.refetch\(\)/);
  assert.doesNotMatch(resume, /answerIndex|correct answer|question:/i);
});

test("Ask keeps the real lesson context and an honest composer", () => {
  assert.match(guide, /useConnectedLearningOverview/);
  assert.match(guide, /useCurriculumProgress/);
  assert.match(guide, /Lesson context/);
  assert.match(guide, /Ask about this lesson/);
  assert.match(guide, /Guide conversations are unavailable|disabled/);
  // Behaviour of a Guide that is not connected is not described as if it were.
  assert.doesNotMatch(guide, /How Guide helps/);
});

test("Practice is the review queue from saved sessions, never invented questions", () => {
  assert.match(accountLearning, /<ConnectedPracticeQueue locale=\{locale\} \/>/);
  assert.match(practice, /useConnectedLearningOverview/);
  assert.match(practice, /sessions\.practiceDue/);
  assert.match(practice, /Practice questions open when the assessment service is connected/);
  assert.doesNotMatch(practice, /answerIndex|correct answer|question:/i);
});

test("the new journey copy is trilingual", () => {
  for (const key of [
    "Continue learning",
    "Continue where you left off",
    "Your curriculum",
    "Lesson context",
    "Practice due",
    "Your learning journey",
  ]) {
    const row = new RegExp(`'${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'\\s*,\\s*'[^']*[\\u0900-\\u097F][^']*'\\s*,\\s*'[^']*[\\u0980-\\u09FF][^']*'`);
    assert.match(copy, row, `${key} has en/hi/bn copy`);
  }
});

test("Ask lesson context adapts to phone width and enlarged text", () => {
  const styles = read("styles/guide-premium.css");
  // Apple HIG /layout: preserve readable columns instead of forcing two at 390px.
  assert.match(styles, /grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 18rem\), 1fr\)\)/);
  assert.match(styles, /\.guide-entry-content > \.v-card \{ min-width: 0; overflow-wrap: anywhere; \}/);
  assert.doesNotMatch(styles, /\.guide-entry-content \{[^}]*grid-template-columns: 1fr 1fr/);
});

test("the overview is one bounded server read, not a browser store", () => {
  assert.match(overview, /listSavedLearning/);
  assert.match(overview, /workspaceId: workspace\.id/);
  assert.match(overview, /more: Boolean\(query\.data\?\.nextCursor\)/);
  assert.doesNotMatch(overview, /localStorage|sessionStorage|visionary_workspace_v2/);
  // Counts of one loaded page are shown as "n+" when a further page exists.
  assert.match(home, /sessions\.more \? `\$\{value\}\+` : value/);
});

test("the lesson to continue is the most recently updated active session, never a closed one", async () => {
  const { summariseSessions } = await import("../src/lib/learningSessionPresentation.js");
  const session = (id, updatedAt, status = "active", phase = "explain") => ({ id, updatedAt, status, phase });
  const summary = summariseSessions([
    session("older-check-passed", "2026-12-01T10:00:00.000Z", "active", "check_passed"),
    session("newest-cancelled", "2026-12-04T10:00:00.000Z", "cancelled", "check_passed"),
    session("recent", "2026-12-03T10:00:00.000Z"),
  ]);
  // The server page arrives in session-id order; recency is derived here.
  assert.equal(summary.latest.id, "recent");
  assert.deepEqual(summary.items.map(item => item.id), ["newest-cancelled", "recent", "older-check-passed"]);
  assert.deepEqual(summary.practiceDue.map(item => item.id), ["older-check-passed"]);
  assert.equal(summary.saved, 3);
  assert.equal(summariseSessions([session("only-closed", "2026-12-04T10:00:00.000Z", "cancelled")]).latest, null);
});
