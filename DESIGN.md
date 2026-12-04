---
version: alpha
name: Evolve
description: A warm fitness workspace with graphic headings, cream surfaces, orange actions, and a dark featured statistic.
colors:
  primary: "#C74B18"
  background: "#F5F0E8"
  surface: "#FFFDFA"
  text: "#211D18"
  secondary: "#6F6255"
  danger: "#DC2626"
typography:
  body:
    fontFamily: "Manrope, -apple-system, BlinkMacSystemFont, sans-serif"
  display:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
rounded:
  control: "8px"
  card: "12px"
spacing:
  small: "8px"
  medium: "16px"
  large: "24px"
---

# Evolve design context

## Overview

Evolve is a fitness workspace for coaches assigning workouts and meals, and clients logging training, nutrition, check-ins, and photos. Its visual direction follows the original Evolve dashboard: warm cream surfaces, bold Manrope headings, orange primary actions, a dark featured statistic, and softly elevated cards. Locally bundled Barlow Condensed remains available for training readouts. The restored nutrition-facts editor has its own strong rules and aligned values. Daily mobile use and dense coach workflows take priority; preserve event handlers, calendar semantics, access states and saved drafts. Desktop navigation stays centered at the bottom, phone navigation stays full width, and the removed coach top bar stays removed.

The UI is English. Existing training-day and nutrition calendar logic uses Asia/Manila; the viewer's operating-system timezone must not silently change stored calendar dates. No Japan-market requirement is established in this project.

Runtime ownership is Model B: `design-tokens.css` owns shared tokens. The frontmatter mirrors its default light theme. `app-ui.css` maps the legacy `--gold`, `--bg*`, and `--text*` aliases to those tokens and owns the shared workspace presentation. Page-local CSS remains migration debt. Both entry points opt in with `html.evolve-ui`; the stylesheet does not replace behavior. This document does not generate CSS.

## Colors

| Role | Canonical runtime variable | Shared consumers |
|---|---|---|
| Orange brand/action | `--evolve-orange` | Focus rings, shared confirmations |
| Page/surface | `--evolve-bg`, `--evolve-bg-raised` | Shared UI, dialogs |
| Primary/secondary text | `--evolve-text-primary`, `--evolve-text-secondary` | Shared controls, scrollbars |
| Destructive action | `--evolve-error` | Shared confirmation action |

Dark mode uses `html[data-theme="dark"]` and the corresponding runtime token overrides. Preserve status labels as well as color. Do not replace historical chart series colors without reviewing every chart consumer.

## Typography

Shared body text uses `--font-body`; headings and primary numerical readouts use `--font-display`. The workspace presentation overrides legacy display-font declarations where they conflict. Use ordinary sentence case for actions and tabular numbers for data. Allow food names to wrap instead of hiding essential names or controls.

## Layout

Use a centered, floating bottom navigation on desktop and a grounded, full-width bottom navigation on phones. Reuse the existing client and coach destinations and navigation handlers. Desktop content uses the full page width with bottom clearance; desktop sidebars are hidden. Keep content clear of fixed navigation and respect safe-area insets. The shared spacing rhythm uses 4px multiples. Sign-in uses a two-column introduction/form layout on desktop and a stacked layout on phones. Nutrition uses a compact calorie summary with three supporting nutrient columns and distinct meal groups. Food catalogs render 60 rows at a time; searching always searches the full loaded catalog. The coach list uses an explicit load-more action; the client retains its existing incremental scrolling.

Food search reserves a small status line for result counts and loading feedback. Search names wrap so brands and serving descriptions remain readable. Mobile toasts use a rounded rectangle above the bottom navigation instead of a large pill over its controls.

## Elevation & Depth

Use tonal surfaces and borders for normal content, and `--shadow-xl` for modal confirmation. Avoid adding decorative shadows to data rows. Native modal dialogs provide a dimmed backdrop and block background interaction.

Home and coach dashboard headers use clear condensed headings on the page canvas rather than dark banners. Desktop home groups training and progress side by side; on phones the same groups stack. Quick statistics use compact horizontal strips. Supporting cards remain quiet; nutrition summaries carry an orange top rule. Motion uses short page fades, staggered card entrances, progress-width transitions, and pointer-only hover feedback. Page containers animate opacity only so fixed navigation keeps its viewport positioning. Reduced-motion users get static content, and decorative background blobs are hidden.

## Shapes

Shared control radius is `--radius-sm` (8px); cards use `--radius-lg` (16px), and confirmations use `--radius-xl` (20px). Day badges and category chips retain their existing pill treatment.

