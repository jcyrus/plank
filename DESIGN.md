# Design System — macOS Craft & Liquid Glass Chrome

## Mode

**Operate** — scanability, precision, restraint, and earned desktop familiarity.

## Visual Architecture (Two-Layer Model)

1. **Content Layer (Opaque — zero glass)**: Workspace canvas, Kanban columns, task cards, list tables, and inset grouped settings cards use pure luminance separation, hairline borders, and soft tinted ambient shadows. `backdrop-filter` is never applied to content cards or rows.
2. **Functional Layer (Liquid Glass Chrome)**: Applied selectively to floating controls and navigation chrome via `@utility glass-chrome` and `@utility glass-floating`:
   - Sticky Board Toolbar
   - Command Palette (`⌘K`)
   - Floating Bulk Action Bar & Undo Toast
   - Dropdown Menus, Popovers, Dialogs, Alert Dialogs, Suggestion Menu
   - Task Inspector sticky top header
   - Solid opaque fallbacks are automatically activated under `@media (prefers-reduced-transparency: reduce)`, and stronger borders under `@media (prefers-contrast: more)`.

## Color Tokens (`src/app/globals.css`)

| Role | Token | Light | Dark | Notes |
|---|---|---|---|---|
| Canvas | `--background` | `#fbfbfd` | `#111113` | Neutral cool-off-white / deep charcoal |
| Primary Text | `--foreground` | `#1d1d1f` | `#f5f5f7` | 16.28:1 (L) / 17.32:1 (D) |
| Column Well | `--column` | `#f2f2f7` | `#17171a` | Recessed lane behind elevated cards |
| Card Surface | `--card` | `#ffffff` | `#1e1e21` | Crisp elevated content surface |
| Sidebar | `--sidebar` | `#f5f5f7` | `#141416` | Dedicated navigation layer |
| Muted Text | `--muted-foreground` | `#5c5c66` | `#a1a1aa` | ≥5.92:1 on column/card/bg in both modes |
| Primary Fill | `--primary` | `#0068d6` | `#0a74e6` | White text: 5.31:1 (L) / 4.51:1 (D) |
| Primary Text | `--primary-text` | `#0062ce` | `#4ca6ff` | Links & active sidebar icons (≥5.77:1) |
| Destructive | `--destructive` | `#c92a22` | `#ff6961` | ≥5.47:1 on card in both modes |
| Hairline Border | `--border` | `rgba(15,23,42,0.08)` | `rgba(255,255,255,0.09)` | Structural separation |
| Input Edge | `--input` | `rgba(15,23,42,0.16)` | `rgba(255,255,255,0.16)` | Form control boundary |
| Focus Ring | `--ring` | `#007aff` | `#0a84ff` | Crisp keyboard focus indicator |
| Glass Fill | `--glass-bg` | `rgba(255,255,255,0.78)` | `rgba(28,28,32,0.78)` | Functional chrome only |

### Accents (`data-accent`)

Six calibrated workspace/label palettes (`harbor`, `kelp`, `signal`, `brass`, `plum`, `slate`). Each defines `--flag-mark` (for `SignalFlag`), `--flag` (high-contrast pill text/dot), and `--flag-bg` (soft 10–16% tinted pill background).

### Priority Semantics

Icon shape + semantic tone + `sr-only` text:
- `urgent`: Soft red pill (`bg-destructive/10 text-destructive`) with alert triangle
- `high`: Orange (`--priority-high`) 3-bar indicator
- `medium`: Warm amber (`--priority-medium`) 2-bar indicator
- `low`: Muted neutral (`text-muted-foreground`) 1-bar indicator

## Typography

