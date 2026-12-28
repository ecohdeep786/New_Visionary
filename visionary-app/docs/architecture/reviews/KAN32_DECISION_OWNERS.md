# KAN-32 / SCOPE-05 — decision owners and open gates

24 October 2026. Prepared by the Codex backend executor from accepted dev `43ce3f5a12f6f541ee89603bfc24d43c87a7630c` on `codex/codex-kan-32-policy-owners`.

**28 December 2026 · Seven primary nominations recorded.** The incident backup
and independent security/QA release reviewer remain open. Keep KAN-32 in
Testing until the outstanding assignments and acceptance evidence are reviewed.
No source licence, provider use, policy, commercial launch or production
change is approved here.

## Current nomination register

The requester named one person for all seven primary responsibilities.
The [named KAN-32 receipt](https://visionary-team.atlassian.net/browse/KAN-32?focusedCommentId=11163)
holds the identity for each version 1 nomination below. Keep contact details
out of this public repository. The date records the nomination. It does not
certify the person's availability or any substantive decision.

| Receipt | Responsibility | Nomination on 28 December 2026 | Remaining evidence |
| --- | --- | --- | --- |
| OWN-01 v1 | Content rights and publication | Nominated | [KAN-29](https://visionary-team.atlassian.net/browse/KAN-29?focusedCommentId=11164) records unknown rights. Obtain grants by edition, language, audience and permitted use before publication. |
| OWN-02 v1 | Privacy, retention and deletion | Nominated | Approve purpose, access, exceptions and retention by data class. |
| OWN-03 v1 | Model and provider data use | Nominated | Document permitted purposes, provider terms and retention. |
| OWN-04 v1 | Billing and commercial decisions | Nominated | Review merchant terms, settlement, refunds and disclosures. |
| OWN-05 v1 | Admission, guardian links and safeguarding | Nominated | Verify admission rules, escalation routes and coverage. |
| OWN-06 v1 | Incident commander | Nominated | **Backup unassigned.** Confirm coverage, availability and handoff. |
| OWN-07 v1 | Product release acceptance | Nominated | Obtain independent review, readiness evidence and a separate release decision. |
| OWN-08 | Independent security/QA release reviewer | **Unassigned** | Obtain a named independent reviewer and their acceptance. Engineering review of this document cannot fill this role. |

Record a successor receipt on reassignment, withdrawal or loss of availability.
Until then, no delegate or backup is inferred. Existing policy and operational
gates below continue to apply. The [October review](KAN32_INDEPENDENT_REVIEW.md)
covers only the original preparation.

## Evidence and boundaries by role

| ID | Accountable role | Decision/evidence the owner must obtain | Existing downstream gate | Current boundary while unresolved |
| --- | --- | --- | --- | --- |
| OWN-01 | Content rights and source publication approver | Exact source/provider/version/language, permitted audiences and uses, publication/withdrawal receipt; explicit rights for ingestion, embeddings, derivatives, embeds and downloaded packs | [KAN-29](https://visionary-team.atlassian.net/browse/KAN-29), [KAN-60](https://visionary-team.atlassian.net/browse/KAN-60), [KAN-66](https://visionary-team.atlassian.net/browse/KAN-66), [KAN-153](https://visionary-team.atlassian.net/browse/KAN-153) | No new released source, generated official syllabus, public publishing or inferred rights from a sample file |
| OWN-02 | Privacy, retention and deletion approver | Purpose/minimization/access/retention by data class; explicit deletion authority, export scope, legal-hold exceptions and tombstone-aware restore procedure | [KAN-110](https://visionary-team.atlassian.net/browse/KAN-110), [KAN-111](https://visionary-team.atlassian.net/browse/KAN-111), [KAN-112](https://visionary-team.atlassian.net/browse/KAN-112), [KAN-116](https://visionary-team.atlassian.net/browse/KAN-116) | Retain existing keep-data instruction; no new automatic TTL, purge, account/history reset or destructive test on protected records |
| OWN-03 | Model/provider data-purpose approver | Named provider/model and purpose, permitted input/output classes, region and retention settings, contractual evidence, subprocessors/fallback review and separate evaluation/training eligibility | [KAN-84](https://visionary-team.atlassian.net/browse/KAN-84), [KAN-138](https://visionary-team.atlassian.net/browse/KAN-138), [KAN-116](https://visionary-team.atlassian.net/browse/KAN-116) | No new learner-data routing, raw-dialogue/feedback training, automatic model promotion or unreviewed fallback |
| OWN-04 | Billing and commercial approver | Merchant/live-mode authorization, current prices/currency/recurrence/benefits, refund/cancellation/tax/invoice terms, reconciliation and required disclosures; separately approved marketplace/KYC/payout terms if ever in scope | [KAN-116](https://visionary-team.atlassian.net/browse/KAN-116), [KAN-130](https://visionary-team.atlassian.net/browse/KAN-130), existing billing implementation gates | Preserve connected test billing. No live-money enablement, new commercial terms, tax-invoice claim, referral reward or creator payout |
| OWN-05 | Admission, guardian relationship and safeguarding approver | Released age/category/locale boundaries, verified relationship/consent rules, current source eligibility, reviewed support content and actual escalation recipient/channel; misuse and false-positive/negative review | [KAN-29](https://visionary-team.atlassian.net/browse/KAN-29), [KAN-31](https://visionary-team.atlassian.net/browse/KAN-31), [KAN-110](https://visionary-team.atlassian.net/browse/KAN-110), [KAN-151](https://visionary-team.atlassian.net/browse/KAN-151) | Unsupported admission stays unavailable; a paid family plan or asserted role supplies no guardian/learning-data permission; no automatic disclosure to an alleged abuser |
| OWN-06 | Incident commander and named operational backup | Restricted report/triage channel, severity and escalation criteria, coverage/handoff, scoped staff access with reason/audit, secret rotation and response/rollback rehearsal; owner accepts actual coverage | [KAN-114](https://visionary-team.atlassian.net/browse/KAN-114), [KAN-129](https://visionary-team.atlassian.net/browse/KAN-129), [KAN-51](https://visionary-team.atlassian.net/browse/KAN-51) | Feedback is not an emergency channel; no advertised on-call coverage, unrestricted operator dump or default impersonation |
| OWN-07 | Product release acceptor | Exact released cohort/source/role/language, provider/privacy/commercial and educational evidence, limitations and explicit stop/rollback decision | [KAN-127](https://visionary-team.atlassian.net/browse/KAN-127), [KAN-130](https://visionary-team.atlassian.net/browse/KAN-130), [KAN-131](https://visionary-team.atlassian.net/browse/KAN-131) | Dev integration and green CI do not authorize main promotion, production deployment, feature launch or expansion |
| OWN-08 | Independent security/QA release reviewer | Exact implementation SHA, relevant negative/integration/hosted checks, dependency/image/access review and recovery evidence; written decision by someone other than the implementer | [KAN-129](https://visionary-team.atlassian.net/browse/KAN-129), [KAN-130](https://visionary-team.atlassian.net/browse/KAN-130) | No implementer self-approval; an agent review does not replace an accountable human/product decision |

## Existing decisions and what they establish

| Evidence inspected at this base | Established boundary | Still missing |
| --- | --- | --- |
| [Backend launch checklist, SCOPE-05 and P10/P12](../BACKEND_LAUNCH_CHECKLIST.md) | Named ownership, purpose/retention approval, supported admission, operational responders and final release acceptance are required. Existing keep-data instruction prohibits automatic purges as a shortcut. | Named people, accepted policies by class, operational coverage and release receipts |
| [Lifelong contract](../../../integration/LIFELONG_EDUCATION_CONTRACT.md) | Verified UID remains the person key; onboarding facts are self-report, not membership/guardian proof. Model-context bounds and billing lapse do not erase durable history/artifacts. | Accepted source/mapping/admission and summary-purpose rules; owning-store implementation and connected evidence |
| [VATS contract](../../../integration/VATS_CONTRACT.md) | ML produces bounded proposals; server retains authority/commit. Feedback/evaluation/training/deployment are separate purposes; hashing UID is not anonymization. | Provider/data-purpose acceptance and qualified connected model behavior |
| [Feedback contract](../../../integration/FEEDBACK_CONTRACT.md) | Account-owned feedback is not a support case, emergency channel, training consent or permission for staff/guardian/teacher/payer access. No automatic Jira submission or TTL/purge. | Accepted triage/support procedure, staff access/audit and retention/export/disclosure policy |
| [Payment contract](../../../integration/PAYMENTS_CONTRACT.md) and [provider guard](../../../backend/upstream/backend/src/billing/razorpay.provider.ts) | Existing connected integration is explicitly test-only; verified provider records govern test benefits. Payment data entry stays with the provider. A family benefit is not learning/guardian authority. | Live merchant/provider acceptance, commercial/tax/refund/disclosure decisions and broader release evidence |
| [Production recovery guidance](../../../infrastructure/gcp/README.md) and [branch workflow](../BRANCH_WORKFLOW.md) | Main owns production. Accepted dev integration is separate. Recovery must preserve auth-policy/session revocation compatibility and verify exact revision/traffic evidence. | Named release/on-call decision makers, current runbook rehearsal and remaining feature/release gates |
| [KAN-30 draft manifest](../../../integration/contracts/v1/manifest.json) and [independent review](KAN30_INDEPENDENT_REVIEW.md) | Draft schemas are reviewed development preparation: frozen=false, zero registered v1 endpoints, no implemented authority/persistence. | Accepted KAN-29 sources, KAN-31 authority and applicable KAN-32 policy decisions before affected contract freeze |

These references mix current implementation, accepted instructions and future target requirements. The table does not turn a target document into deployed enforcement. Historical prices, deadlines, forecasts and provider settings are not refreshed commercial approvals. No production records or provider configuration were inspected or changed for this preparation.

## Retention and model-purpose decision worksheet

OWN-02 and OWN-03 must jointly resolve the classes below, with the relevant source/commercial owner where needed. **No new retention period, deletion deadline or provider permission is selected here.** For every class, record purpose, exact fields, owning store, authorized readers, export/deletion authority, period and trigger, required exception/hold review, downstream derivatives/caches/backups and completion/recovery evidence.

| Data class | Questions requiring an accepted policy | Safe preparation boundary |
| --- | --- | --- |
| Auth/session/device and abuse counters | Minimum operational fields; access; expiry versus retained audit; deletion/revocation evidence | Session expiry is not a blanket history-erasure instruction; never reset revocation state to recover access |
| Onboarding, learning history, assessments, due queues and projects | Durable user purpose, portability, institutional boundary, export/delete and withdrawn-source treatment | Keep existing records; billing lapse/context eviction does not authorize deletion or transfer of institutional material |
| Sources, uploads, voice and downloaded packs | Rights, media purpose, consent, quarantine/scan, local residual access, withdrawal and provider copies | No inline private media in general telemetry; reference/digest shape does not approve rights, provenance or a provider upload |
| Prompts, retrieved context and model outputs | Permitted provider purpose/region/retention, minimized fields, fallback, output handling and incident procedure | No new provider/model request or assumption that a configured provider is approved |
| Feedback, support and safeguarding reports | Separate optional-feedback/support/emergency purposes, restricted recipients, access audit and disclosures | No automatic training, Jira export, staff-wide read or guardian disclosure from ordinary feedback |
| Billing, invoice, reconciliation and commercial records | Operational/financial purposes, authorized payer access, applicable exception/hold review and deletion/export restrictions | Preserve test-mode separation; do not promise blanket deletion or tax compliance |
| Telemetry, evaluation sets, derived model artifacts, caches and backups | Redaction/minimization, retention/access, separate research/training eligibility, consent/source revocation and tombstone replay | No raw private learner/prompt/payment content in general logs; pseudonymization is not anonymization; restore cannot revive prohibited access |

## Decision receipts, blockers and handoff

Use one receipt per accepted nomination or substantive decision. Record a stable decision ID/version, scope/data classes, accountable person, actual decision and rationale, source/evidence, reviewer where required, accepted date, affected Jira keys, withdrawal/review trigger and successor. A proposed owner or blank receipt grants no permission. Never copy private user data or secrets into the receipt.

The existing tickets track unresolved evidence. KAN-29 covers source and
publication rights, KAN-31 operation authority and KAN-30 schema freeze.
KAN-110 and KAN-116 cover policy and disclosures, KAN-151 safeguarding,
and KAN-129 and KAN-130 operational and release acceptance.

### Outstanding decisions

1. Confirm responsibility and availability, nominate an incident backup and appoint an independent security/QA release reviewer. Keep operational acceptance blocked until those receipts are recorded.
2. Owners resolve their substantive decisions under the linked tickets. Exact source licenses, data-class periods, merchant/model/provider permissions, safeguarding routes and operational coverage need their own evidence; assigning a person does not close them.
3. The KAN-31 owner incorporates accepted authority/consent/source decisions. The KAN-30 owner reconciles schemas against accepted source/authority/admission policy before affected freeze. No domain runtime wiring is granted by this packet.
4. Record independent engineering review of the exact commit separately from the release review. Keep downstream release decisions open until their evidence is accepted.

## Review and verification handoff for 28 December 2026

Codex updated only this register on `codex/codex-kan-32-owner-receipts`
from dev `265d9128a3d9f9fb8349bdd5262002fab29818db`. The scoped check compares the
seven nominations and both open responsibilities with the two Jira receipts,
verifies that the downstream boundaries remain unchanged and checks for
contact details. The exact candidate, independent review, check results and
integration receipt belong in KAN-32. Revert this documentation change if the
record is incorrect and supersede the corresponding Jira receipt. No runtime,
schema, permission or release changes are involved.

## Historical handoff for 24 October 2026

Jira/source: KAN-32 / SCOPE-05. Scope: decision-owner preparation; **not accepted owner assignments or policy implementation**. Implementer: Codex backend executor. Reviewer: pending separate review; implementer does not approve. Branch/base appear at the top; candidate SHA and actual verification results are recorded in Jira after push. Current dev comparison is the same accepted base until a later integration receipt establishes otherwise.

Owned source: this document only; a separate reviewer may add `KAN32_INDEPENDENT_REVIEW.md`. No migration, runtime/frontend/model/provider call, configuration, central manifest or shared log edit. Positive/failure/deny evidence is a document consistency review: all required roles, unresolved person/decision states, linked gates, current/proposed distinctions and authority-preserving defaults. Connected user/workspace/store/job/cache/device testing is N/A because this preparation changes none of those components; their existing gates remain open.

Verification: local target/link checks, baseline layout/provenance, source-scope diff and any CI results must be retained with exact commands and exit codes. Founder must supply actual nominations and acceptance. Build/CI success cannot validate a legal/commercial decision, human availability or policy enforcement. Recovery is a scoped document revert; no data mutation exists. Dev integration, native Jira Done and cleanup remain pending their actual prerequisites.
