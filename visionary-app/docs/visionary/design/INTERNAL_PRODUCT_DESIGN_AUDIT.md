# WP-12 — Internal Product Design Audit

Baseline evidence gathered 2026-12-11 on branch `codex/visionary-live-product`
@ `920e27090` against the running five-category environment
(`student|teacher|parent|professional|organization.localhost:5173–5177`, real
product server on the disposable fenced realm). Every finding cites
`file:line`. Priorities: **P0** blocks tasks/data/access, **P1** usability or
accessibility failure, **P2** craft refinement.

## Route / state inventory (verified live)

| Group | Routes |
|---|---|
| Public doors | `/`, `/student`, `/teacher`, `/parent`, `/professional` (CollegePage), `/organization`, `/help` (SchoolPage), `/how-it-works` + trust/legal set |
| Auth | `/login`, `/register`, `/forgot-password`, `/forgot-user-id`, `/reset-password`, `/auth/action` |
| Onboarding | `/onboarding`, `/onboarding/verification` (gated) |
| Dashboard | `home`, `learn`, `learn/sources`, `learn/:topicId`, `practice`, `explore`, `ask`, `build`, `build/release`, `classes`, `class/:classId`, `prepare`, `learners`, `child`, `reports`, `connections`, `career`, `portfolio/:shareId`, `growth`, `people`, `cohorts`, `curriculum`, `insights`, `analytics`, `audit`, `library` |
| Shared account | `profile`, `settings`, `personalization`, `privacy`, `workspaces`, `subscription`, `notifications`, `support`, `progress` |

Live state observations (this environment): signed-in shell renders for all five
roles; personal workspace provisions server-side; loading = branded
`WorkspaceOpening`; unavailable = in-shell recovery card (`CloudOff` +
`RequestReference` + retry, `ConnectedWorkspaceLayout.jsx:200–221`); offline =
live region (:190); restricted areas = full-shell rooms (KAN-210). Honest
cloud-only lanes (continuity/build projects, personal-curriculum content) show
typed, retryable states — by product design, documented in the run notes.

## Findings

### P0
| # | Finding | Evidence | Impact | Decision |
|---|---|---|---|---|
| P0-1 | Page grammar has three owners; `.v-page` width/padding/gap differ per file and the winner is decided by specificity + order, not intent | `workspace.css:33` (1120/36/32/48), `workspace-design.css:68` (1200/40/40/64), `workspace-premium.css:3–8` (1160/clamp/28) | Inconsistent reading width and rhythm across roles; future edits can silently change every page | Single owner in `workspace-design.css` at the effective values (1160/clamp/28); remove dead duplicates |
| P0-2 | Root `--v-*` palette defined twice with different values (`--v-muted #6e6e73` vs `#68686d`; legacy block also carries error/success) | `workspace.css:1–14` vs `workspace-design.css:9–44` | Order-dependent correctness; dark remap only covers the design copy | One token block in `workspace-design.css` (light defaults + existing `light-dark()` remap); legacy block removed |
| P0-3 | Custom accent colors make primary-button hover a no-op | `workspace-design.css:794–799` sets `--v-action-hover: var(--v-action)` under `[data-accent]` | Chosen accent (Personalization) removes a state cue for every primary action | Per-accent hover via `color-mix()` (darker in light, lighter in dark); verified for contrast |

### P1
| # | Finding | Evidence | Impact | Decision |
|---|---|---|---|---|
| P1-1 | Guardian area hard-codes English and forces `lang="en"` while receiving `locale` | `AccountGuardian.jsx:17–19,28–49,95,105–114` | Parent/Guardian journey unreadable for hi/bn readers | Route all guardian copy through the existing translation system; remove forced `lang` |
| P1-2 | `.v-title` hierarchy split across three sheets; properties (text-wrap) live only in the dead legacy rule | `workspace.css:35` vs `workspace-design.css:69` vs `workspace-premium.css:159–161` | Title behavior drifts by page | Single `.v-title` in design.css including `overflow-wrap:anywhere; text-wrap:balance` |
| P1-3 | `.v-button` grammar split: legacy supplies layout/display/background/color, design supplies radius/height/motion; pill vs 12 px radius + 44 vs 48 px target conflict resolved only by order | `workspace.css:37–42` vs `workspace-design.css:101,523–528` | Fragile; any new sheet can flip button shape/target size | Full button grammar consolidated into design.css (12 px control radius, 48 px target [V INTERNAL_DESIGN_HANDOFF:57]) |
| P1-4 | Icon stroke drift: sidebar rail icons 1.8 vs the enforced 1.75 | `DashboardSidebar.jsx:31` vs `workspace-design.css:110` | Visible weight mismatch in the collapsed rail | Set 1.75 |

### P2
| # | Finding | Evidence | Impact | Decision |
|---|---|---|---|---|
| P2-1 | Search shortcut radius 4 px vs 6 px duplicate | `workspace.css:214` vs `workspace-design.css:49` | Minor visual noise | Keep 6 px; remove duplicate |
| P2-2 | Voice panel styled by three files (hard-coded blues → semantic → sizes) | `workspace.css:246–293`, `workspace-design.css:625–644`, `workspace-typography.css:33–36` | High regression surface for the voice stage | Consolidate to semantic tokens in design.css during the Learn/voice slice |
| P2-3 | Six reduced-motion kill layers + documented contract drift (`premium.css` claimed but absent) | `workspace.css:65,101,231,295`; `workspace-design.css:504–506,818–819`; tokens.css:186–187 | Motion law enforcement is diffuse | Reduce to the two sanctioned layers; fix the tokens.css comment |
| P2-4 | Presence-anchor geometry rewritten four times | `workspace.css:22–23,151,235–236,294`; `workspace-design.css:548–557,657` | Guide orb positioning fragile across breakpoints | Single owner during the shell slice |
| P2-5 | Inline en/hi/bn ternaries duplicate dictionary logic; toast title hard-coded | `ConnectedWorkspaceLayout.jsx:99`, `ui/dialog.jsx:42`, `DashboardTopbar.jsx:112` | Copy drift across languages | Use the shared string module |
| P2-6 | `framer-motion` declared, zero imports | `package.json:78` | Dead dependency weight | Record; removal is a dependency decision, out of design scope |

## Verified-good (no change)

- Icon-only controls carry accessible names throughout the shell (topbar
  toggle, Guide orb, bell with count, account trigger, dialog/nav closes).
- Skip link → `#main`, route-change focus management, Escape/backdrop close,
  focus return (`ConnectedWorkspaceLayout.jsx:76–83,172–180,92–108`).
- Honest-state law: capability-off copy distinct from errors (FHE-05).
- Tabular numerals for stats; Indic leading via `:lang(hi/bn)`; rem scaling
  with a `data-text-size="large"` preference.
- `WorkspaceListbox` full keyboard law (KAN-210) pinned by tests.
- 48 px targets + focus ring + forced-colors/prefers-contrast handling.
