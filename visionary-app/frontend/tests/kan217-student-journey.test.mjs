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
const history = read("components/dashboard/ConnectedLearningHistory.jsx");
const guide = read("pages/dashboard/AccountGuide.jsx");
const accountHome = read("components/dashboard/AccountRoleHome.jsx");
const accountLearning = read("pages/dashboard/AccountLearning.jsx");
const overview = read("hooks/useConnectedLearningOverview.js");
const copy = read("lib/connectedSurfaceCopy.js");

test("Home renders the connected student dashboard from saved state", () => {
  assert.match(accountHome, /const personalStudent = role === 'student' && active\.isPersonal && active\.role === 'OWNER'/);
  assert.match(accountHome, /personalStudent && <ConnectedStudentHome/);
  assert.match(accountHome, /role === 'student' && !personalStudent && <PersonalLearningWorkspace/);
  assert.match(home, /useConnectedLearningOverview/);
  assert.match(home, /useContinuityNext\(account\.id, active\.id\)/);
  assert.match(home, /<ProductAction variant="primary" to=\{action.route\}>/);
  assert.match(home, /sessions\.active\.length/);
  assert.match(home, /sessions\.passed\.length/);
  assert.match(home, /practice\.due\.length/);
  assert.match(home, /sessions\.saved/);
  assert.doesNotMatch(home, /visionary_workspace_v2|localStorage|fictional/i);
});

test("Learn is the source-backed personal curriculum with a real place to return to", () => {
  assert.match(accountLearning, /<PersonalCurriculum/);
  assert.match(accountLearning, /<StudentExampleLesson/);
  assert.match(accountLearning, /resumeSession \? <ConnectedLessonResume/);
  assert.doesNotMatch(accountLearning, /ConnectedLearnHub|useLearningLibrary|StudentLibraryStatus/);
  assert.match(accountLearning, /ProductAction/);
  assert.match(accountHome, /ProductAction/);
  assert.doesNotMatch(accountLearning, /className="v-button/);
  assert.doesNotMatch(accountHome, /className="v-button/);
  assert.match(curriculum, /className="pc-continue"/);
  assert.match(curriculum, /Read in the \{source\}/);
  assert.doesNotMatch(curriculum, /official textbook/i);
  assert.match(resume, /useLearningResume/);
  assert.doesNotMatch(resume, /useConnectedLearningOverview/);
  assert.match(resume, /live lesson content is being prepared/);
  assert.match(resume, /connectedReadState\(read\)/);
  assert.match(resume, /state === 'pending'/);
  assert.match(resume, /state === 'paused-empty'/);
  assert.match(resume, /if \(!data\) return <ProductPanel aria-labelledby="resume-error-title">/);
  assert.match(resume, /onClick=\{\(\) => read.refetch\(\)\}/);
  assert.match(resume, /await client.save[\s\S]+await client.read/);
  assert.doesNotMatch(resume, /answerIndex|correct answer|question:/i);
});

test("Ask keeps the real lesson context and an honest composer", () => {
  assert.match(guide, /useConnectedLearningOverview/);
  assert.match(guide, /useCurriculumProgress/);
  assert.match(guide, /Lesson context/);
  assert.match(guide, /params.get\('learning'\)/);
  assert.match(guide, /useLearningResume\(\{ accountId: account.id, workspaceId, sessionId: requestedLearning \}\)/);
  assert.doesNotMatch(guide, /sessions.items.find\(item => item.id === requestedLearning\)/);
  assert.match(guide, /requestedLearning[\s\S]*requestedAccessLost[\s\S]*This learning session is unavailable/);
  assert.match(guide, /Ask about this lesson/);
  assert.match(guide, /Guide conversations are unavailable|disabled/);
  // Behaviour of a Guide that is not connected is not described as if it were.
  assert.doesNotMatch(guide, /How Guide helps/);
});

test("Practice uses the server review queue and offers authored example sessions", () => {
  assert.match(accountLearning, /<ConnectedPracticeQueue locale=\{locale\} \/>/);
  assert.match(practice, /usePracticeQueue/);
  assert.match(practice, /sessions\.due/);
  assert.match(practice, /sessions\.currentPractice/);
  assert.match(practice, /Practice questions for these lessons are still being prepared/);
  assert.match(accountLearning, /Practice with an example/);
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
    "Learning state could not be checked.",
    "Your saved place and sessions are unavailable right now. Try again without losing your saved work.",
    "This learning history is not available in the current workspace.",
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

test("Home never turns unknown or failed reads into empty learning records", () => {
  assert.match(home, /recommendation\.isError \|\| recommendation\.isPaused \? null : recommendation\.data/);
  assert.match(home, /const firstStep = action\?\.kind === 'FIRST_STEP'/);
  assert.match(home, /Learning state could not be checked/);
  assert.match(home, /const count = value => sessions\.data/);
  assert.match(home, /sessions.data\s+\? sessions.items.length/);
  assert.match(home, /Practice availability could not be checked/);
  assert.doesNotMatch(home, /const settled/);
});

test("Guide validates URL examples and keeps failed lesson context recoverable", () => {
  assert.match(guide, /examples.some\(journey => journey.id === requestedExample\)/);
  assert.match(guide, /next.delete\('journey'\)/);
  assert.match(guide, /setParams\(next, \{ preventScrollReset: true \}\)/);
  assert.match(guide, /contextFailed/);
  assert.match(guide, /retryContext/);
  assert.match(guide, /exampleFocus.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(guide, /exampleTriggers.current.get\(previous\)\?\.focus/);
  assert.match(guide, /aria-controls=\{opened === journey.id \? 'guide-example-explanation'/);
  assert.match(guide, /tabIndex=\{-1\} aria-labelledby=\{`guide-example-title-\$\{opened\}`\}/);
  assert.doesNotMatch(guide, /useState/);
});

test("Curriculum saved-place failure is visible without blocking the published outline", () => {
  assert.match(curriculum, /pc-place-recovery/);
  assert.match(curriculum, /place.isError \|\| place.isPaused/);
  assert.match(curriculum, /place.refetch\(\)/);
});

test("connected surfaces distinguish pending, paused, stale and confirmed-empty reads", () => {
  for (const source of [resume, practice, history, guide]) assert.match(source, /connectedReadState|isPaused/);
  assert.match(practice, /state === 'paused-empty'/);
  assert.match(practice, /state === 'paused-with-data'/);
  assert.match(history, /readState === 'pending'/);
  assert.match(history, /query.isPaused/);
  assert.doesNotMatch(history, /query.isSuccess && items.length === 0/);
  for (const source of [resume, practice, history, guide]) assert.match(source, /isFetching && !.*isPaused|retrying/);
});