- **UI Sans**: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
- **Monospace**: `Geist_Mono` (`--font-geist-mono`) via `next/font/google` for task keys (`SYNC-573`), shortcut keycaps (`⌘K`, `⌘\`, `⌘↵`), and code blocks.
- **Scale**:
  - `h1`: `22px` (`1.375rem`), weight `600`, tracking `-0.022em`
  - `h2`: `13px` (`0.8125rem`), weight `600`, tracking `-0.01em`
  - Card title: `13.5px`, weight `500`, leading `1.38`, tracking `-0.006em`
  - Body/controls: `13.5px`–`14px`, leading `1.45`
  - Metadata/keys/pills: `11px`–`12px`, `tabular-nums`

## Concentric Radii & Elevation

- `--radius-sm`: `6px` (`<kbd>` caps, micro badges, task key pills)
- `--radius-md`: `9px` (buttons, inputs, selects, sidebar rows, menu items)
- `--radius-lg`: `12px` (task cards `11px`, dropdowns/popovers `12px`)
- `--radius-xl`: `16px` (Kanban columns, dialogs, command palette, bulk bar, detached desktop Task Inspector, grouped settings cards)
- **Motion**: Apple spring-out curve `cubic-bezier(0.32, 0.72, 0, 1)`, 150–250ms transitions; `prefers-reduced-motion: reduce` collapses movement while keeping short opacity fades.

## Touch & Contrast

- Every control grows on touch screens (`pointer-coarse:`): buttons `36-38px`, fields `40px`, list rows about `40px`, table rows `44px`. `touch-target` makes the pressable height at least `44px`; the element has to be positioned.
- Text, labels and placeholders use `text-muted-foreground` at full strength. Lower opacities of it are for icons and borders only, because they fall under 4.5:1 in light mode.
- Each page has one `h1`. Where its name is already in sight in another form (an open chat, an editor), the `h1` is `sr-only`.

## Key Layout & Component Patterns

- **Workspace Shell**: Collapsible `236px` (`14.75rem`) desktop sidebar toggled via header button or `⌘\` (persisted in `localStorage`). Under `768px` it is a single-row bar (menu, workspace, search, account), and the menu button opens every board and workspace link in a left sheet; its dot marks unread notifications. "Skip to content" is the first keyboard stop.
- **Board sub-pages**: The open board lists Tasks, Knowledgebase and Chat under its name in the sidebar, one level deep, without icons. `BoardTabs` shows the same links above the page only on phones and while the sidebar is hidden.
- **Board Toolbar**: 3-zone sticky `glass-chrome` bar — Leading (sidebar reveal + board title + task count pill), Center/Trailing (Apple Segmented Control `Board | List` + Filter trigger with count badge + grouped utility icons), Far-trailing single prominent `+ New task` CTA. Two rows on phones: the name with the actions as icons, then the tabs with Board/List.
- **Kanban Columns**: `296px` (`18.5rem`) concentric `rounded-2xl` lanes, subtle status indicator dot, pill count, hover/focus-disclosed drag grip and options menu (`opacity-35` at rest, `100%` on hover/focus/touch), `.plank-scroll` thin scrollbars, and `scroll-fade-y`/`scroll-fade-x` edge fades.
- **Kanban Scrolling**: The mouse can pull the board sideways by its empty space (`useDragScroll`); `grab` cursor only when there is more to show.
- **Task Cards**: Key and priority, title (three lines at most), up to three labels then `+N`, and a footer for due date, description, files, comments and overlapping avatars, left out when empty. Copy link and full view appear top right on hover or keyboard focus, hidden on touch.
- **Task Inspector Full View**: The same sheet at full window width (`data-full`, `?full=1`); from `lg` the metadata card becomes a sticky `22rem` right column. Only classes change, so drafts survive the switch.
- **Task Inspector Sheet**: Detached floating panel on desktop (`sm:inset-y-2 sm:right-2 sm:rounded-2xl`), sticky `glass-chrome` key header, seamless editable title, grouped inset `<dl>` metadata card, elevated TipTap toolbar, and avatar-backed comment cards.
- **Knowledgebase**: A sticky `14rem` page list beside the page (a left sheet on phones). Outline `New page` and `New table` sit above the list and `Archived pages` below it. Text is at most `48rem` wide; tables use the full width. Long titles are cut with an ellipsis.
- **Typed Tables**: Rows at least `38px` tall with in-place editing, in one `rounded-2xl` surface that scrolls sideways. The first column and the options column stay in view; the first is `9rem` wide while the table has under `36rem` (a container query, not the window). Tables written inside text are only as wide as their columns.
- **Chat Page**: The same `14rem` list, with `New chat` above it, beside one bordered thread at most `44rem` wide. With several drafts, only `Add all` is primary. The monthly allowance shows under the message field from 80%; until then the sidebar has it.
- **Chat Card**: Non-modal floating card, bottom right (`25.5rem` wide, larger on request, full screen under `768px`). It replaces its own pill button, which hides while the bulk bar is shown. Drafts sit in one divided, inset list under the newest reply.
- **Usage Meters**: One thin bar, always beside its number as text. Primary, then `priority-high` from 80%, then destructive at the limit.
- **Secondary Pages**: Inset grouped cards (`rounded-2xl border bg-card shadow-(--card-shadow) divide-y`), clean `← Board` breadcrumb pill, and composed empty states.
- **Settings navigation**: `SettingsTabs` places Base UI tabs in a borderless sticky header matching the opaque canvas, using the Board/List segmented control tokens. Center content up to 56rem. Keep inactive panels mounted to retain drafts. The URL fragment selects a panel, defaulting to General. Use one page scrollbar, with creation controls before lists, hairline row separators, and inline editing on demand.
