# KAN-207 | Independent review of the R0 research proposal

**Decision pending.** Version 2 describes isolated research. No research input, trained checkpoint, live recommendation, hosted capability or release has been approved. A successful contract check leaves `researchReady` and `gateAccepted` false.

Review the original branch `codex/principal-kan-207-research-gate` against base `dc1b3da62ab34bada93328c27a40963bdb698ec7`. The [original handoff](https://github.com/ecohdeep786/New_Visionary/blob/8a4e5e16505e2ea3d6d7770117b6cd7cb1555201/visionary-app/docs/architecture/delivery/KAN207_RESEARCH_GATE_REVIEW.md), the candidate at `8a4e5e16` and the six historical tests describe version 1. Keep those records as history. The version 2 checks and all signoffs need fresh evidence at the reviewed revision.

## Contract under review

- [Manifest](../../../ml/vats/research-gate/manifest.json) records the seven VATS capabilities under AIRA, the proposed offline CPU environment and the private inventory. The only permitted activity here is local validation. No private sources, model licenses, production credentials, accounts, learner data or company records are included.
- [Capability matrix](../../../ml/vats/research-gate/capability-matrix.json) covers Teach/Learn and standalone Build across five roles. Ask and Practice support the journeys. English is required. Hindi and Bengali remain expansion work. Voice and English OCR remain required and unverified. KAN-29 and KAN-144 own coverage by class, board, year, source and edition. KAN-169 and KAN-203 must reconcile released coverage and explicit gaps.
- [Measurement plan](../../../ml/vats/research-gate/measurement-plan.json) separates independent labels, observed learner outcomes and causal benefit. The engineering figures come from KAN-207 as feasibility proposals. KAN-172 owns the numerical thresholds, split manifests and sample rationale before hidden evaluation. An inconclusive slice stays unresolved.

## Reproduce the check

From a clean `visionary-app/` checkout, use Node 24 with the reviewed no-listener preload. Set `$guard` to its absolute file URL and `$pythonVersion` to the independently observed local Python version in `major.minor.patch` form. Use the preload in `scripts/test-without-listeners.mjs`. The check does not install dependencies, start services, spawn tools, write private evidence or contact a provider.

```powershell
if (git status --porcelain) { throw 'Review a clean checkout.' }
$revision = git rev-parse HEAD
node --import $guard --test --test-isolation=none ml/vats/research-gate/research-gate.test.mjs
if ($LASTEXITCODE) { throw 'Contract tests failed.' }
node --import $guard ml/vats/research-gate/smoke.mjs $revision $pythonVersion
if ($LASTEXITCODE) { throw 'Review the failed check IDs.' }
```

The smoke report prints the running Node version and hashes of all six files. The revision and Python version are operator inputs. The runner checks their format and version floor. Independently verify the clean revision, installed tools and file digests before retaining the report in approved private storage. Keep the previous evidence intact. Record any failure, the command output and the precise reviewed commit in the handoff. Never send hidden cases, credentials or weights to public Git.

## Evidence still required

| Independent reviewer | Evidence for the decision | Current decision |
| --- | --- | --- |
| Model | Verify the Tiny-D1 task and baselines, checkpoint inventory, model licenses, reference machine, compute limits and cost authority. | Pending |
| Data | Verify privacy and admission, approved private locations, access and retention controls, and current author or license evidence for every selected original and purpose. | Pending |
| Evaluation | Name metric owners and the independent custodian. Review endpoint definitions, suitable feasibility proposals, action limits, deny cases and outcome separation. | Pending |

The source inventory is empty. A license label or a public listing cannot establish permission. The data owner must verify a current receipt, including its issuer, authenticity, original digest, source revision, purpose and withdrawal state. The standalone check has no rights authority and refuses supplied rows. Only the tests use synthetic decisions. Collect real evidence separately before admission.

Before acceptance, agree on supported deployment stacks and product categories. Identify the evidence required for each Build stage and each role. A generated file does not demonstrate deployment. Keep direct Build independent of a course, make learning optional, and protect assessment answers. Check recovery against the actual saved revision and corrections. Keep permission changes, artifact success and learner understanding separate.

## Record the outcome

Each reviewer records their name, date, exact commit, evidence references, scope, unresolved issues and decision. The implementer cannot self-sign. Visionary Founder owns the decision. Record changes on the same branch and obtain renewed review if a file changes. Record the accepted dev revision, integration checks and actual Jira transition separately. This package grants no approval.

R0 has no native predecessor. KAN-171 and KAN-172 do not have to finish for R0. After acceptance, check each task's own prerequisites. KAN-170 controls artifact security before training. KAN-169 gates live integration, KAN-186 and KAN-203 cover connected product verification, and KAN-190 and KAN-130 govern release. No experiment, paid work or rollout starts automatically.
