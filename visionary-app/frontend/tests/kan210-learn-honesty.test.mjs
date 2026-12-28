/** KAN-210 — the student Learn entry must not present authored example
 *  content as the learner's own outline. The page names the surface it is
 *  (Learn), and the example card says plainly what it is and is not. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const learning = readFileSync(new URL("../src/pages/dashboard/AccountLearning.jsx", import.meta.url), "utf8");
const authored = readFileSync(new URL("../src/components/dashboard/AuthoredOutline.jsx", import.meta.url), "utf8");
const catalogueCopy = readFileSync(new URL("../src/lib/learningCatalogueCopy.js", import.meta.url), "utf8");
const learningCopy = readFileSync(new URL("../src/lib/learningCopy.js", import.meta.url), "utf8");

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const trilingualRow = (enKey) => new RegExp(esc(`'${enKey}'`) + ",'[\\u0900-\\u097F][^']*','[\\u0980-\\u09FF][^']*'");

test("the student Learn page names the surface instead of claiming an outline", () => {
  assert.match(learning, /copy\(practice \? 'Practice' : 'Learn'\)/);
  assert.match(learningCopy, trilingualRow("Learn"), "the Learn heading ships in en/hi/bn");
  assert.match(learningCopy, trilingualRow("Practice"), "the Practice heading ships in en/hi/bn");
});

test("the example card states plainly what it is and is not", () => {
  assert.match(authored, /catalogue\('An example lesson from Visionary\. It is not your personal outline or official curriculum\.'\)/,
    "the example is identified as an example, not the learner's outline or official curriculum");
  assert.match(catalogueCopy, trilingualRow("An example lesson from Visionary. It is not your personal outline or official curriculum."),
    "the honest boundary ships in en/hi/bn");
});

test("the student Learn page opens the personal curriculum directly", () => {
  assert.match(authored, /catalogue\('Back to Learn'\)/);
  assert.match(learning, /<PersonalCurriculum /);
  assert.doesNotMatch(learning, /AuthoredOutline|Try an example lesson|\/dashboard\/explore/);
});
