# DESIGN — MuseMux

Visual direction: a **control room** for daily work (archetype: *Operate / Monitor*), not a landing page.
Because this app is opened over and over, what matters most is "where was I?" (active account, last quota,
login status) and information density that is still readable — not a hero, a slogan, or decoration.

## Palette (dark-only in v0.1)

| Token | Value | Rationale |
| --- | --- | --- |
| `--bg` | `#0c0e12` | Deepest background, a faintly blue neutral so it isn't flat black |
| `--surface` | `#12151c` | Sidebar & modals, one step up from bg |
| `--surface-2/3` | `#181c25` / `#1f2430` | Card hover / active card & fields |
| `--border`, `--border-strong` | `#222836`, `#333c4f` | Thin hairlines; strong for inputs & controls |
| `--text` | `#e9ecf3` | Primary text (15.4:1 on surface) |
| `--text-2` | `#a7b0c0` | Secondary text (8.4:1) |
| `--text-3` | `#8d97a9` | Hints, emails, small labels (6.2:1 on surface; 5.3:1 on surface-3) |
| `--accent` | `#f5a524` | Amber — signal/energy: primary action, quota, 2FA codes. Not default blue/violet |
| `--accent-ink` | `#1c1200` | Text on amber buttons (9.1:1) |
| `--ok` | `#56d364` | Only for "logged in" status (9.5:1) |
| `--bad` | `#ff6b6b` | Quota ≥85%, errors, destructive actions (6.6:1) |

Usage rule: amber only for 1 thing per screen (primary action OR active quota status), green/red strictly status.
Error text uses `#ffb8b8` on `#2a1616` (10.4:1).

Contrast is measured with the WCAG formula (not by feel): main pairs 4.9–16:1; `--text-3` on `--surface-3` 5.3:1
(previously `#808a9b` = 4.45:1 → bumped). Progress bar track `--surface-4 #2f3747` so it reads on top of an active card.

## Typography

- **IBM Plex Sans Variable** — UI, headings, buttons. Chosen because it feels "instrument/console", not default Inter.
- **IBM Plex Mono** — emails, URLs, quota numbers, 2FA/TOTP codes, keycaps, paths. Angular & consistent at small sizes.
- Scale: 10–11px mono metadata, 12.5–13px body, 18px modal titles, 26px empty-state titles.
- Uppercase only for eyebrows/section labels (10.5px, letter-spacing 0.12–0.14em).

## Shape & rhythm

- Radii: 6px (inputs/buttons), 10px (account cards, menus), 14px (modals, step panels).
- Spacing: 4/8/12/16 grid; sidebar fixed at 300px (so the quota column has room), titlebar 40px (aligned with the Windows control overlay), top bar 48px.
- Title bar uses `titleBarStyle: 'hidden'` + `titleBarOverlay` (color `#0c0e12`) → a single dark surface, native window buttons remain.

## States that must be visible

- Account: **logged out** (text, no dot) · **logged in** (green dot) · **loading** (progress bar under the top bar) · **load error** (red URL chip + error message).
- Quota: bar + number `62% · reset 3d`; ≥85% red bar; not checked yet / failed = short text (details in the tooltip & Edit account).
- Buttons/menus: hover, active, focus-visible (2px amber outline), disabled (opacity 0.45–0.55).
- `prefers-reduced-motion` turns animations off.

## Deliberately NOT used

- Gradients, glassmorphism/blur, hero, 3-column feature grid, giant stat numbers, topper icons — useless in an operational app.
- Light theme: not yet (v0.1 dark-only). If it's added later, every color value must be re-measured in both themes.
- Shadows only on elements that actually float (menus, modals, toasts).

## Implementation notes

- Fonts are bundled via `@fontsource` (offline, no Google Fonts fetch).
- `color-scheme: dark` on `:root` so native controls (radio, scrollbar) go dark too.
- Icons: 24×24 Feather-style stroke SVG set (inline, `currentColor`).
