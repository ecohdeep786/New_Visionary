/** KAN-210 — Help is part of the connected dashboard. It must describe the
 *  account/workspace records the user actually has, not a browser preview. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { supportCopy } from "../src/lib/supportCopy.js";

const support = readFileSync(new URL("../src/lib/supportCopy.js", import.meta.url), "utf8");

test("Stored records help qualifies export availability in each locale", () => {
  for (const [locale, qualification] of [['en', 'when available'], ['hi', 'उपलब्ध होने पर'], ['bn', 'উপলব্ধ থাকলে']]) {
    const [, description] = supportCopy(locale).common[4];
    assert.ok(description.includes(qualification), locale);
  }
});

test("Help does not describe the connected account as a browser preview", () => {
  assert.doesNotMatch(support, /preview are saved in this browser/i);
  assert.doesNotMatch(support, /This browser stores the preview records/i);
  assert.doesNotMatch(support, /Learning records here are a local preview/i);
  assert.doesNotMatch(support, /Settings saves separate language choices/i);
});

test("Help tells every locale that records live with the account", () => {
  assert.match(support, /Account and workspace records are saved to your account\./);
  assert.match(support, /खाते और कार्यक्षेत्र के रिकॉर्ड आपके खाते में सहेजे जाते हैं।/);
  assert.match(support, /অ্যাকাউন্ট ও কর্মক্ষেত্রের রেকর্ড আপনার অ্যাকাউন্টে সংরক্ষিত থাকে।/);
});

test("Help states the current connection boundary instead of promising voice or model service", () => {
  assert.match(support, /Voice in Ask is not connected yet\./);
  assert.match(support, /Learning library, assessment, progress and AI services show their current connection state/);
  assert.doesNotMatch(support, /Device recognition quality still requires acceptance testing/);
});
