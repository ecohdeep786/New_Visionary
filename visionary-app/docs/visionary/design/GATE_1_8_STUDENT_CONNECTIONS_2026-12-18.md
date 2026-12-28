# Gate 1.8 · Student Connections · 18 December 2026

## Scope and account state

This section follows the [Classes receipt](./GATE_1_7_STUDENT_CLASSES_2026-12-18.md) and [§12.8 of the engineering specification](./VISIONARY_APPLE_PREMIUM_ENGINEERING_PROMPT.md). Worktree `visionary-live-product`, branch `codex/visionary-live-product`. I inspected the existing relationship, invitation and classroom edits and local artifacts before making changes. The six owners and their original and final hashes appear in `verification.json`. No work from the public landing page was replaced. ML remained off.

- The signed-in personal Class 12 student at [Connections on 5197](http://student.localhost:5197/dashboard/connections) uses the development Google Cloud backend. The tagged staging revision has neither guardian sharing nor a designated reviewer enabled. I kept its permissions unchanged. The student can still reach the actual classroom on this account.
- The enabled exercise used the application backend, PostgreSQL on loopback, the migrated disposable schema, and Firebase Auth and Firestore emulators. The temporary realm alone had a designated test reviewer. Different accounts acted as learner, guardian and reviewer. Names and private references in the enabled screenshots belong to that isolated realm. No report or private reference was sent to an external contact.
- The owner path runs through `AccountRelationships`, `AccountGuardian`, `GuardianConnections` and `InviteValue`. Copy stays in `classroomCopy.js`. Layout stays in `workspace-premium.css`. Existing page, action, feedback and request-reference components handle UI state. There are no new routes, dependencies, role stylesheets or search inputs.

## Reference basis and composition

The [Apple alerts](https://developer.apple.com/design/human-interface-guidelines/alerts), [action sheets](https://developer.apple.com/design/human-interface-guidelines/action-sheets), [lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) and [buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) reads are in `frontend/artifacts/premium-gate-1-8-20261218/references`, including the corrected 60-second desktop and mobile captures and guidance files. The four text lengths were 9,351, 3,817, 7,498 and 16,221 characters. I used the specification’s layout, feedback, accessibility, permission, Schoolwork and Classroom research, its Material list guidance, the [guardian summary boundary](https://support.google.com/edu/classroom/answer/6386354?hl=en) and [family role removal](https://support.google.com/families/answer/6286986?hl=en).

The guidance calls for descriptive decisions, appropriate confirmation and readable groups. In the rendered references the important choice stays close to the content it affects. In the original Visionary page a disabled service could show two unavailable messages, a teacher disclosure with no working destination and three empty headings. The enabled page put invitation creation first even when another guardian was already verified. A new invitation could expose the same private reference twice.

I compared a persistent invitation column beside a list with a single column led by the decision requiring attention. The split layout gives invitation creation equal weight and leaves less room for dates, enlarged text and Indic labels. The single column keeps the same order at every width. A first-time learner gets the invitation. Existing connections lead with consent, then current access, pending reviews, unclaimed references and closed records. A direct guardian invitation link still opens on its heading. No decorative photos or counts compete with the decision.

## §§9.8 and 25 · Detail and subtraction

- The page and the classroom reading column share an 840px maximum. The heading, the first section and the public-link divider align. The title has a 24px gap on compact screens and 32px at wider widths. Names and their descriptions stay 8px apart. Form groups use 16px. Section gaps distinguish different scopes. A single soft inset with 28px corners holds the first step when there are no records or sharing is disabled.
- Google Sans Flex and Google Sans stay self-hosted. Dates and references use tabular numerals. Copy icons have a 1.75 stroke and cannot shrink. The disclosure arrow uses the 180ms Apple easing token under normal motion preferences. All native controls continue to work with reduced motion.
- The public link explains that it opens the general student page. Wrapping read-only fields support selection and copying on narrow screens. Private references for claimed requests are tucked under their own disclosures. Dates identify otherwise unnamed invitations. Repeated placeholder rows, extra card outlines and the second copy of the invitation are gone.
- A learner can check the display name, recipient, dates, expiry and sharing scope. Date validation matches the service’s 90-day inclusive period. The learner still checks the consent box. Native dialogs make Cancel the initial focus. Sharing, ending access and closing a request require distinct confirmation. Access changes invalidate the account query. A returned request reference appears on errors when supplied.

## §11 · Page contract

| Question | Answer |
| --- | --- |
| 1. Intent | Who has permission and what needs my decision? |
| 2. Object | One service-owned guardian connection and its specific permission. |
| 3. Primary action | Invite a guardian, review a report, manage current access, or open Classes when sharing is off. |
| 4. Priority | A verified request awaiting consent leads the currently loaded records. |
| 5. Context | The student sees the recipient, the relevant dates and what stays private. |
| 6. Authority | Account feature, personal workspace owner, current actor and revision are checked by the existing boundary. |
| 7. Loading | A checking message appears until the first read completes. |
| 8. Failure | Read errors offer Retry, write errors announce the failure and retain the safe reference. |
| 9. Empty | An invitation is the only first-use task. A disabled service has its own message. |
| 10. Access | Denial hides private records. A denied review returns to the list. |
| 11. Offline | Confirmed records remain readable while permission changes are disabled. Reconnection checks access again. |
| 12. Durability | Command IDs, expected revisions, snapshots and revocation stay in the existing service. |
| 13. Privacy | The general page URL contains no invitation, learner identity, report or session details. |
| 14. Return | Escape returns to the initiating button. The browser Back action works from Classes. |
| 15. Responsive | One column, wrapping controls, and two date fields side by side only when the container fits them. |
| 16. Semantics | One h1, labeled sections, ordered heading levels, actual lists, native dates, disclosures and modal confirmations. |
| 17. Languages | English, Hindi and Bengali use the saved workspace preference. Display dates use the locale and UTC. |
| 18. Recovery | A real read restores the list. A connection closed elsewhere loses its old controls on reconnect. |

## §§19 and 20 · Rendered and service evidence

[Compare designs](http://student.localhost:5197/artifacts/premium-gate-1-8-20261218/review.html) · [Student journey](http://student.localhost:5197/artifacts/premium-gate-1-8-20261218/student.html) · [Permission checks](http://student.localhost:5197/artifacts/premium-gate-1-8-20261218/service.html) · [Measurements](http://student.localhost:5197/artifacts/premium-gate-1-8-20261218/paired-results.json)

The artifact root is `frontend/artifacts/premium-gate-1-8-20261218/`. The file index matches account, workspace, path, selection, state, viewport, language, color scheme, reduced motion, forced colors and text size. The two sharing-off states are in `before-off` and `final-off`. The five enabled views are in `before-on` and `approved-on`. The enabled account and its underlying records stayed the same across versions. The empty account was a separate learner. Each of seven views covers five widths, two themes, three languages and 100% and 200% text. Another 14 pairs cover forced colors and 720×450 effective CSS space representing a 1440×900 desktop at 200% zoom. This is 434 matched pairs. The separate zoom audit also tests 400%.

| Width | Title and first section left | Gap below title | Inner inset incl. border | Public link top, before → after | First decision top |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 320 | 20 | 24 | 17 | 668 → 386 | 147 |
| 390 | 20 | 24 | 17 | 628 → 386 | 147 |
| 768 | 128 | 32 | 24 | 652 → 388 | 179 |
| 1024 | 159 | 32 | 25 | 652 → 390 | 179 |
| 1440 | 449 | 32 | 25 | 684 → 398 | 187 |

These are CSS pixels at default English text size. Measured regular text contrast minima were 4.697∶1 in light and 5.643∶1 in dark mode. The automated sample excludes disabled controls and forced colors. No recorded view had a target under 44px, a clipped row, an off-screen horizontal target, an unexpected search input, a duplicate destination or navigation overlap in the measured set.

### Separate final review

In the in-app browser the real 320px public link lost its last characters in the original single-line field. I switched the existing copy component to an opt-in wrapping read-only field. The complete link then occupied two lines with 273px client and scroll widths and 70px client and scroll heights. I used keyboard and pointer navigation from Connections to Your classes and saw the cloud assignment Electric fields at the midpoint, its saved draft, Class 12 and due date. Browser Back returned to Connections. The review gallery also opened in the app browser.

On a separate pass I compared the small English invitation and consent, the desktop decision list and date fields, Hindi dark availability, Bengali request labels, the 320px double-text Hindi explanation and Bengali cancellation. The recipient is visible before the choice. The original form could accept a period longer than the service allows. The new form identifies the end date when that happens. There is no line of punctuation standing in for missing people. Long confirmations scroll inside the dialog. The first focus remains on Cancel. The evidence matrix uses headless Edge with real API sessions. It is separate from manual inspection of the in-app staging session.

The additional screenshots in `service`, `recovery` and `continued` document 31 assertions in 22 additional views. The tests covered invitation and reload, claim, independent verification, rejection of 91 days, offline controls, reconnect with retained input, Escape and Cancel, explicit consent, one initial snapshot and one shorter snapshot, revocation, denied review and return. The guardian could see neither report before consent and lost both after revocation. An unrelated learner received a real 404. A deliberately interrupted list read displayed an error. After removal of the test interruption, Retry restored all five original records. The student lost the old action on reconnect when a guardian closed a pending request on another account. The first page of 20 requests used the service cursor to show the remaining record. Returning to the newest page and confirming a close changed only the selected row. Aggregate assertions and the service test environments are recorded separately from the paired views.

## §§22–24 · Verification and limitations

- 71 focused relationship, boundary, routing and primitive tests passed. The shared focused checks passed 63 of 63. The sets overlap. Scoped `git diff --check` passed with existing Windows line-ending notices.
- `npm run check` passed from `visionary-app`. The frontend lint, typecheck, test (1,029 passed), client and server builds ran from `visionary-app/frontend` through that command. The curriculum suite passed all 51 checks with zero page errors.
- Frontend `qa:fonts`, `qa:navigation`, `qa:motion`, `qa:taps`, `qa:design`, `qa:reduced-motion`, `qa:zoom`, `qa:i18n`, `qa:continuity`, `qa:role-e2e`, `qa:route-sweep`, `qa:journeys` and `qa:settings` passed. The design review included 82 student samples. The route sweep covered 23 routes without a page error. The five-role navigation check provides regression evidence only. The [verification file](http://student.localhost:5197/artifacts/premium-gate-1-8-20261218/verification.json) lists the commands and results.
- The first isolated run lacked the settings flag. I enabled preferences only in that disposable realm. An early markup error was fixed before the successful build. The first recording targeted a collapsed form, and an initial navigation test looked for “Classes” where the real heading was “Your classes”. I corrected the selectors. I tested a delayed read on client navigation because document navigation can supply server data. The first invitation setup hit HTTP 429. I kept the rate limit, spaced subsequent invitations and retried after the instructed wait.
- The API returns one closed state and no reason distinguishing decline, expiry and revocation. I neither synthesized those reasons nor accelerated a live expiry clock. Guardian management belongs to the personal owner workspace. A cross-workspace connection transfer has no supported route. The enabled flow remains unverified on shared Cloud Run because the feature is off and an independent reviewer is unconfigured. No permissions, production service or release branch changed. No physical keyboard, spoken screen reader, actual mail delivery or ML session was tested.

## Decision

**Pass for the signed-in student Connections design and the real service checks in the stated environments.** Shared staging only certifies the disabled state and the return to Classes. Production readiness for guardian sharing remains open. The next design section is Gate 1.9, student Progress.
