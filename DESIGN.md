# DESIGN.md — Hivemark Design System

Status: locked

## 1. Visual World
**Warm Paper Blackboard.** Calm, high-contrast editorial light mode inspired by archival engineering notebooks and technical schematics. Surfaces rely on crisp `1px` hairline borders and subtle tonal steps rather than drop shadows or gradients.

## 2. Color Tokens & Contrast Pairs
| Token | Value | Usage | Contrast vs Canvas / Surface |
|---|---|---|---|
| `--hm-canvas` | `#F8F7F4` | Primary page & board canvas | — |
| `--hm-surface` | `#FFFFFF` | Cards, panels, dialogs, table rows | — |
| `--hm-subtle` | `#F1EFEA` | Sidebar rail, column tracks, code blocks | — |
| `--hm-subtle-hover` | `#E7E3DB` | Secondary button hover | — |
| `--hm-border` | `#E4E1DA` | `1px` structural hairlines & dividers | — |
| `--hm-border-strong` | `#CCC7BC` | Hover borders, active inputs | — |
| `--hm-ink` | `#171614` | Primary headings, body copy, IDs | `17.5:1` on `#FFFFFF` |
| `--hm-ink-muted` | `#5A5751` | Secondary labels, metadata, timestamps | `6.7:1` on `#FFFFFF` |
| `--hm-accent` | `#0F6B54` | Primary CTA, active nav, `done` state | `6.3:1` on `#FFFFFF` |
| `--hm-accent-hover` | `#0B5542` | Primary CTA hover | `8.2:1` on `#FFFFFF` |
| `--hm-accent-tint` | `#E9F5F1` | Subtle active background / Tier 1 tint | `#0F6B54` text `5.7:1` |
| `--hm-accent-border` | `#BCE3D7` | Accent badge / verified card border | — |
| `--hm-amber` | `#B45309` | Claimed lease / Tier 2 medium badge | `4.9:1` on `#FFFFFF` |
| `--hm-amber-tint` | `#FEF3C7` | Claimed badge surface | `#92400E` text `6.8:1` |
| `--hm-amber-ink` | `#92400E` | Amber badge readable ink | `6.8:1` on `#FEF3C7` |
| `--hm-amber-border` | `#FCD34D` | Amber badge border | — |
| `--hm-crimson` | `#B91C1C` | Evidence Gate errors, high-tier / lock alert | `6.4:1` on `#FFFFFF` |
| `--hm-crimson-hover` | `#991B1B` | Destructive button hover | `8.2:1` on `#FFFFFF` |
| `--hm-crimson-tint` | `#FEE2E2` | Error alert surface | `#991B1B` text `7.4:1` |
| `--hm-crimson-ink` | `#991B1B` | Crimson alert / badge readable ink | `7.4:1` on `#FEE2E2` |
| `--hm-crimson-border` | `#FECACA` | Error alert / badge border | — |
| `--hm-cobalt` | `#1D4ED8` | `[[wikilink]]` interactive links & clusters | `6.7:1` on `#FFFFFF` |
| `--hm-cobalt-tint` | `#EFF6FF` | Cluster pill background | `#1E40AF` text `8.2:1` |
| `--hm-cobalt-ink` | `#1E40AF` | Cobalt badge readable ink | `8.2:1` on `#EFF6FF` |
| `--hm-cobalt-border` | `#BFDBFE` | Cobalt badge border | — |

## 3. Typography
- **UI & Headings:** `'Plus Jakarta Sans', 'Noto Sans Myanmar', system-ui, sans-serif`
- **Monospace (IDs, SHAs, prices, code only):** `'JetBrains Mono', ui-monospace, monospace`
- **Dashboard Scale (Operate Mode):** `12px` metadata (`1.4`), `13px` controls/cards (`1.45`), `14px` body (`1.55`, `1.65` for Burmese Markdown), `18px` view title, `22px` drawer title.
- **Landing Scale (Persuade Mode):** `16px` body (`65ch` max measure), `clamp(2.25rem, 4.2vw, 3.5rem)` hero `h1` (`-0.03em` tracking).

## 4. Spacing, Radii & Elevation
- **Base unit:** `4px`. Control padding `8px 14px`, card padding `14px 16px`, section gap `24px` (Dashboard) / `96px` (Landing).
- **Radii:** `6px` buttons/inputs/badges, `10px` cards/dialogs/app-frames, `9999px` status dots only.
- **Elevation:** Flat `1px solid var(--hm-border)` by default. Dialogs only: `0 18px 40px -16px rgba(23, 22, 20, 0.14)`.

## 5. Motion
- **Dashboard (Operate):** `150ms–200ms cubic-bezier(0.22, 1, 0.36, 1)` on `transform`, `opacity`, `border-color`.
- **Landing (Persuade):** Single `hm-enter` hero reveal (`320ms`) and SVG pulse lines (`3s` loop).
- **Accessibility:** Honor `@media (prefers-reduced-motion: reduce)` globally including `::view-transition-*`.

## 6. Five Core Principles
1. **Hairlines over shadows.** Do separate surfaces with `1px` `--hm-border`; never stack blurred drop shadows.
2. **Mono means data.** Do use `JetBrains Mono` for `TASK-042`, commit SHAs, and token prices; never use mono for decorative headings.
3. **One accent, clear states.** Do reserve `--hm-accent` (`#0F6B54`) for primary actions and verified completion; never tint inactive cards with saturated fills.
4. **Native platform first.** Do use `<dialog>`, View Transitions, and Container Queries; never rebuild modal focus traps by hand.
5. **No decorative clutter.** Never add eyebrows/kickers above headings, gradient text, emojis as UI icons, or one-sided colored bars on rounded boxes.

## 7. Originality Signature
1. **Wikilink Threading Highlight:** Hovering or focusing a task card highlights sibling cards sharing the same `cluster` or `depends_on` link while softly receding unrelated cards (`opacity: 0.45`).
2. **Live Agent Lease Pulse:** Claimed tasks display the agent badge paired with a `tabular-nums` 30-minute TTL countdown and subtle pulse indicator on both Kanban cards and Graph nodes.

## 8. Anti-Slop Checklist
- Zero purple-to-blue gradients or neon glows.
- Zero gradient headline text.
- Zero eyebrow labels above headings.
- Zero generic 3-column icon-title-blurb feature grids.
- Zero emojis standing in for `lucide-react` icons.
