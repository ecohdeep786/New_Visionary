/** KAN-217 — the connected student journey.
 *
 * Home reflects saved learning; Learn is the curriculum hub; Ask carries the
 * current lesson context; Practice is the review queue. Every count comes from
 * the server-owned learning-session read. No fixture or demo state is seeded.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const home = read("components/dashboard/ConnectedStudentHome.jsx");
const learn = read("components/dashboard/ConnectedLearnHub.jsx");
const practice = read("components/dashboard/ConnectedPracticeQueue.jsx");
const guide = read("pages/dashboard/AccountGuide.jsx");
const accountHome = read("components/dashboard/AccountRoleHome.jsx");
const accountLearning = read("pages/dashboard/AccountLearning.jsx");
const overview = read("hooks/useConnectedLearningOverview.js");
const copy = read("lib/connectedSurfaceCopy.js");

test("Home renders the connected student dashboard from saved sessions", () => {
  assert.match(accountHome, /role === 'student'[\s\S]{0,120}<ConnectedStudentHome/);
  assert.match(home, /useConnectedLearningOverview/);
  assert.match(home, /sessions\.active\.length/);
  assert.match(home, /sessions\.passed\.length/);
  assert.match(home, /sessions\.practiceDue\.length/);
  assert.match(home, /sessions\.saved/);
  assert.doesNotMatch(home, /visionary_workspace_v2|localStorage|fictional/i);
});

test("Learn is a curriculum hub with a live continue card and the authored example", () => {
  assert.match(accountLearning, /<ConnectedLearnHub/);
  assert.match(accountLearning, /<StudentExampleLesson/);
  assert.match(learn, /useLearningLibrary/);
  assert.match(learn, /Published subjects and chapters will appear here/);
  assert.match(learn, /Curriculum is being prepared/);
  assert.match(learn, /Browse curriculum/);
});

test("Ask keeps the real lesson context and an honest composer", () => {
  assert.match(guide, /useConnectedLearningOverview/);
  assert.match(guide, /Lesson context/);
  assert.match(guide, /Ask about this lesson/);
  assert.match(guide, /Guide conversations are unavailable|disabled/);
  assert.match(guide, /voice service is connected/);
});

test("Practice is the review queue from saved sessions, never invented questions", () => {
  assert.match(accountLearning, /<ConnectedPracticeQueue/);
  assert.match(practice, /useConnectedLearningOverview/);
  assert.match(practice, /sessions\.practiceDue/);
  assert.match(practice, /Practice questions open when the assessment service is connected/);
  assert.doesNotMatch(practice, /answerIndex|correct answer|question:/i);
});

test("the new journey copy is trilingual", () => {
  for (const key of [
    "Continue learning",
    "Your curriculum",
    "Curriculum is being prepared",
    "Lesson context",
    "Practice due",
    "How Guide helps",
    "Your learning journey",
  ]) {
    const row = new RegExp(`'${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'\\s*,\\s*'[^']*[\\u0900-\\u097F][^']*'\\s*,\\s*'[^']*[\\u0980-\\u09FF][^']*'`);
    assert.match(copy, row, `${key} has en/hi/bn copy`);
  }
});

test("the overview is one bounded server read, not a browser store", () => {
  assert.match(overview, /listSavedLearning/);
  assert.match(overview, /workspaceId: workspace\.id/);
  assert.doesNotMatch(overview, /localStorage|sessionStorage|visionary_workspace_v2/);
});
