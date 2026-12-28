# Product integration · 28 December 2026

The [follow-up ledger](REMAINING_BRANCHES_2026-12-28.md) supersedes the retained branch list and Jira snapshot in this checkpoint.

Continue on **`codex/product-integration-20261228`**. The base is published dev [`70a8d80b2`](https://github.com/ecohdeep786/New_Visionary/commit/70a8d80b2788291ac068ce45f0eaca7ac22da016). The reviewed code is [`7f767379a`](https://github.com/ecohdeep786/New_Visionary/commit/7f767379a14082c0c4e63561ec7e3c1479a4e50e). This worktree is for integration. Promotion to dev and production is pending.

| Work | Result |
| --- | --- |
| Student and Teacher portals | [`d7faf3d6a`](https://github.com/ecohdeep786/New_Visionary/commit/d7faf3d6a389e8ecc3b28b74b42b624e9a610a64) combines the portal work with the Notifications test from dev. |
| Coverage and release evidence | [`0da763f08`](https://github.com/ecohdeep786/New_Visionary/commit/0da763f086bbf2f751ff9a26973fc6b8f8b9722e) adds offline diagnostics. No learning slice received launch approval. |
| Original feature and recovery branch names | 154 total. 9 fully integrated, 50 with selected work integrated and original tips tagged, 95 retained for reconciliation. |
| Jira | [FAP-74](https://visionary-team.atlassian.net/browse/FAP-74) · Done for the 20-visit monitor with zero recurrences. [FAP-73](https://visionary-team.atlassian.net/browse/FAP-73) · Testing pending viewport and performance evidence. [KAN-217](https://visionary-team.atlassian.net/browse/KAN-217) · In Progress pending signed-in multi-device verification. |
| Hosted acceptance | Verify migrations 106 and 107, service grants, download confirmation and compatibility with prior writers before rollout. |

Student and Teacher returned HTTP 200 on 5197 and 5198. The existing process still runs the portal checkout at `7583ceb96`. Those responses do not prove a signed-in journey on the combined branch.

## Verification

Independent reviewer `phase_review` accepted the portal changes at `7583ceb96`, the coverage check at `7d7968775`, retrieval at `fee1c7c20`, the research contract at `a84ea856a`, the Python ports at `7c9d7449e`, the TypeScript ports at `d869e0516` and the source audit through `7f767379a` for this worktree. Offline acceptance does not establish hosted behavior or Jira completion.

The frontend run passed 2,360 tests. The final targeted run passed 46. Lint, both type checks, browser and server builds, and the production graph passed. The audit covers 258 chunks and found 0 orphan files. All 5,122 reachable controls remain in the inventory. The 424 registered operations have 3,392 structural denial cases. Hosted tests remain separate.

Prisma client generation and the backend product type check passed. The 144 integration checks, 350 offline contract checks, 491 Python tests and eight retrieval tests passed. Counts overlap across runs. Eight subject rows had no ranking observations. The research smoke check kept both readiness and acceptance false.

Run these commands from `visionary-app` with the locked dependencies installed. The offline checks open no product listeners.

```powershell
npm run contracts:offline
node scripts/coverage-matrix.mjs --verify-product .
node scripts/authority-audit.mjs
node scripts/surface-audit.mjs
node scripts/deny-matrix.mjs
python -B ml/evaluation/test_release_retrieval.py
Push-Location ml
python -B -m unittest discover -s vmm/tests
Pop-Location
```

## Integrated branch histories

| Original name | Starting tip |
| --- | --- |
| codex/codex-fap-74-notifications | `70a8d80b2` |
| codex/codex-kan-29-coverage-matrix | `de40edc9d` |
| codex/file-dev-integration | `53d866630` |
| codex/home-design | `c0a19ec68` |
| codex/phase-a-design | `48ec8d03e` |
| codex/phase-a-file-classroom | `0f7254867` |
| codex/visionary-workspace-files | `d3a6258a6` |
| kimi-signed-in-product-20261207 | `97051bf79` |
| zcode/apple-product-polish-20261206 | `7deb9b8e6` |

## Selected changes from recent branches

Only the selected modules and checks were carried forward. The checkout for each original ticket included inherited changes from older work. Each source link points to the original archived commit. The recovery tag uses `archive/2026-12-28/` followed by the source name shown below. Jira states are a snapshot. The latest 50 source tips were read back from GitHub under their recovery tags before their original branch names were removed.

| Ticket | Source | Integrated commit | Check or scope |
| --- | --- | --- |
| [KAN-65](https://visionary-team.atlassian.net/browse/KAN-65) · Testing | [principal-kan-65-coverage-evaluation](https://github.com/ecohdeep786/New_Visionary/commit/9118ea4f3ddf5cdadac2a29b0c971edc0c49c6ab) | [`fee1c7c20`](https://github.com/ecohdeep786/New_Visionary/commit/fee1c7c204d3f65fad904d307ba62d6e8e22c1be) | Retrieval metrics by subject, language and edition |
| [KAN-74](https://visionary-team.atlassian.net/browse/KAN-74) · Testing | [principal-kan-74-criteria-evaluation](https://github.com/ecohdeep786/New_Visionary/commit/0bcdafc9c192804b459d1ba826a3335fa853be59) | [`868698882`](https://github.com/ecohdeep786/New_Visionary/commit/868698882569832be8c7f932b5b6980471ed620e) | evaluation |
| [KAN-89](https://visionary-team.atlassian.net/browse/KAN-89) · Testing | [principal-kan-89-usage-reservation](https://github.com/ecohdeep786/New_Visionary/commit/76263a41e341fd7feb4bc78aab701e729f7e8405) | [`d4276ac0d`](https://github.com/ecohdeep786/New_Visionary/commit/d4276ac0d2272d35f77577f326d5e48d803e5080) | usage-reservation |
| [KAN-116](https://visionary-team.atlassian.net/browse/KAN-116) · Testing | [principal-kan-116-disclosures](https://github.com/ecohdeep786/New_Visionary/commit/aaa9bc18684441770b938a5fa707bd71bd2c29d4) | [`56cb6f24b`](https://github.com/ecohdeep786/New_Visionary/commit/56cb6f24b7169cb72c17e10c0d2c0b5c6aee8539) | disclosure |
| [KAN-119](https://visionary-team.atlassian.net/browse/KAN-119) · Testing | [principal-kan-119-deny-matrix](https://github.com/ecohdeep786/New_Visionary/commit/a37551f5012d4fcc9b30f0deb56edc5e51ce439a) | [`9deaf9a13`](https://github.com/ecohdeep786/New_Visionary/commit/9deaf9a13108a1b67b4a3a1289c6b3b49eb10d38) | Structural denial checklist only |
| [KAN-122](https://visionary-team.atlassian.net/browse/KAN-122) · Testing | [principal-kan-122-build-purity](https://github.com/ecohdeep786/New_Visionary/commit/1b5f9a7da7b932d9fbbe4aeac8c63ac770428db5) | [`f9766c9e1`](https://github.com/ecohdeep786/New_Visionary/commit/f9766c9e1212d5603423075b0583bbd5f4550e9b) | Browser and server bundle checks and source inventory |
| [KAN-134](https://visionary-team.atlassian.net/browse/KAN-134) · Testing | [principal-kan-134-publication](https://github.com/ecohdeep786/New_Visionary/commit/2e9903e44d0304b94d3e097dfa6379f25d3ae0d9) | [`5f78e8c0c`](https://github.com/ecohdeep786/New_Visionary/commit/5f78e8c0cda43a5a8412f96cb69b65d383734fb7) | test_publication.py |
| [KAN-138](https://visionary-team.atlassian.net/browse/KAN-138) · Testing | [principal-kan-138-scoped-collection](https://github.com/ecohdeep786/New_Visionary/commit/78f37c5f14c8f387fb190d6f5248c15d900e1f67) | [`766fafcd3`](https://github.com/ecohdeep786/New_Visionary/commit/766fafcd3395883380077827406d1ae88ae72ceb) | quality-scope |
| [KAN-139](https://visionary-team.atlassian.net/browse/KAN-139) · Testing | [principal-kan-139-durable-change-feeds](https://github.com/ecohdeep786/New_Visionary/commit/f40c9e283e5c8c45d91246eaf4831149dc779929) | [`f6bff027c`](https://github.com/ecohdeep786/New_Visionary/commit/f6bff027c08b8708b18f1d725b1962bc35fff520) | changefeed |
| [KAN-140](https://visionary-team.atlassian.net/browse/KAN-140) · Testing | [principal-kan-140-sync-coordinator](https://github.com/ecohdeep786/New_Visionary/commit/82703fbce98b0550f88d44dcd0ec282c2256b67e) | [`302abd509`](https://github.com/ecohdeep786/New_Visionary/commit/302abd509fb6689d669833cb99644f683965cf56) | Sync coordinator without a live transport |
| [KAN-142](https://visionary-team.atlassian.net/browse/KAN-142) · Testing | [principal-kan-142-capability-scorecard](https://github.com/ecohdeep786/New_Visionary/commit/8c1da120029a5514d1809b28f37e3535eb5a0177) | [`b12bb767e`](https://github.com/ecohdeep786/New_Visionary/commit/b12bb767e5c651d1c6a104072d6f66f20c709313) | scorecard |
| [KAN-143](https://visionary-team.atlassian.net/browse/KAN-143) · Testing | [principal-kan-143-deterministic-aira](https://github.com/ecohdeep786/New_Visionary/commit/bd9da9e2f58f6c421833a22bbda8939c41a8c9ef) | [`dee60eade`](https://github.com/ecohdeep786/New_Visionary/commit/dee60eade8ad0def715e33fcbf72601e728dde3b) | airaflow |
| [KAN-144](https://visionary-team.atlassian.net/browse/KAN-144) · Testing | [principal-kan-144-concept-graph](https://github.com/ecohdeep786/New_Visionary/commit/0ad477d21a0fd5294ad3c523afebf874606f27a0) | [`dd919dabc`](https://github.com/ecohdeep786/New_Visionary/commit/dd919dabcb78e27679786b7555188168a8e69872) | concept-graph |
| [KAN-147](https://visionary-team.atlassian.net/browse/KAN-147) · Testing | [principal-kan-147-review-schedule](https://github.com/ecohdeep786/New_Visionary/commit/6411a4ba7e4a974224154c849dc391f0b2598928) | [`bc755810a`](https://github.com/ecohdeep786/New_Visionary/commit/bc755810a09ad324884564269d439df73ad0bb09) | reviewschedule |
| [KAN-149](https://visionary-team.atlassian.net/browse/KAN-149) · Testing | [principal-kan-149-context-assembly](https://github.com/ecohdeep786/New_Visionary/commit/858f72d87a1622e014dcde168cabae011ff09aab) | [`5087fea39`](https://github.com/ecohdeep786/New_Visionary/commit/5087fea39f49272e86f88b8a8e9b4bd9c1318cc1) | context-assembly |
| [KAN-150](https://visionary-team.atlassian.net/browse/KAN-150) · Testing | [principal-kan-150-scene-registry](https://github.com/ecohdeep786/New_Visionary/commit/bd8568eb4009b90a33e3e48cf6e62b0f781b041e) | [`b2aa3d511`](https://github.com/ecohdeep786/New_Visionary/commit/b2aa3d511bb3a90e64476ec3150d030efe87c713) | scene-protocol |
| [KAN-153](https://visionary-team.atlassian.net/browse/KAN-153) · Testing | [principal-kan-153-offline-learning](https://github.com/ecohdeep786/New_Visionary/commit/ee922cf08382b952bf64d25a63c8dda7b06880f1) | [`5303f3f3b`](https://github.com/ecohdeep786/New_Visionary/commit/5303f3f3bbd903ea770dfc9a1d128f33feaf06eb) | offlinelearning |
| [KAN-154](https://visionary-team.atlassian.net/browse/KAN-154) · Testing | [principal-kan-154-declarative-build](https://github.com/ecohdeep786/New_Visionary/commit/197a6420fde6e3faaa4bb3ede738cbe3be48d4b5) | [`f5b60b6e2`](https://github.com/ecohdeep786/New_Visionary/commit/f5b60b6e26f3418a7e52a587a9e9191c81cdf726) | Declarative activities with a test ledger |
| [KAN-155](https://visionary-team.atlassian.net/browse/KAN-155) · Testing | [principal-kan-155-voice-session](https://github.com/ecohdeep786/New_Visionary/commit/29c95138640b2f62daf5e1bdda70a46f7490d2ab) | [`7acbd3426`](https://github.com/ecohdeep786/New_Visionary/commit/7acbd342698c7177babda06fe11fce04f5a4ccce) | voicesession |
| [KAN-156](https://visionary-team.atlassian.net/browse/KAN-156) · Testing | [principal-kan-156-speech-qualification](https://github.com/ecohdeep786/New_Visionary/commit/b1b3ee83ee8b02f83c767049623a6ea0c1b55b5d) | [`7e123ab9f`](https://github.com/ecohdeep786/New_Visionary/commit/7e123ab9f9a9a912ea01329a64790ec1c7a5d39d) | speechqualification |
| [KAN-159](https://visionary-team.atlassian.net/browse/KAN-159) · Testing | [principal-kan-159-stage-continuity](https://github.com/ecohdeep786/New_Visionary/commit/7affd3ef97828deaf84ca17b8cdc1ed17710bcbe) | [`bf399d223`](https://github.com/ecohdeep786/New_Visionary/commit/bf399d22358ec85699d4a6c94c86ec6fede69907) | stage |
| [KAN-160](https://visionary-team.atlassian.net/browse/KAN-160) · Testing | [principal-kan-160-teacher-learning](https://github.com/ecohdeep786/New_Visionary/commit/20bbee8ccf22d24003611406d488e19e2952db46) | [`cd740a6a9`](https://github.com/ecohdeep786/New_Visionary/commit/cd740a6a909d8b298bac47cc4d1226598e07352e) | coaching |
| [KAN-171](https://visionary-team.atlassian.net/browse/KAN-171) · Testing | [principal-kan-171-seed-dataset-ontology](https://github.com/ecohdeep786/New_Visionary/commit/9830d5eebf7bdd450045b641187cb1059b29f117) | [`a2f9c96d5`](https://github.com/ecohdeep786/New_Visionary/commit/a2f9c96d584c2a9ddb11f1fdc82569801aa017c3) | test_seeddata.py |
| [KAN-172](https://visionary-team.atlassian.net/browse/KAN-172) · Testing | [principal-kan-172-benchmark-registry](https://github.com/ecohdeep786/New_Visionary/commit/1b77c080ce37875449430d4ff6f0469738b6804e) | [`cc7050afb`](https://github.com/ecohdeep786/New_Visionary/commit/cc7050afbbec3b69cbbb35f7c0c7409e70b9a38a) | test_benchmarks.py |
| [KAN-177](https://visionary-team.atlassian.net/browse/KAN-177) · Testing | [principal-kan-177-blind-evaluation](https://github.com/ecohdeep786/New_Visionary/commit/70ae67de48c441f6aedcc066e470bf0d575529a7) | [`5738017c0`](https://github.com/ecohdeep786/New_Visionary/commit/5738017c065562c54d5670b9d1f9f202f3bfd718) | test_blindeval.py |
| [KAN-178](https://visionary-team.atlassian.net/browse/KAN-178) · Testing | [principal-kan-178-model-registry](https://github.com/ecohdeep786/New_Visionary/commit/311428008016204417258c96f8faff308e11dbc4) | [`309c28f7a`](https://github.com/ecohdeep786/New_Visionary/commit/309c28f7aeb56e978d704ab6034a3dfd0e4c9d23) | test_registry.py |
| [KAN-179](https://visionary-team.atlassian.net/browse/KAN-179) · Testing | [principal-kan-179-inference-worker](https://github.com/ecohdeep786/New_Visionary/commit/40513ef297e0449b81a6b4f79a43c8bcf6b46e1b) | [`633cf1bf0`](https://github.com/ecohdeep786/New_Visionary/commit/633cf1bf04afb11622ce829e435d4d3015919dde) | test_serving.py |
| [KAN-181](https://visionary-team.atlassian.net/browse/KAN-181) · Testing | [principal-kan-181-teaching-loop](https://github.com/ecohdeep786/New_Visionary/commit/38dc086a15f473477fc08950bf292144825131e8) | [`1f043b2de`](https://github.com/ecohdeep786/New_Visionary/commit/1f043b2de59c471c7ed57f65d85bb9d14a1bff97) | test_teachingloop.py |
| [KAN-182](https://visionary-team.atlassian.net/browse/KAN-182) · Testing | [principal-kan-182-aira-routing](https://github.com/ecohdeep786/New_Visionary/commit/77913f8f7e50918a6ae514dd3f25a69829752d27) | [`1067b87c7`](https://github.com/ecohdeep786/New_Visionary/commit/1067b87c786ae25b3414ead4755231b3631c6689) | test_routing.py |
| [KAN-183](https://visionary-team.atlassian.net/browse/KAN-183) · Testing | [principal-kan-183-provider-qualification](https://github.com/ecohdeep786/New_Visionary/commit/ea84aeb4fb7b3cb1cbc1bf99548269c29c028350) | [`b908db9bd`](https://github.com/ecohdeep786/New_Visionary/commit/b908db9bdae15ff29d65f116f5437a2e4835c2dc) | test_providers.py |
| [KAN-184](https://visionary-team.atlassian.net/browse/KAN-184) · Testing | [principal-kan-184-ocr-l1-integration](https://github.com/ecohdeep786/New_Visionary/commit/a32d4d4a6cabf9a729e9d91604bb0c2fa9634238) | [`05fed7993`](https://github.com/ecohdeep786/New_Visionary/commit/05fed799380c64c6af8543acc4a9c7431f4b8fb6) | test_ocrintegration.py |
| [KAN-185](https://visionary-team.atlassian.net/browse/KAN-185) · Testing | [principal-kan-185-build-workflow](https://github.com/ecohdeep786/New_Visionary/commit/b5ab9ffccdb48b0b139ed1b68cd5888619952675) | [`0ff5aa6c2`](https://github.com/ecohdeep786/New_Visionary/commit/0ff5aa6c2d4a439e3bc477ec6b067ce7367bc109) | test_buildgen.py |
| [KAN-186](https://visionary-team.atlassian.net/browse/KAN-186) · Testing | [principal-kan-186-shared-intelligence](https://github.com/ecohdeep786/New_Visionary/commit/5f9a5ae6e968fca70afc2fbc0801e5deb7249d7e) | [`7c9d7449e`](https://github.com/ecohdeep786/New_Visionary/commit/7c9d7449e9344f2dda7ccf23f12a7ce374003104) | test_sharedintel.py |
| [KAN-187](https://visionary-team.atlassian.net/browse/KAN-187) · Testing | [principal-kan-187-candidate-pipeline](https://github.com/ecohdeep786/New_Visionary/commit/9df5b64c5309c6bd36193ba24840b267c21c29bf) | [`d71ae7c52`](https://github.com/ecohdeep786/New_Visionary/commit/d71ae7c529b7349d59e0d72b0351c43a10918849) | test_candidates.py |
| [KAN-189](https://visionary-team.atlassian.net/browse/KAN-189) · Testing | [principal-kan-189-impact-evaluation](https://github.com/ecohdeep786/New_Visionary/commit/0f78fb06b4583fa1bc9daa95fd8993c578e1426f) | [`fd59542e7`](https://github.com/ecohdeep786/New_Visionary/commit/fd59542e7f39365473539e3de0dd90c3fc6c8826) | test_impact.py |
| [KAN-190](https://visionary-team.atlassian.net/browse/KAN-190) · Testing | [principal-kan-190-launch-qualification](https://github.com/ecohdeep786/New_Visionary/commit/37d1c303fb08179a668b57ea2b50d3f4ff906421) | [`f4cdb532b`](https://github.com/ecohdeep786/New_Visionary/commit/f4cdb532b3927f8a4f2c2584af21b8ba6b7d571b) | test_launchqual.py |
| [KAN-191](https://visionary-team.atlassian.net/browse/KAN-191) · Testing | [principal-kan-191-daily-deployments](https://github.com/ecohdeep786/New_Visionary/commit/deb2b19b74f5a513ba5109bbe06b0bb8e448a365) | [`4fa7c18e5`](https://github.com/ecohdeep786/New_Visionary/commit/4fa7c18e53f603ab1bb8af5fc7fe526c47ae7a24) | test_operations.py |
| [KAN-192](https://visionary-team.atlassian.net/browse/KAN-192) · Testing | [principal-kan-192-ocr-contract](https://github.com/ecohdeep786/New_Visionary/commit/7a7a923f220c6b0bb4c2c92aeb755f9b6c3512d9) | [`eeff15e61`](https://github.com/ecohdeep786/New_Visionary/commit/eeff15e61558d43cee730cee2c94e84e4bfa1031) | test_ocr.py |
| [KAN-193](https://visionary-team.atlassian.net/browse/KAN-193) · Testing | [principal-kan-193-ocr-benchmark](https://github.com/ecohdeep786/New_Visionary/commit/7228d2b0a6482c00037543b6c70d72d12f394b36) | [`9cfd34a7b`](https://github.com/ecohdeep786/New_Visionary/commit/9cfd34a7b7e830d4ea6fa3cb1e5d7d6f89f77707) | test_ocrbenchmark.py |
| [KAN-194](https://visionary-team.atlassian.net/browse/KAN-194) · Testing | [principal-kan-194-ocr-routing](https://github.com/ecohdeep786/New_Visionary/commit/acc31d51d75f93470f895829822d343b341f6e08) | [`88d43bfd3`](https://github.com/ecohdeep786/New_Visionary/commit/88d43bfd38d37576a4846e837d4a1a7ba1a2d311) | test_ocrouting.py |
| [KAN-195](https://visionary-team.atlassian.net/browse/KAN-195) · Testing | [principal-kan-195-ocr-acceptance](https://github.com/ecohdeep786/New_Visionary/commit/1d9fa81b0a14495fb7aa3ac411b2395659c883d5) | [`76b2fb9cc`](https://github.com/ecohdeep786/New_Visionary/commit/76b2fb9ccf7e13ea095c688971097cc2bff20117) | test_ocracceptance.py |
| [KAN-196](https://visionary-team.atlassian.net/browse/KAN-196) · Testing | [principal-kan-196-goals-planning](https://github.com/ecohdeep786/New_Visionary/commit/a16e5f516cbaa6ee26e73f97a9e1e4cff60cff7a) | [`a57c7dc1b`](https://github.com/ecohdeep786/New_Visionary/commit/a57c7dc1b2bb56961d2fcc5c888f8befa87f5b42) | test_goals.py |
| [KAN-197](https://visionary-team.atlassian.net/browse/KAN-197) · Testing | [principal-kan-197-memory](https://github.com/ecohdeep786/New_Visionary/commit/d5f8c86f240666c394e8d85819931517227124ca) | [`7c9340132`](https://github.com/ecohdeep786/New_Visionary/commit/7c9340132b1f6dae16f2f7523b7f7b652351cc3f) | test_memory.py |
| [KAN-198](https://visionary-team.atlassian.net/browse/KAN-198) · Testing | [principal-kan-198-corrections](https://github.com/ecohdeep786/New_Visionary/commit/60b20962d50741b68d0ffbe04597a10efe758944) | [`325ff784e`](https://github.com/ecohdeep786/New_Visionary/commit/325ff784e76216a4590b27c25bc747c72a3adb03) | test_corrections.py |
| [KAN-199](https://visionary-team.atlassian.net/browse/KAN-199) · Testing | [principal-kan-199-adaptive-planning](https://github.com/ecohdeep786/New_Visionary/commit/9fce53c3dc10bac54a47fbf7d0253638fd7d876a) | [`ba29591d5`](https://github.com/ecohdeep786/New_Visionary/commit/ba29591d564b2529fd523f13f654bf025fd9d3ab) | test_planning.py |
| [KAN-201](https://visionary-team.atlassian.net/browse/KAN-201) · Testing | [principal-kan-201-personal-adaptation](https://github.com/ecohdeep786/New_Visionary/commit/6f9ce8e354768500bbbf2a855982d781b13a4524) | [`3edc6db0e`](https://github.com/ecohdeep786/New_Visionary/commit/3edc6db0efaf813721ebd705283339b070495209) | test_adaptation.py |
| [KAN-202](https://visionary-team.atlassian.net/browse/KAN-202) · Testing | [principal-kan-202-resumable-goals](https://github.com/ecohdeep786/New_Visionary/commit/72bc2ea3cdb0b445e6531fb965b8bbc3dc97c10f) | [`bcf06f602`](https://github.com/ecohdeep786/New_Visionary/commit/bcf06f602f6c3619e9e25c3da3ff4a8be0e6380c) | test_longgoals.py |
| [KAN-203](https://visionary-team.atlassian.net/browse/KAN-203) · Testing | [principal-kan-203-two-mode-launch](https://github.com/ecohdeep786/New_Visionary/commit/ffeaa954bd9af36ba03a3aa06b65f116efd68d10) | [`1a7c2f2fc`](https://github.com/ecohdeep786/New_Visionary/commit/1a7c2f2fcd4c923a101f2a9589afb053208effaa) | test_launchgate.py |
| [KAN-204](https://visionary-team.atlassian.net/browse/KAN-204) · Testing | [principal-kan-204-prelaunch-readiness](https://github.com/ecohdeep786/New_Visionary/commit/b1d5f264a4ffb7763cefc2c6aefceb6b37947e68) | [`3a0828f81`](https://github.com/ecohdeep786/New_Visionary/commit/3a0828f81d5fbb72ba32cce6ed24a9aa450fdb67) | test_prelaunch.py |
| [KAN-207](https://visionary-team.atlassian.net/browse/KAN-207) · Testing | [principal-kan-207-research-gate](https://github.com/ecohdeep786/New_Visionary/commit/e04466c165495d40a3d5a7af45f3190f7aca5704) | [`a84ea856a`](https://github.com/ecohdeep786/New_Visionary/commit/a84ea856a3a07080f8ee6aab0b0c819558ba0a78) | Research measurements and signoff checks |

## Retained branches

These heads contain distinct history or local work. The inventory includes 66 names with remote branches and 29 local-only names. A related commit is evidence of newer work in the integration branch, not proof that the whole former implementation is equivalent. Compare the remaining behavior with the current product before retirement.

- Preserve the uncommitted changes in the older live-product checkout. Reconcile its migration numbers against the integrated migrations before porting changes.
- Keep the current reading-history protection. The earlier Progress branch allows replacement of unconfirmed data. Verify the current saved place on a second device before closing [PR 124](https://github.com/ecohdeep786/New_Visionary/pull/124).
- File work overlaps the two integrations at `a1f744ff6` and `123cadf97`. Compare the outstanding behavior against the current File tests before importing any old UI.
- Review branches and interrupted archives preserve findings. Their existence does not indicate approval. Older contract branches can contain stacked changes to unrelated services.

| Branch | Jira | Original local / remote tips | Related integration work |
| --- | --- | --- | --- |
| backup/fap94-intervening-a446861d | [FAP-94](https://visionary-team.atlassian.net/browse/FAP-94) · Done | `a446861d5` · local only | — |
| codex/academy-syllabus-staging | — | `a45a7e995` · local only | — |
| codex/archive-kan-41-interrupted-rework-20261106 | [KAN-41](https://visionary-team.atlassian.net/browse/KAN-41) · In Progress | `828c9ff36` | [`990bf27bd`](https://github.com/ecohdeep786/New_Visionary/commit/990bf27bddbb5df961496c6a9b04a1c6701ddfd2) |
| codex/deepseek-kan-40-data-consent | [KAN-40](https://visionary-team.atlassian.net/browse/KAN-40) · In Progress | `78add3c31` | [`ba0030855`](https://github.com/ecohdeep786/New_Visionary/commit/ba0030855692a19219e0a766c1804e19825755f9) |
| codex/deepseek-kan-59-file-security | [KAN-59](https://visionary-team.atlassian.net/browse/KAN-59) · Testing | `f36e8cb38` | [`c3e5ee4f0`](https://github.com/ecohdeep786/New_Visionary/commit/c3e5ee4f0a7cc4dd3d9a7543b0294653c4f559b5) |
| codex/file-access | — | `a33fe5570` · local only | — |
| codex/file-batch-verification | — | `8db27fb97` · local only | — |
| codex/file-bulk-share | — | `50e646ea3` · local only | — |
| codex/file-classwork | — | `50d72bf68` · local only | — |
| codex/file-copy | — | `f809f4750` · local only | — |
| codex/file-finder | — | `6408296ba` · local only | — |
| codex/file-home-data | — | `aa7417775` · local only | — |
| codex/file-local-data | — | `a34981d88` · local only | — |
| codex/file-local-date-filters | — | `40c7d0c4e` · local only | — |
| codex/file-local-preview | — | `46c447183` · local only | — |
| codex/file-media | — | `de7c042e2` · local only | — |
| codex/file-move-review | — | `0d9a21b19` · local only | — |
| codex/file-organization | — | `8b4dc598d` · local only | — |
| codex/file-preferences | — | `d9471d376` · local only | — |
| codex/file-qa | — | `d6b517374` · local only | — |
| codex/file-qa-move | — | `487a50d9e` · local only | — |
| codex/file-qa-move-check | — | `8330b7f39` · local only | — |
| codex/file-qa-requests | — | `1553bce20` · local only | — |
| codex/file-qa-share-people | — | `d6a88bf22` · local only | — |
| codex/file-qa-undo | — | `67c5836e2` · local only | — |
| codex/file-requests | — | `e27a07aa1` · local only | — |
| codex/file-review | — | `865b19d72` · local only | — |
| codex/file-student | — | `873152548` · local only | — |
| codex/file-today | — | `240b03003` · local only | — |
| codex/file-trash-guards | — | `d9bb872de` · local only | — |
| codex/file-visibility | — | `28936e2c6` · local only | — |
| codex/kan-217-learning-progress | [KAN-217](https://visionary-team.atlassian.net/browse/KAN-217) · In Progress | `19929982a` | [`b521511cf`](https://github.com/ecohdeep786/New_Visionary/commit/b521511cff219c7450b41aa53750b1b921bfad97) |
| codex/principal-kan-100-role-screen-adapters | [KAN-100](https://visionary-team.atlassian.net/browse/KAN-100) · Testing | `9158245e7` | [`9b3917b41`](https://github.com/ecohdeep786/New_Visionary/commit/9b3917b415878d8d836ad5dbb92e165e18ef0f6c) |
| codex/principal-kan-101-entitlement-reconciliation | [KAN-101](https://visionary-team.atlassian.net/browse/KAN-101) · Testing | `c072b2827` | — |
| codex/principal-kan-111-privacy-export | [KAN-111](https://visionary-team.atlassian.net/browse/KAN-111) · Testing | `97523406a` | [`c61edb805`](https://github.com/ecohdeep786/New_Visionary/commit/c61edb8057f9a975cddfefaa75bd9753846ec81a) |
| codex/principal-kan-112-consent-ledger | [KAN-112](https://visionary-team.atlassian.net/browse/KAN-112) · Testing | `ee1a8345b` | [`775fad7bd`](https://github.com/ecohdeep786/New_Visionary/commit/775fad7bd65653c38e4b27ffcedfaa39f550fd31) |
| codex/principal-kan-113-consent-policies | [KAN-113](https://visionary-team.atlassian.net/browse/KAN-113) · Testing | `92affd196` | — |
| codex/principal-kan-114-support-cases | [KAN-114](https://visionary-team.atlassian.net/browse/KAN-114) · Testing | `fbe75a075` | — |
| codex/principal-kan-115-retention-verification | [KAN-115](https://visionary-team.atlassian.net/browse/KAN-115) · Testing | `28e1c31b1` | — |
| codex/principal-kan-132-sandbox-policy | [KAN-132](https://visionary-team.atlassian.net/browse/KAN-132) · Testing | `5f688cd10` | — |
| codex/principal-kan-133-preview-sandbox | [KAN-133](https://visionary-team.atlassian.net/browse/KAN-133) · Testing | `33e2b6366` | — |
| codex/principal-kan-141-cache-policy | [KAN-141](https://visionary-team.atlassian.net/browse/KAN-141) · Testing | `4f54e76c6` | [`0f7254867`](https://github.com/ecohdeep786/New_Visionary/commit/0f7254867f57daebda4b4d386546db90d919a02b) |
| codex/principal-kan-148-timed-assessment | [KAN-148](https://visionary-team.atlassian.net/browse/KAN-148) · Testing | `38d12d117` / `b01b3a43c` | — |
| codex/principal-kan-151-safeguarding | [KAN-151](https://visionary-team.atlassian.net/browse/KAN-151) · Testing | `f255b0fae` | — |
| codex/principal-kan-158-equity-continuity | [KAN-158](https://visionary-team.atlassian.net/browse/KAN-158) · Testing | `c59b839eb` | — |
| codex/principal-kan-170-supplychain-security | [KAN-170](https://visionary-team.atlassian.net/browse/KAN-170) · Testing | `70b884c34` | [Supporting module](https://github.com/ecohdeep786/New_Visionary/commit/b9cc3613082b18e168fb28d7b1737ffabd3fbad7) |
| codex/principal-kan-173-pedagogy-scm-baselines | [KAN-173](https://visionary-team.atlassian.net/browse/KAN-173) · Testing | `6a6479f97` | [Supporting module](https://github.com/ecohdeep786/New_Visionary/commit/e46179d7aa56408834a14297d7a39a72d5a2275d) |
| codex/principal-kan-174-scm-features | [KAN-174](https://visionary-team.atlassian.net/browse/KAN-174) · Testing | `d73c0ec6e` | [Supporting module](https://github.com/ecohdeep786/New_Visionary/commit/4daa6cf073f3cda9033aa1123bc1dbaab9b6b4ca) |
| codex/principal-kan-175-tiny-d1-architecture | [KAN-175](https://visionary-team.atlassian.net/browse/KAN-175) · Testing | `e4dd85708` | [Supporting module](https://github.com/ecohdeep786/New_Visionary/commit/6869b0cdd27c8491de67c3445583df5a8b6dcd57) |
| codex/principal-kan-176-tiny-d1-training | [KAN-176](https://visionary-team.atlassian.net/browse/KAN-176) · Testing | `020a76192` | — |
| codex/principal-kan-180-evidence-connector | [KAN-180](https://visionary-team.atlassian.net/browse/KAN-180) · Testing | `8581b5e3f` | — |
| codex/principal-kan-188-stack-hardening | [KAN-188](https://visionary-team.atlassian.net/browse/KAN-188) · Testing | `6566f81ec` | [Supporting module](https://github.com/ecohdeep786/New_Visionary/commit/87d872f21ab15d7edc67b5c6b9ca09d780633418) |
| codex/principal-kan-205-okf-adapter | [KAN-205](https://visionary-team.atlassian.net/browse/KAN-205) · Testing | `7ab78eb7d` | — |
| codex/principal-kan-64-retrieval-gate | [KAN-64](https://visionary-team.atlassian.net/browse/KAN-64) · Testing | `cf2ab5489` | [`ec116249c`](https://github.com/ecohdeep786/New_Visionary/commit/ec116249ccc523e22abe36a46e6e4ff93c4c58d1) |
| codex/principal-kan-66-media-delivery | [KAN-66](https://visionary-team.atlassian.net/browse/KAN-66) · Testing | `0e03a169d` | [`18223a446`](https://github.com/ecohdeep786/New_Visionary/commit/18223a446b7baa83f2bf8c8b7ea348b82b6b8caf) |
| codex/principal-kan-67-learning-sessions | [KAN-67](https://visionary-team.atlassian.net/browse/KAN-67) · Testing | `2cdfe1e57` | [`ec0760940`](https://github.com/ecohdeep786/New_Visionary/commit/ec07609408da12bc69c94f22e5a40b2812d79906) |
| codex/principal-kan-68-attempt-persistence | [KAN-68](https://visionary-team.atlassian.net/browse/KAN-68) · Testing | `39e59493a` | [`72878a698`](https://github.com/ecohdeep786/New_Visionary/commit/72878a69855d1ed7c09411a018d3ac0e32bc585d) |
| codex/principal-kan-69-mastery-projections | [KAN-69](https://visionary-team.atlassian.net/browse/KAN-69) · Testing | `5871f6ac0` | [`fa8b9579a`](https://github.com/ecohdeep786/New_Visionary/commit/fa8b9579a7f9e905d0ae99d01a432244fce3834a) |
| codex/principal-kan-70-daily-plan | [KAN-70](https://visionary-team.atlassian.net/browse/KAN-70) · Testing | `be0fc680d` | [`3a39d4d00`](https://github.com/ecohdeep786/New_Visionary/commit/3a39d4d00e7a10d336941ef664d80c0cd22241f2) |
| codex/principal-kan-71-conversation-state | [KAN-71](https://visionary-team.atlassian.net/browse/KAN-71) · Testing | `76ec55bcd` | [`35961e629`](https://github.com/ecohdeep786/New_Visionary/commit/35961e62999d29742749d1f6345531ec745ea5ae) |
| codex/principal-kan-72-change-cursors | [KAN-72](https://visionary-team.atlassian.net/browse/KAN-72) · Testing | `1436eb7a9` | [`b4a3a2f66`](https://github.com/ecohdeep786/New_Visionary/commit/b4a3a2f6638905ac5d9181cd6625883a6b96480d) |
| codex/principal-kan-73-journey-verify | [KAN-73](https://visionary-team.atlassian.net/browse/KAN-73) · Testing | `a70b87d5f` | — |
| codex/principal-kan-76-draft-recovery | [KAN-76](https://visionary-team.atlassian.net/browse/KAN-76) · Testing | `b21a930d9` | [`f753e5135`](https://github.com/ecohdeep786/New_Visionary/commit/f753e51353d69712911e1e7765b94eb25d57d700) |
| codex/principal-kan-77-guided-briefs | [KAN-77](https://visionary-team.atlassian.net/browse/KAN-77) · Testing | `40c523822` | — |
| codex/principal-kan-78-durable-runs | [KAN-78](https://visionary-team.atlassian.net/browse/KAN-78) · Testing | `ee78aa447` | [`05ba41050`](https://github.com/ecohdeep786/New_Visionary/commit/05ba410509a5f0ff7111b281a45da713e7628c42) |
| codex/principal-kan-79-revision-export | [KAN-79](https://visionary-team.atlassian.net/browse/KAN-79) · Testing | `be0846960` | — |
| codex/principal-kan-80-explicit-sharing | [KAN-80](https://visionary-team.atlassian.net/browse/KAN-80) · Testing | `8f3427856` | — |
| codex/principal-kan-81-completion-criteria | [KAN-81](https://visionary-team.atlassian.net/browse/KAN-81) · Testing | `2bdfacc9d` | [`d19024f95`](https://github.com/ecohdeep786/New_Visionary/commit/d19024f9543572a328993291b73d010413ce966d) |
| codex/principal-kan-82-adapter-proofs | [KAN-82](https://visionary-team.atlassian.net/browse/KAN-82) · Testing | `35383a5e2` | [`284b7b2d1`](https://github.com/ecohdeep786/New_Visionary/commit/284b7b2d1146d2a666fcce2bff8502ac325b461b) |
| codex/principal-kan-83-api-benchmark | [KAN-83](https://visionary-team.atlassian.net/browse/KAN-83) · Testing | `029cda0fb` | — |
| codex/principal-kan-84-provider-scope | [KAN-84](https://visionary-team.atlassian.net/browse/KAN-84) · Testing | `d1bbac054` | — |
| codex/principal-kan-86-conversation-ownership | [KAN-86](https://visionary-team.atlassian.net/browse/KAN-86) · Testing | `cf1f632a4` | [`22235c796`](https://github.com/ecohdeep786/New_Visionary/commit/22235c7967143d76aa668269e7454995a822c8f8) |
| codex/principal-kan-87-cache-key-rework | [KAN-87](https://visionary-team.atlassian.net/browse/KAN-87) · Testing | `ec4a75ed4` | — |
| codex/principal-kan-88-ml-output-gate | [KAN-88](https://visionary-team.atlassian.net/browse/KAN-88) · Testing | `1c44cda79` | — |
| codex/principal-kan-90-deadline-reconciliation | [KAN-90](https://visionary-team.atlassian.net/browse/KAN-90) · Testing | `c3e96cf4d` | [`209f21dcc`](https://github.com/ecohdeep786/New_Visionary/commit/209f21dccc9e1d92e6228b9a129879c9c0a72e3c) |
| codex/principal-kan-91-redaction-resilience | [KAN-91](https://visionary-team.atlassian.net/browse/KAN-91) · Testing | `df5c2f52d` | [`ffb6be0e7`](https://github.com/ecohdeep786/New_Visionary/commit/ffb6be0e75b8691e554ed29620e3cc54063cb89b) |
| codex/principal-kan-92-multimodal-schemas | [KAN-92](https://visionary-team.atlassian.net/browse/KAN-92) · Testing | `9d263c023` | [`6fbef8256`](https://github.com/ecohdeep786/New_Visionary/commit/6fbef8256d00ed1b13479df0bac17868798f21eb) |
| codex/principal-kan-93-classroom-roles | [KAN-93](https://visionary-team.atlassian.net/browse/KAN-93) · Testing | `22d421e01` | — |
| codex/principal-kan-94-assignment-publication | [KAN-94](https://visionary-team.atlassian.net/browse/KAN-94) · Testing | `87b0be9e9` | [`4a74fa820`](https://github.com/ecohdeep786/New_Visionary/commit/4a74fa820ee74ca6143cbd2d6c1feac898f53a0c) |
| codex/principal-kan-95-submission-grading | [KAN-95](https://visionary-team.atlassian.net/browse/KAN-95) · Testing | `b5d5b054e` | [`ff56c11eb`](https://github.com/ecohdeep786/New_Visionary/commit/ff56c11ebddacaca1adecb223caa885fcefe9e10) |
| codex/principal-kan-96-guardian-grants | [KAN-96](https://visionary-team.atlassian.net/browse/KAN-96) · Testing | `35f847a40` | [`4a74fa820`](https://github.com/ecohdeep786/New_Visionary/commit/4a74fa820ee74ca6143cbd2d6c1feac898f53a0c) |
| codex/principal-kan-97-professional-records | [KAN-97](https://visionary-team.atlassian.net/browse/KAN-97) · Testing | `449aa922e` | — |
| codex/principal-kan-98-org-membership | [KAN-98](https://visionary-team.atlassian.net/browse/KAN-98) · Testing | `229bb7839` | — |
| codex/principal-kan-99-authorized-reports | [KAN-99](https://visionary-team.atlassian.net/browse/KAN-99) · Testing | `9d15ec38c` | — |
| codex/principal-kan-review-index-final | — | `69e64955e` | — |
| codex/qa-review-kan-110-policy-rework | [KAN-110](https://visionary-team.atlassian.net/browse/KAN-110) · Testing | `67bb19ad5` | — |
| codex/qa-review-kan-29-coverage | [KAN-29](https://visionary-team.atlassian.net/browse/KAN-29) · Testing | `511f667b3` | [`4c0647579`](https://github.com/ecohdeep786/New_Visionary/commit/4c06475791ea8fb27016bc053682e932b0d363d8) |
| codex/qa-review-kan-39-invitation-authority | [KAN-39](https://visionary-team.atlassian.net/browse/KAN-39) · In Progress | `f34b5d170` | [`f6187d36b`](https://github.com/ecohdeep786/New_Visionary/commit/f6187d36b20d8bceb2872f92356a82dbbca568c4) |
| codex/qa-review-kan-39-transaction-rework | [KAN-39](https://visionary-team.atlassian.net/browse/KAN-39) · In Progress | `14f4dfea6` | [`f6187d36b`](https://github.com/ecohdeep786/New_Visionary/commit/f6187d36b20d8bceb2872f92356a82dbbca568c4) |
| codex/qa-review-kan-40-connected-consent | [KAN-40](https://visionary-team.atlassian.net/browse/KAN-40) · In Progress | `43a96f686` | [`ba0030855`](https://github.com/ecohdeep786/New_Visionary/commit/ba0030855692a19219e0a766c1804e19825755f9) |
| codex/qa-review-kan-41-durable-commands | [KAN-41](https://visionary-team.atlassian.net/browse/KAN-41) · In Progress | `f651c9e37` | [`990bf27bd`](https://github.com/ecohdeep786/New_Visionary/commit/990bf27bddbb5df961496c6a9b04a1c6701ddfd2) |
| codex/qa-review-kan-58-corrected | [KAN-58](https://visionary-team.atlassian.net/browse/KAN-58) · In Progress | `ada05850d` | [`97c0cf198`](https://github.com/ecohdeep786/New_Visionary/commit/97c0cf19882179e8bf2f3e427ca99313bd9f4ebc) |
| codex/qa-review-kan-58-durable-downloads | [KAN-58](https://visionary-team.atlassian.net/browse/KAN-58) · In Progress | `3e7577ae9` | [`97c0cf198`](https://github.com/ecohdeep786/New_Visionary/commit/97c0cf19882179e8bf2f3e427ca99313bd9f4ebc) |
| codex/visionary-category-audit | — | `baf4dc67b` · local only | — |
| codex/visionary-live-product | — | `0c09c76cc` / `7997702b1` | — |
