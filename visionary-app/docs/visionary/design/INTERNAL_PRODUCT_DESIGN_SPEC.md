# Internal Product Design Specification

*Version 2.0 – Apple & Google Premium Edition*

## 1. Visual Grammar

### 1.1 Global Tokens (Updated)
See `frontend/src/styles/tokens.css`. Key values:
- `--v-title-size`: clamp(28px, 4vw, 40px)
- `--v-title-leading`: 1.15
- `--v-title-tracking`: -0.01em
- `--v-title-weight`: 600
- `--v-section-size`: 22px (weight 600, tracking -0.014em)
- `--v-muted-size`: 15px
- `--v-muted-leading`: 1.6
- `--v-page-gap`: 32px
- `--v-card-padding`: 32px
- `--v-card-radius`: 20px
- `--v-button-height`: 48px
- `--v-button-radius`: 12px
- `--v-focus-ring`: 3px solid var(--v-action)
- `--v-focus-offset`: 3px
- `--v-icon-stroke`: 1.75px
- `--v-chip-size`: 36px
- `--v-chip-icon-size`: 20px
- `--v-hero-padding`: 40px
- `--v-hero-illustration-height`: 184px
- `--v-empty-air`: 56px
- `--v-empty-illustration-height`: 112px

### 1.2 Page Layout
- Max width 1160px, centered.
- Horizontal padding: clamp(20px, 4vw, 48px).
- Vertical padding: top 48px, bottom 64px.
- Gap between sections: 32px, responsive steps: tablet 32px → phone 28px.
- `.v-page > *` min-width: 0.

### 1.3 Cards
- One owner: `workspace-design.css`.
- Padding: 32px (dense rows 16px).
- Border radius: 20px panels; 12px compact cards and rows; 8px chips; 999px pills.
- Background: `var(--v-surface)`.
- Shadow: `var(--v-shadow-elevation-1)`.
- No borders unless interactive.

### 1.4 Buttons
- Height 48px, inline-flex, align-items center, justify-content center.
- Padding 0 24px, gap 8px.
- Border radius 12px.
- Primary: fill `var(--v-action)`, text `var(--v-on-action)`, subtle shadow.
- Secondary: outline 1px solid `var(--v-action)`, text `var(--v-action)`, background transparent.
- Hover: background `color-mix(in srgb, currentColor 10%, transparent)` for secondary; for primary: `background-color: var(--v-action-hover)`.
- Focus: outline `var(--v-focus-ring)`, outline-offset `var(--v-focus-offset)`.
- Disabled: opacity 0.5.

### 1.5 Typography
- `.v-title`: uses token.
- `.v-muted`: uses token.
- Body copy: 1rem/1.6, max-width 56ch.
- Numerals: 32px, weight 600, tabular-nums.
- Section headings: 22px, weight 600, -0.014em, margin-bottom 16px.

### 1.6 Icons and Graphics
- Lucide icons, stroke width 1.75.
- Action chips: 36px circle, icon 20px, centered.
- Hero illustrations: 184px height, object-fit contain.
- Empty state illustrations: 112px height.

### 1.7 Dark Mode
All tokens adapt via CSS variables already defined; no additional changes.

## 2. Role-Specific Patterns

### 2.1 Student Dashboard
- Continue learning card: gradient background (linear-gradient(135deg, var(--v-surface), var(--v-surface-alt))), padding 32px, border-radius 16px, transition transform 0.2s ease, hover: scale(1.01).
- Subject grid: display grid, grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)), gap 24px.
- Subject card: padding 24px, text-align center, icon size 48px.
- Progress bars: height 4px, background var(--v-surface-alt), border-radius 2px, fill var(--v-action), width based on percentage.
- Learn lesson workspace: the lesson owns the page H1 (generic page H1 suppressed). Long titles split at the first `: ` into a headline plus muted deck, full text kept in the H1. Top row: quiet back link + "Ask a doubt". Eyebrow: "Lesson" + phase chip; trail as context. Steps: numbered one-row scrollable rail with `aria-pressed`/`aria-controls` and selected-step auto-reveal; step labels 13px via a child span because the global control rule forces `.v-button` to 15px. Reading stage: inset pane, "Step X of 5" eyebrow, H2 step title. Source card is an H3 verified-source block; "Read official source" secondary. Footer: "Save my place" utility; "Submit answer" is the only primary action. Doubt view: H2 "Ask a doubt" with labeled textarea; question auto-saves when the tutor is offline. Conflict notice waits for the reconnect check (`!rechecking`) before showing recovery actions. Normal in-progress status paragraph suppressed; phase notes kept for imported drafts, closed lessons, check passed, review suggested, failed assessment.

### 2.2 Teacher Dashboard
- Class card: background-image with overlay, position relative, color white, padding 32px, border-radius 16px, margin-bottom 24px.
- Stats grid: display grid, grid-template-columns: repeat(3, 1fr), gap 16px, text-align center.
- Review badge: position absolute top -8px right -8px, background var(--v-action), color white, width 24px, height 24px, border-radius 50%, animation pulse 2s infinite (when count>0).

### 2.3 Parent Dashboard
- Child card: display flex, align-items center, gap 24px, padding 24px, background var(--v-surface), border-radius 16px.
- Avatar: width 64px, height 64px, border-radius 50%, background conic-gradient(var(--v-action) 0% calc(var(--progress)*100%), var(--v-surface-alt) 0%).
- Report chart: width 100%, height 200px, use SVG with area fill.

### 2.4 Professional Dashboard
- Project card: border 1px solid var(--v-border), border-radius 16px, overflow hidden, transition box-shadow 0.2s.
- Cover image: height 120px, background var(--v-surface-alt), display flex, align-items center, justify-content center, font-size 32px.
- Tags: display flex, gap 8px, margin 16px 0.
- Build status: display flex, align-items center, gap 8px; steps: dot 8px, border-radius 50%, background var(--v-muted); active dot background var(--v-action).

### 2.5 Organization Dashboard
- Cohort table: width 100%, border-collapse separate, border-spacing 0, thead sticky top, background var(--v-surface).
- Table row: nth-child(even) background var(--v-surface-alt); hover background var(--v-surface-hover).
- Expand row: additional details panel with padding 16px.
- Analytics metrics: display grid, grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)), gap 24px, text-align center.
- Metric value: font-size 32px, weight 600, color var(--v-text).
- Metric label: font-size 15px, color var(--v-muted).

## 3. Implementation & QA

Shipped implementation (verified):
- Shared page/card/button/hero/empty-state/type grammar: `frontend/src/components/dashboard/workspace-design.css` (single owner).
- Page-specific premium layer on living product hooks: `frontend/src/styles/workspace-premium.css`.
- No separate per-role CSS files: role differences come from real role content and existing component hooks (`v-subject-grid`, `v-home-row`, `v-classroom-card`, `v-project-card`, `v-classroom-table`), so the design system stays one source.
- Flash-of-unstyled-content guard: `index.html` (`v-cloak`) + reveal after mount in `src/main.jsx`.

Role-specific sections below describe the *direction and hooks* for each role surface; they are implemented through the two shared sheets above plus the role components' own classes, not through fabricated selectors.

Verification: `npm run check` passes (lint, both types, tests, qa:fonts/design/taps/motion gates, client + SSR builds). Evidence is appended to `INTERNAL_PRODUCT_DESIGN_QA.md`.