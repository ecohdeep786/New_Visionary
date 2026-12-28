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
const continueCard = read("components/continuity/ContinueCard.jsx");
const resume = read("components/dashboard/ConnectedLessonResume.jsx");
const curriculum = read("components/dashboard/PersonalCurriculum.jsx");
const practice = read("components/dashboard/ConnectedPracticeQueue.jsx");
const history = read("components/dashboard/ConnectedLearningHistory.jsx");
const guide = read("pages/dashboard/AccountGuide.jsx");
const accountHome = read("components/dashboard/AccountRoleHome.jsx");
const accountLearning = read("pages/dashboard/AccountLearning.jsx");
const teaching = read("pages/dashboard/TeachingRooms.jsx");
const overview = read("hooks/useConnectedLearningOverview.js");
const copy = read("lib/connectedSurfaceCopy.js");

test("Home renders the connected student dashboard from saved state", () => {
  const studentHome = read("components/student/StudentHome.jsx");
  assert.match(accountHome, /const personalStudent = role === 'student' && active\.isPersonal && active\.role === 'OWNER'/);
  assert.match(accountHome, /if \(role === 'student'\) \{[\s\S]*?<StudentHome account=\{account\} active=\{active\} locale=\{locale\} recommendation=\{recommendation\} setupContext=\{setupContext\} \/>/);
  assert.match(accountHome, /useContinuityNext\(account\.id, active\.id, role\)/);
  assert.match(studentHome, /const classScope = \{ personId: account\.id, workspaceId: active\.id, role: 'student', locale, detailLimit: 4 \}/);
  assert.match(studentHome, /useClassroomHome\(classScope\)/);
  assert.match(studentHome, /<WorkspaceInvite scope=\{classScope\} directory secondary \/>/);
  assert.match(studentHome, /usePracticeQueue\(\)/);
  assert.match(studentHome, /useCurriculumOutline\(account\.id, active\.id\)/);
  assert.match(studentHome, /useCurriculumProgress\(account\.id, active\.id, true, \{ includeRecent: true \}\)/);
  assert.match(studentHome, /to=\{targetWorkspace \? undefined : action\.route\}/);
  assert.match(studentHome, /reading \? <LessonArtwork title=\{rawTitle\} subject=\{subject\} \/> : <LessonArtwork title=\{rawTitle\} \/>/);
  assert.match(studentHome, /await selectWorkspace\(targetWorkspace\)[\s\S]{0,65}navigate\(action\.route\)/);
  assert.match(studentHome, /practice\.due\.length/);
  assert.match(studentHome, /place\.data\?\.progress/);
  assert.match(studentHome, /className="sp-subject-grid"/);
  assert.match(studentHome, /className="sp-recent"/);
  assert.match(studentHome, /className="sp-home-title"/);
  assert.doesNotMatch(studentHome, /v-student-stats|At a glance|What next|count\(sessions\.saved\)|v-home-activity-grid/);
  assert.doesNotMatch(studentHome, /visionary_workspace_v2|localStorage|fictional/i);
});

test("Learn is the source-backed personal curriculum with a real place to return to", () => {
  assert.match(accountLearning, /<PersonalCurriculum/);
  assert.match(accountLearning, /if \(resumeSession\)[\s\S]*<ConnectedLessonResume/);
  assert.match(accountLearning, /new URLSearchParams\(\{ node: topicId \}\)/);
  assert.doesNotMatch(accountLearning, /StudentExampleLesson|AuthoredOutline|JourneyCatalogue|startExample|localStorage/);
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
  assert.match(resume, /<h1 id="resume-session-title"/);
  assert.match(resume, /className="v-study-steps"/);
  assert.match(resume, /if \(!data\) return <ProductPanel className="v-study-workspace v-study-state-panel" aria-labelledby="resume-error-title">/);
  assert.match(resume, /onClick=\{refresh\}/);
  assert.match(resume, /await client.save[\s\S]+await client.read/);
  assert.doesNotMatch(resume, /answerIndex|correct answer|question:/i);
});

test("Ask keeps verified lesson context while conversations are unavailable", () => {
  assert.match(guide, /useConnectedLearningOverview/);
  assert.match(guide, /useCurriculumProgress/);
  assert.match(guide, /Lesson context/);
  assert.match(guide, /params.get\('learning'\)/);
  assert.match(guide, /useLearningResume\(\{ accountId: account.id, workspaceId, sessionId: personal \? requestedLearning : null \}\)/);
  assert.doesNotMatch(guide, /sessions.items.find\(item => item.id === requestedLearning\)/);
  assert.match(guide, /requestedLearning[\s\S]*requestedAccessLost[\s\S]*This learning session is unavailable/);
  assert.match(guide, /Ask about this lesson/);
  assert.match(guide, /unavailableCopy=\{messages.guide\}/);
  assert.doesNotMatch(guide, /<textarea|eligibleJourneys|JourneyPreview/);
  // Behaviour of a Guide that is not connected is not described as if it were.
  assert.doesNotMatch(guide, /How Guide helps/);
});

test("A lesson with no title has the same readable name in Practice and history", async () => {
  const { conceptLabel } = await import("../src/lib/learningSessionPresentation.js");
  const { connectedSurfaceCopy } = await import("../src/lib/connectedSurfaceCopy.js");
  assert.equal(conceptLabel("queue-lesson-1"), "Queue Lesson 1");
  assert.equal(conceptLabel("sample:fractions"), "Fractions");
  assert.equal(connectedSurfaceCopy("bn")(conceptLabel("sample:fractions")), "ভগ্নাংশ");
  assert.equal(connectedSurfaceCopy("hi")(conceptLabel("sample:cube")), "घन का आयतन");
  assert.equal(conceptLabel("1234567890abcdef1234567890abcdef"), "Learning unit");
  assert.ok(practice.includes("item.title ?? t(conceptLabel(item.concept))"));
  assert.ok(history.includes("{t(conceptLabel(item.concept))}"));
  assert.ok(history.includes(">{item.title}</Link>"));
});

test("Practice uses the server review queue", () => {
  assert.match(accountLearning, /<ConnectedPracticeQueue locale=\{locale\} \/>/);
  assert.match(practice, /usePracticeQueue/);
  assert.match(practice, /sessions\.due/);
  assert.match(practice, /sessions\.currentPractice/);
  assert.match(practice, /Practice questions are unavailable for these lessons/);
  assert.doesNotMatch(accountLearning, /Practice with an example|SavedExamples/);
  assert.doesNotMatch(practice, /answerIndex|correct answer|question:/i);
});

test("Teacher Prepare and Growth stay focused on the teacher's task", () => {
  assert.doesNotMatch(teaching, /listJourneys|JourneyPreview|guide-example-card|\/dashboard\/explore/);
});

test("practice verifies cursor progress when an entire page contains archived samples", async () => {
  const { listPracticeQueue } = await import("../src/services/connectedLearning.js");
  const uid = "student", workspaceId = "personal";
  const nextCursor = "2026-12-01T00:00:00.000Z~50188663-ad5a-4d4e-bde3-803697ac8409";
  const page = { version: 1, uid, workspaceId, items: [], archivedScanned: 20, nextCursor };
  const input = { workspaceId, currentAccount: () => uid, request: async () => page };
  assert.equal((await listPracticeQueue(uid, input)).nextCursor, nextCursor);
  await assert.rejects(listPracticeQueue(uid, { ...input, after: nextCursor }));
  await assert.rejects(listPracticeQueue(uid, { ...input, request: async () => ({ ...page, archivedScanned: 19 }) }));
});

test("the new journey copy is trilingual", () => {
  for (const key of [
    "Continue learning",
    "Continue where you left off",
    "Your curriculum",
    "Lesson context",
    "Lesson steps",
    "Live explanations are not available right now.",
    "Practice due",
    "Lessons appear here when it’s time to review them.",
    "Check earlier lessons",
    "Some lessons are only available for review.",
    "Check that you’re in the right personal workspace.",
    "Your learning journey",
  "Learning state could not be checked.",
  "Could not refresh. The latest confirmed content is still shown.",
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
  assert.match(overview, /listRecentLearning/);
  assert.match(overview, /workspaceId: workspace\.id/);
  assert.match(overview, /more: Boolean\(data\?\.nextCursor\)/);
  assert.doesNotMatch(overview, /localStorage|sessionStorage|visionary_workspace_v2/);
  // Home keeps the saved-learning destination without turning pagination into a decorative metric.
  assert.match(home, /sessions\.saved > 0 \|\| sessions\.more/);
  assert.match(home, /to="\/dashboard\/progress"/);
  assert.doesNotMatch(home, /sessions\.more \? `\$\{value\}\+`/);
});

test("the lesson to continue is the most recently updated active session, never a closed one", async () => {
  const { summariseSessions } = await import("../src/lib/learningSessionPresentation.js");
  const session = (id, updatedAt, status = "active", phase = "explain") => ({ id, updatedAt, status, phase });
  const summary = summariseSessions([
    { ...session("earlier-example", "2026-12-05T10:00:00.000Z", "active", "check_passed"), archivedExample: true },
    session("older-check-passed", "2026-12-01T10:00:00.000Z", "active", "check_passed"),
    session("newest-cancelled", "2026-12-04T10:00:00.000Z", "cancelled", "check_passed"),
    session("recent", "2026-12-03T10:00:00.000Z"),
  ]);
  // The presentation helper also accepts an unordered projection.
  assert.equal(summary.latest.id, "recent");
  assert.deepEqual(summary.items.map(item => item.id), ["newest-cancelled", "recent", "older-check-passed"]);
  assert.deepEqual(summary.practiceDue.map(item => item.id), ["older-check-passed"]);
  assert.equal(summary.saved, 4);
  assert.equal(summariseSessions([session("only-closed", "2026-12-04T10:00:00.000Z", "cancelled")]).latest, null);
});

test("Home never turns unknown or failed reads into empty learning records", () => {
  assert.match(continueCard, /recommendation\.isError \|\| recommendation\.isPaused \? null : recommendation\.data/);
  assert.match(continueCard, /const firstStep = action\?\.kind === 'FIRST_STEP'/);
  assert.match(continueCard, /Learning state could not be checked/);
  assert.match(home, /const failed = sessions\.isError \|\| place\.isError/);
  assert.match(home, /const offline = sessions\.isPaused \|\| place\.isPaused/);
  assert.match(home, /const pending = sessions\.isPending \|\| place\.isPending/);
  assert.match(home, /practice\.currentPracticeUnavailable/);
  assert.match(home, /!rows\.length && \(sessions\.saved > 0 \|\| sessions\.more/);
  assert.match(home, /if \(confirmedEmpty\) return null/);
  assert.match(home, /!failed && !offline && !pending/);
  assert.doesNotMatch(home, /const settled/);
});

test("Home keeps confirmed subjects and classes visible during a failed refresh", () => {
  assert.match(home, /Boolean\(query\.data\) && \(query\.isError \|\| query\.isPaused\)/);
  assert.match(home, /Boolean\(classroom\.classes\.data\) && \(classroom\.classes\.isError \|\| classroom\.classes\.isPaused\)/);
  assert.match(home, /classroom\.classes\.isError && !classroom\.classes\.data/);
  assert.match(home, /StaleRefreshNotice/);
  assert.match(home, /Could not refresh\. The latest confirmed content is still shown\./);
});

test("personal Student continuity preserves deferrals without duplicate queue links", () => {
  const studentHome = read("components/student/StudentHome.jsx");
  assert.match(accountHome, /if \(role === 'student'\) \{[\s\S]*?<StudentHome/);
  assert.match(studentHome, /const planReminders = action && !firstStep \? \(action\.secondary \|\| \[\]\)\.filter\(item => item\.reminder\) : \[\];/);
  assert.match(studentHome, /currentPlanDeferralLabel\(locale\)/);
  assert.match(studentHome, /await recommendation\.deferReminder\(reminder, commandId\)/);
  assert.match(studentHome, /deferral\.notice/);
  assert.match(studentHome, /Removed from today’s plan/);
  assert.doesNotMatch(accountHome, /deferralsOnly=\{personalStudent\}/);
});

test("Student continuation shows useful saved-place value without a vague disclosure", () => {
  assert.match(continueCard, /report \|\| organizationDraft \|\| role === 'student'/);
  assert.match(continueCard, /v-home-continuity-note/);
  assert.match(continueCard, /displayTitle !== title && <p className="v-home-source-title">/);
});

test("Guide keeps failed lesson context recoverable and ignores earlier example links", () => {
  assert.doesNotMatch(guide, /params.get\('journey'\)|guide-example|localStorage/);
  assert.match(guide, /contextFailed/);
  assert.match(guide, /retryContext/);
  assert.match(guide, /useCurriculumProgress\(account.id, workspaceId, personal\)/);
});

test("Curriculum saved-place failure is visible without blocking the published outline", () => {
  assert.match(curriculum, /pc-place-recovery/);
  assert.match(curriculum, /place.isError \|\| place.isPaused/);
  assert.match(curriculum, /place.refetch\(\)/);
  assert.match(curriculum, /const saved = placeUnavailable \? null/);
  // A save cannot invent progress. Only a verified, full history refresh
  // may replace the cached place (exercised in reading-place-recovery).
  const refresh = curriculum.match(/async function refreshReading\(\) \{[\s\S]*?\n  \}/)?.[0];
  assert.ok(refresh);
  assert.doesNotMatch(curriculum.replace(refresh, ""), /setQueryData/);
  const checks = refresh.slice(0, refresh.indexOf("queryClient.setQueryData"));
  assert.match(checks, /await client\.progress\(accountId, workspaceId, check\.signal, \{ includeRecent: true \}\)/);
  assert.match(checks, /latest\.progress\?\.nodeId !== nodeId/);
  assert.match(checks, /prior\?\.revision > revision/);
  assert.match(refresh, /setQueryData\(keys\[0\], \{ version, uid, workspaceId, revision, progress \}\)/);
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
