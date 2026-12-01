# zer0bot brand

## Name and tagline

- Always **zer0bot**: lowercase, with the digit zero. Never "Zer0bot", "ZeroBot" or "zer0 bot".
  At the start of a sentence, keep it lowercase.
- Tagline: **zero lock-in. every model. one chat.** (lowercase, three short beats, full stops).

## Logo

- Wordmark: `zer0bot` in Inter, semibold, with the `0` drawn as a ring/orb in the accent colour.
- The ring alone is the app icon (`apps/desktop/resources/icon.png`), the tray icon
  (`tray*.png`, plus monochrome `trayTemplate*.png` for the macOS menu bar), the loading spinner
  and the "thinking" animation. One component draws it everywhere: `Ring` in
  `apps/desktop/src/renderer/src/Ring.tsx`, with four variants:
  - `static`: still ring (headers, About)
  - `draw`: the ring draws itself once (empty states, welcome)
  - `orbit`: a light travels around the ring (working, thinking, loading)
  - `pulse`: gentle breathing (streaming)
- All variants stop when the OS or the user turns on reduced motion.
- Clear space around the ring: at least a quarter of its diameter. Don't recolour it outside the
  palette, add effects, or put it on busy images.

## Colour

Dark-first, quiet surfaces, **one** accent used sparingly (send button, focus rings, active
toggles, the ring). Everything is a CSS custom property, so themes only change tokens.

**zer0 Classic** (the original brand palette):

| Token | Value | Use |
|---|---|---|
| `--z-bg` | `#0A0A0B` | window background |
| `--z-surface` | `#141416` | panels, sidebar |
| `--z-surface-2` | `#1C1C1F` | inputs, cards, hover |
| `--z-fg` | `#EDEDED` | text |
| `--z-muted` | `#8A8A8F` | secondary text, icons |
| `--z-accent` | `#00E5FF` | electric cyan accent |

Theme presets (Settings → Appearance): **Graphite** (the default: soft Obsidian-like greys,
`#191919` / `#1E1E1E` / `#262626`, cyan `#33D6EA`), **Obsidian** (violet `#8A7CF7`),
**zer0 Classic**, **Nord** and **Midnight**, each with a light variant. "Follow system" is the
default theme mode. A custom accent is automatically darkened or lightened until it meets WCAG AA
contrast, and text on the accent switches between black and white.

Status colours (red, amber) are reserved for errors and warnings and always come with an icon and
text.

## Type

- **Inter** (variable) for the UI, **JetBrains Mono** (variable) for code. Both are bundled with the
  app; nothing loads from a CDN.
- Body 15px, small text 11–13px, headings semibold, not bold. Users can scale text and the whole
  app.

## Motion

- Subtle and quick: 150ms for hovers and colour changes, 200–300ms for panels, using one easing
  curve (`--z-ease`). Nothing bounces.
- Respect reduced motion (OS setting or Settings → Appearance → Motion).

## Voice

zer0bot's default persona is "direct, witty, and genuinely helpful": concise by default, deep when
asked, honest about uncertainty, never padded. UI copy follows the same rules:

- Short, plain sentences. "Connect a model", not "Please configure a provider to continue".
- Say what happened and what to do next: "Port 4891 is already in use." "Wrong password."
- No exclamation marks, no emoji in UI copy, no blame ("you did X wrong").
- Empty state: the ring, "What are we building today?" and four suggestion chips.
