# Apple & Google Premium Design Research

*Date: 2026-12-11*

## 1. Apple Human Interface Guidelines (2026)

### Typography
- **Large Title**: 40–44px, weight 600 (semibold), line height 1.15, tracking -0.01em.
- **Title 2**: 22px, weight 600, line height 1.3, tracking -0.014em.
- **Body**: 17px (or 1rem), line height 1.6, max width 56ch.
- **Secondary**: 15px, line height 1.6, color muted.
- Numerals: 32px, weight 600, tabular-nums.

### Layout
- Content width: max 1160px, centered.
- Vertical rhythm: 32px gap between major sections, 24px between cards, 16px within cards.
- Padding: Page edges clamp(20px,4vw,48px) horizontal; 64px bottom; 48px top.
- Hero sections: 40px padding, 184px illustration height, 36px gap, borderless.

### Components
- Buttons: Minimum height 48px, padding 0 24px, border radius 12px, inline-flex, gap 8px. Primary fill with subtle shadow, secondary outline. Hover: darken/lighten via `color-mix`.
- Cards: 32px padding, border radius 16px, shadow (0 4px 12px rgba(0,0,0,0.08)), background surface.
- Icons: 1.75px stroke, 20px size inside 36px circle for action chips.
- Empty states: 56px vertical spacing, illustration 112px, heading 22px.

## 2. Google Material 3

### Typography
- **Headline Large**: 40px/44, weight 500.
- **Title Medium**: 22px/28, weight 500.
- **Body Large**: 16px/24.
- **Label Large**: 14px/20.

### Surfaces
- Elevation: Cards 8dp (shadow: 0 2px 6px rgba(0,0,0,0.1)).
- Shape: large components 16dp corners, small components 12dp.
- State layers: hover overlay opacity 0.08, pressed 0.12.

### Spacing
- Grid: 8dp base, 24dp between sections, 16dp within cards.
- Margins: consistent use of 16dp/24dp/32dp.

## 3. Synthesis for Visionary

We combine Apple's precise measurements and typographic elegance with Material's elevation and interactive feedback. The result is a premium, familiar interface that respects product constraints (no glass, no confetti, no extra sound).

### Global token updates (already applied in Slice 2)
- `--v-title-size`: clamp(28px, 4vw, 40px)
- `--v-title-leading`: 1.15
- `--v-title-tracking`: -0.01em
- `--v-muted-size`: 15px
- `--v-muted-leading`: 1.6
- `--v-page-gap`: 32px
- `--v-card-padding`: 32px
- `--v-card-radius`: 16px
- `--v-button-height`: 48px
- `--v-button-radius`: 12px
- `--v-focus-ring`: 3px solid var(--v-action)
- `--v-focus-offset`: 3px

### Role-specific refinements

#### Student
- Continue learning card: gradient background from var(--v-surface) to var(--v-surface-alt), subtle scale transition on hover.
- Progress bars: 4px height, border-radius 2px, accent fill.

#### Teacher
- Class cards: background image from `public/assets/teacher-hero.svg` with overlay, stats in a small grid using grid layout.
- Review queue badge: animated pulse using `@keyframes pulse` (2s infinite) when count >0.

#### Parent
- Child avatar: 64px circle, ring progress indicator using conic-gradient.
- Report chart: area chart with fill opacity 0.2, stroke width 2px.

#### Professional
- Project card: cover image placeholder with background `var(--v-surface-alt)`, tags as chips.
- Build status: stepped indicator with dots and connectors.

#### Organization
- Cohort table: zebra striping with `:nth-child(even)` background var(--v-surface-alt), expandable rows.
- Analytics metrics: large numerals 32px, secondary label 15px.

## 4. Implementation Files
- `workspace-design.css`: global tokens and base selectors.
- `workspace-student.css`, `workspace-teacher.css`, `workspace-parent.css`, `workspace-professional.css`, `workspace-organization.css`: role-specific overrides.
- Conditionally loaded via `<link data-role>` using `vite-plugin-html-inject`.

All changes comply with existing laws (F05, KAN-210, FHE-05/06, FAP, D-053/054).