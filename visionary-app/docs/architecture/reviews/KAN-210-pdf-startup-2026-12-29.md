# KAN-210 · PDF and paired server startup

29 December 2026 · [Jira](https://visionary-team.atlassian.net/browse/KAN-210) · Codex · `codex/codex-kan-210-pdf-startup` from `2cd178883210d99e28f41e3ad3aed2e6ff601c60`

## Scope and acceptance

The 79.36 second observation in comment 11325 timed a development HTTP request for FilePdf.jsx. The probe did not open a document. In a repeat under contention even an unrelated module timed out. The current correction covers local development startup. It has no schema, authorization, hosted service or production build changes. The wider nine-role review remains open.

- The paired client uses the installed, minified PDF ESM entry on demand. The exact alias leaves the worker URL alone. Authorized input bytes, rendering limits and the unavailable-preview fallback remain in FilePdf.
- The paired optimizer uses the single-file Lucide distribution instead of walking the icon tree twice. It omits third-party prebundle maps. Application maps, discovery, per-role writable caches, local host checks and the Firebase adapter remain in place.
- On Windows with at most two logical processors the launcher temporarily requests AboveNormal for itself and its exact local esbuild service. The timer starts after private staging checks and expires after 30 seconds. Shutdown and startup failure release the adjustment early. The launcher respects explicit starting priorities and manual changes. Denied scheduling falls back to ordinary startup. No global configuration changes.

## Verification before review

Node 24.24.0 on two-core Windows, clean lockfile installation, isolated caches and in-process Vite with listeners prohibited. Layout and import checks passed. The focused suite passed 98 tests including both role configurations, the untouched worker, production entries, timing, shutdown, unrelated processes and denied priority changes. Lint, both TypeScript projects and the browser and SSR builds passed. All 258 chunks passed the existing budget with 607,266 entry bytes and 181,060 gzip bytes.

The first control and candidate runs each transformed the same three application modules and their viewer dependencies on both roles. With the same temporary scheduling assistance, the control used 15,236,792 bytes per role and 5.78 seconds of Node CPU. The first candidate used 3,742,563 bytes per role and 3.41 seconds of Node CPU. An additional fresh-cache run using the startup helper took 9.23 seconds for both roles, including the compiler. The two viewer module requests took 86 and 1,823 ms. Normal Node priority was confirmed after cleanup. These are individual measurements under variable load. The compiler, browser and cloud CLI have separate costs.

## Review correction

Independent review of ef108c856 found that a global CommonJS icon alias failed during local server rendering. The new regression reproduced the error. The corrected implementation selects that distribution only for the browser optimizer entry. Server-side icon execution and the browser compilation from one package file now pass. A fresh in-process run used 4.25 seconds of Node CPU over 8.50 seconds, with viewer requests at 2,014 and 2,438 ms. Both roles retained the smaller optimizer output. A separate Edge run with HMR stubbed displayed the first synthetic PDF page in 4,385 and 2,482 ms. Both roles passed canvas, text, worker, icon, forward, back and malformed input checks.

## Review and integration

The containing commit is the candidate. Record the exact SHA, independent reviewer decision, integrated checks on both ports and remaining device review in Jira. Keep the branch while KAN-210 is still open. Revert this correction on dev if an import, worker or scheduling regression appears. Do not restore an older worktree.

## Follow-up for the first visit after idle

The approved correction fc2a86f234ad449d5934312720e8a75472a5d6c2 reached both ports from npm in 20.48 seconds. Both optimizer caches rebuilt. The two module probes took 889 and 837 ms, and all 154 checks matched. A fresh Edge profile opening a synthetic PDF after the 30-second interval took 18.07 and 19.95 seconds. Later requests for ordinary CSS also stalled. An isolated diagnostic temporarily adjusted only the role server scheduling class and observed first pages in 1.96 and 1.86 seconds.

The next candidate on the same task uses one ten-second window shared by both roles for the first qualifying GET after 15 seconds of inactivity. It never renews an active window and leaves the compiler at its ordinary runtime priority. It checks the role host, fetch site and path or HTML accept header. It retains no URL, identity or cookie. The operating system, available parallelism and explicit-priority exclusions are the same as at startup. Shutdown removes listeners and releases active scheduling changes. A Windows process probe observed Normal, AboveNormal and Normal again at 10.27 seconds. Focused tests passed 100 of 100 and changed-file lint passed. Recheck actual first-page times on integrated dev. Variability from competing processes remains possible. The exact reviewed revision and results belong in Jira.

## Authenticated dashboard startup

At 4feb44b28145396dcaefc908540a306d380c9a83 the module probes took 494 and 500 ms, and a first synthetic page after idle took 4.65 and 4.01 seconds. First navigation into a full signed-in workspace on the saturated desktop still took over a minute. The eight-second cloak fallback could also reveal an empty root before the route mounted.

The paired opening template now starts fetching three fixed Home module paths together. They contain application code only. Authentication, routing, execution and account reads stay with their existing owners. Other routes and guest redirects do not receive the Home hints. The opening status waits for both the end of the cloak and an actual root child. Full dashboard document requests following idle use the 30-second startup allowance, while ordinary modules and public pages keep ten seconds. Traffic cannot renew an active deadline.

All 102 focused checks passed, including the three new failures reproduced before correction. Changed-file lint passed. Edge exercised seven initial screens at 390 and 1440 pixels on both portals through an isolated local template harness. All 28 kept the opening status until a simulated mount, removed it on mount, had one main heading and had no horizontal overflow. HTML fallback took 40–60 ms. Browser first contentful paint ranged from 100 to 420 ms with 25 of 28 within 300 ms. That measures opening feedback only. Verify authenticated readiness and storage separately on integrated dev. No production code or threshold changed in this follow-up.

## Current public browser checks

On fd522817f161a73263f0cba865be5bbee6d7f03f the KAN-210 landing check failed at the first assertion. It expected a scroll animation wrapper on Home, which now has six named sections. The Student page still uses those wrappers. Check the current Home section order, headline position and visible headings. Keep the animation checks on the Student page, including the requirement that the set of chapters is nonempty in reduced motion. Reject an invalid test selection before opening a browser.

The paired public pages passed all six checks at 1440 by 900 on each of 5197 and 5198 in Edge. Each mode inspected six Home sections and eight Student reveal chapters. The modes were screen, print and reduced motion. All 113 related in-process checks passed with listeners blocked. These browser checks measure rendered content after loading. They do not measure first paint or cover the separate account and listbox journey. The latter requires a registered disposable realm. The private paired development service was unchanged. Revert only the browser check and its tests if necessary. No former product layout is needed.
