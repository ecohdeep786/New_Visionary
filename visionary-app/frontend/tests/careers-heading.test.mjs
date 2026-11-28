import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../src/pages/landing/CareersPage.jsx", import.meta.url), "utf8");
const typography = readFileSync(new URL("../src/styles/apple-typography.css", import.meta.url), "utf8");

test("Careers exposes its public page", () => {
  assert.match(page, /export default function CareersPage/);
});

test("the visible Careers heading is the single accessible h1", () => {
  assert.equal((page.match(/<h1\b/g) || []).length, 1);
  const heading = page.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(heading);
  assert.doesNotMatch(heading[0], /sr-only|aria-hidden/);
  assert.equal(heading[1].replace(/<[^>]+>/g, ""), "Build the future of learning.");
});

test("the desktop and mobile layout share one area selector", () => {
  assert.equal((page.match(/<select\b/g) || []).length, 1);
  assert.match(page, /<label htmlFor="career-interest">/);
  assert.match(page, /<select id="career-interest"/);
});

test("the title retains Visionary’s approved accent", () => {
  assert.match(page, /data-hero-law="careers">Build the <span className="accent-gradient">future of learning\.<\/span>/);
});

test("the shared title scale and viewport cap apply to the actual heading", () => {
  assert.equal((typography.match(/main h1\[data-hero-law="careers"\]/g) || []).length, 3);
  for (const scale of ["min(3rem, 15vw)", "min(4rem, 14vw)", "min(5rem, 14vw)"]) {
    assert.ok(typography.includes(`font-size: ${scale} !important`));
  }
});