## Components

Shared behavior is documented in [UX-CONTRACT.md](UX-CONTRACT.md). `shared.js` owns confirmation and toast behavior. Native select and date popups retain operating-system interaction and appearance. Focus must remain visible despite historical inline `outline:none` declarations. Shared scrollbars remain visible and adapt to forced colors; local scrollbar overrides are documented legacy drift. Reduced-motion mode also disables smooth scrolling.

## Do's and Don'ts

- Preserve established screens and data workflows during fixes.
- Explain saving failures, retain entered data, and restore usable controls.
- Confirm destructive actions with a named object and action verb.
- Keep buttons and numerical labels from overlapping at narrow widths.
- Do not infer dead code from a single static occurrence when dynamic references may exist.
- Do not describe this legacy application as fully accessible or fully tested from static checks alone.

## Daily logging refinement (November 17, 2026)

Wide desktop workout loggers use a two-column training ledger, keeping adjacent exercise histories visible together. Smaller screens retain the single-column sequence. Workout rows distribute space between previous sets, weight and reps so the editable values stay together on desktop and phones. Exercise names wrap with a 1.5 line height. Secondary card tools remain available below the name on phones. The nutrition target chips use a compact reference strip beneath the main progress card; meal actions use bordered, labelled buttons. Program cards distinguish the client identity from the workout title with a divider.

The install prompt uses theme-aware surfaces and a compact mobile layout. Its layer sits below app dialogs; mobile scroll containers reserve additional bottom clearance while it is visible. Dismiss is labelled for assistive technology. These refinements preserve data handlers, saved drafts, and the shared reduced-motion behavior.

## Organization and motion refinement

The centered desktop bottom navigation and full-width phone navigation retain their existing geometry. Home uses a clearer heading scale, quiet white statistic cards and aligned action groups. Desktop nutrition presents meals beside the coach plan so prescribed portions stay visible while logging; phones keep the sequential view. Cards share a 16px radius and legible heading rhythm. Short meal/program entrances and set-state transitions provide feedback, with no new dependencies, continuous animation or motion in reduced-motion mode. Navigation containers never animate their position.

## Nutrition-facts editor

The coach macro-target form deliberately resembles a product nutrition label: a bold heading and calorie total, strong horizontal rules, and stacked nutrient rows with gram inputs aligned on the right. Preserve this distinct form identity when refining general cards. Metadata fields use a tidy three-column layout on desktop and stack on phones. Runtime themes supply the surface/text colors; navigation geometry is unaffected.

The coach workspace has no mobile top brand/menu bar. Page content begins directly above the existing bottom navigation, with no reserved top-bar padding.

## Original brand character restored

The user's original dashboard is the visual reference: warm cream canvas, softly tinted cards, a dark brown/ink featured statistic, orange totals and primary actions, and bold, wide interface-font headings. Shared color values live in design-tokens.css. Local Manrope supplies bold graphic headings while Barlow remains available for supporting training data. Shadows and a restrained corner glow give key surfaces depth. Nutrition-facts styling, current layout organization, top-bar removal, and navigation geometry remain intact. Semantic status colors and reduced-motion behavior are preserved.

## Training-pass personality

The client workout header and coach overview share a dark brown/ink feature treatment with warm white text, peach metadata, and an orange action. The client's session card reads as a training pass, with a dashed header rule and a quiet exercise list. Program cards and dashboard section headers use short orange structural accents. Quick-action icons sit in tinted tiles with small pointer hover feedback. All feature text colors are owned by design-tokens.css. Existing navigation geometry, removed coach top bar, nutrition-facts editor, and reduced-motion behavior remain unchanged.


## UI/UX Master refresh, 2026-11-21

Design read: English fitness workspace, warm product surfaces with Manrope interface headings and Barlow training readouts. Dials: variance 4/10, motion 2/10, density 5/10. Client hierarchy is today's workout, quick metrics, supporting progress. Its primary action remains Log This Workout. Coach hierarchy is the command card, client metrics, activity and sessions; its existing primary New Program action is preserved.

Use raised cards against the existing warm canvas, 16–18px card corners, 12px task-button corners, larger readable exercise names, and consistent spacing. The existing dark workout/coach feature headers remain. Motion is limited to existing page feedback and a 160ms action lift that acknowledges pointer hover; reduced motion removes the lift. Nutrition-label rules and all graph controls remain. Navigation styling, dimensions, positions, order, and handlers are explicitly excluded from this refresh and compared against baseline browser measurements.
