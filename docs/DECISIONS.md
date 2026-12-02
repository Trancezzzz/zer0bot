# Decisions

1. **Small typed IPC layer instead of electron-trpc.** One zod contract in `@zer0bot/core` drives
   main-side validation and renderer types. Fewer deps; electron-trpc lags tRPC releases.
2. **TypeScript 6.0, not 7.** typescript-eslint supports `<6.1`.
3. **Packages are created when their phase starts.** `providers`, `tools`, `rag`, `ui` don't exist
   yet; empty packages would just be noise.
4. **Desktop tests run Vitest inside Electron (`ELECTRON_RUN_AS_NODE=1`).** better-sqlite3 is
   rebuilt for Electron's ABI on install, so plain Node can't load it.
5. **No plaintext key fallback.** If `safeStorage` is unavailable, or Linux reports the
   `basic_text` backend (no keyring), saving a key fails with a clear error.
6. **Theme follows the OS via `nativeTheme.themeSource`.** CSS uses `prefers-color-scheme`, so a
   future theme setting only has to change `themeSource`.
7. **Light-theme accent is `#00849A`.** `#00E5FF` on white fails WCAG AA contrast for text.
8. **Preload is bundled as CJS** (sandboxed preloads can't load ESM or node_modules). It bundles
   zod via `@zer0bot/core`; acceptable for now (~160 kB).
9. **Official SDKs where they exist.** Anthropic via `@anthropic-ai/sdk`, OpenAI-compatible via
   `openai`. Ollama has no official JS SDK requirement and a tiny NDJSON API, so it uses fetch.
10. **SDK clients never read env vars.** Base URL / auth token / org are pinned explicitly, so a
    user's shell `ANTHROPIC_*` / `OPENAI_*` variables can't redirect zer0bot's traffic.
11. **Anthropic reasoning isn't replayed.** Unified reasoning parts carry no signature, so they're
    dropped when sending history back. "Think" maps to adaptive thinking with summarized display.
12. **Server-side refusal fallbacks (`fallbacks: "default"`) are on** for models that support them;
    the switch is surfaced as a notice chunk.
13. **Registry OpenAI prices are from 2025 docs** and should be re-checked; Anthropic entries are
    from the 2026-11 model table.
14. **Main process bundles all JS deps** (only `better-sqlite3` is external): faster startup and pnpm's
    nested node_modules aren't resolvable from `out/main`.
15. **Sidebar is bot-first.** Each bot (persona) owns its chats; selecting a bot opens its latest
    conversation. Pinned bots render as tiles. Visual language is zer0bot's own (ring-eye avatars,
    brand palette), not a copy of any other product's UI.
16. **Plain React state + small IPC hooks for now** instead of Zustand/TanStack Query: data flows are
    still simple (list + reload on `data:changed`). Revisit when Compare/Canvas add shared state.
17. **Stop works by conversation id**, so a reply started before the pane re-mounted can still be stopped.
18. **Native `<dialog>`** for modals: focus trap, Esc, and inert background for free.
19. **Lucide icons everywhere** (avatars, badges, notices) instead of emoji/glyphs: consistent
    rendering across OSes and themes. Bot avatars store a Lucide icon name from a curated set.
20. **Context meter is an estimate** (≈4 chars/token); exact usage comes from the provider after a reply.
21. **Sortable tables reorder DOM rows directly.** shortcut: React doesn't own the new order, so a
    re-render may restore it; fine for finished messages, revisit if tables become interactive.
22. **e2e uses a scripted OpenAI-compatible server**, not a real model: deterministic, free, offline,
    and it exercises the real adapter, streaming, persistence and rendering paths.
23. **`ZER0BOT_USER_DATA` env var** points the app at an isolated profile (tests/demos never touch
    real user data).
24. **e2e launches with occlusion detection disabled**: when another window covers the app, Chromium
    stops painting and Playwright screenshots hang. Playwright `recordVideo` also hangs with
    Electron 45, so the suite captures step screenshots instead.
25. **Sidebar previews strip markdown** so they read as plain text.
26. **Images are files, not DB blobs.** Stored under `<userData>/attachments/<uuid>.<ext>`, referenced
    by `image_ref` parts, read back to base64 only when sending; served to the UI by a `zfile:`
    protocol that accepts nothing but `<uuid>.<png|jpg|webp|gif>`.
27. **Deep links never send.** They open a chat or prefill text; the user presses Enter.
28. **One renderer bundle, three windows** (main, `#quick`, `#capture`) to keep the build simple.
29. **Quick Ask always uses the zer0bot persona** and opens a fresh chat each session.
30. **No gradient text.** The "Thinking…" label pulses in a solid colour instead.
31. **Own downloader instead of node-llama-cpp's**: we need pause/resume via HTTP Range and
    SHA-256 verification; checksums come from Hugging Face's tree API at download time, so the
    catalogue never hard-codes hashes that could drift.
32. **Fit uses dedicated VRAM only.** Vulkan on Windows reports dedicated + shared memory as one
    total (`unifiedSize` is the shared part); shared memory is far slower, so it's shown but not
    counted.
33. **Images aren't sent to built-in models** (current catalogue is text-only); the model is told an
    image was attached so it can say it can't see it.
34. **node-llama-cpp is external to the main bundle** (native binaries + dynamic loading).
35. **The real-model e2e is opt-in** (~400 MB download); the default suite stays offline and fast.
36. **Compare replies are sibling branches.** No separate data model: Compare inserts one user
    message and N assistant siblings; "Continue with this answer" is a branch switch, so history,
    regenerate and export all keep working.
37. **OAuth via loopback, PKCE only, official flows only.** `OAuthProvider` is pluggable; OpenRouter
    is the first. A random `state` is checked on the callback.
38. **Bedrock and Vertex are deferred** rather than half-done: both need cloud-specific credential
    chains (SigV4 / Google ADC), not just an API key.
39. **`@Bot` mentions borrow the bot's instructions and default model for one message**; the
    conversation stays with the current bot.
40. **CUDA binaries are excluded** (`ignoredOptionalDependencies`): several hundred MB and they blow
    the 200 MB installer budget; Vulkan runs on NVIDIA/AMD/Intel GPUs.
41. **Tool risk levels drive approvals.** `none` (local, read-only) runs freely; `external` (sends
    data out) and `execute` (runs code / MCP) ask every time unless the user chose "Always allow".
42. **Code runner = throwaway sandboxed Chromium renderer**, not Node's `vm` (which isn't a security
    boundary): no Node, no preload, a session that cancels every request and denies every
    permission, and a hard timeout that destroys the renderer.
43. **read_url blocks private networks** (loopback, RFC 1918, link-local incl. cloud metadata,
    CGNAT, ULA) and re-checks every redirect hop; robots.txt is honoured.
44. **Agent steps are ordinary messages**: assistant(tool_call) → tool(tool_result) → assistant…
    so branching, regenerate, export and history need nothing special. Models without native
    tool calling get tools described in the prompt and `<tool_call>` blocks parsed from text.
45. **Knowledge attaches to bots** (a bot is this app's "project": shared instructions, default
    model, and now files). Chat-level files are still per-message attachments.
46. **Hybrid retrieval in SQLite**: FTS5 (BM25) + sqlite-vec KNN, fused with reciprocal-rank fusion.
    Vector tables are per embedding size (`knowledge_vec_<dim>`) with a bot partition key.
47. **Embeddings default to local** (nomic-embed-text v1.5 via the built-in engine). Without an
    embedding model, search is keyword-only. Local-only chats never send their query to a cloud
    embedding model (keyword search is used instead).
48. **Parsing runs in a worker thread** (`knowledge-worker.ts`, bundled by electron-vite); only DB
    writes and embedding calls happen on the main thread.
49. **e2e hardening**: windows are click-through at the OS level (the developer's desktop is live),
    screenshots are best-effort, and the main window is located explicitly because the pre-warmed
    Quick Ask window can open first.
50. **Graphite is the default theme**: a neutral, Obsidian-style grey that is easier on the eyes for
    long sessions than near-black; "zer0 Classic" keeps the original brand palette.
51. **Custom accents are corrected, not rejected**: nudged until they reach 4.5:1 against the
    surface; text on accent picks black or white by luminance.
52. **Density uses Tailwind v4's `--spacing`**; text size scales `rem`, so every utility follows.
53. **Explicit `minify: true`**: electron-vite 6 / Vite 8 ship unminified bundles by default.
54. **`@zer0bot/core` is side-effect-free and keeps zod in `schemas.ts`**, so the renderer can import
    constants without bundling the validator (main and preload still validate).

## 2026-12-01 — Phase 8

- **Backups drop key ciphertexts.** safeStorage ciphertext only decrypts on the machine that made
  it, so it is useless (and a liability) in a backup. Keys travel only inside a password-encrypted
  backup and are re-encrypted with safeStorage on restore.
- **Restore = stage + restart.** Swapping the SQLite file under an open connection is unsafe, so
  the backup is unpacked to `restore-pending/` and applied before the database opens on next launch.
- **Imports get fresh ids** so importing the same archive twice never collides; branches keep their
  shape via an id map.
- **Local API model ids are `provider/model`**; a bare model id resolves to the first connected
  provider that lists it. No CORS headers, so browsers can't use it; bearer token required.
- **App lock is enforced in IPC**, not drawn over the UI: while locked only `lock:*` and
  `appearance:get` are served. Windows Hello has no Electron API, so Windows/Linux use a password.
- **Voice input is cloud-only for now** (OpenAI / Groq transcription via the official SDK);
  read-aloud uses OS voices (`speechSynthesis`) so it works offline. Local Whisper/Piper deferred.
- **Generated images are stored on the assistant message**; when the chat continues they are sent
  to models as a `[generated image: …]` note because providers reject images in assistant turns.

## 2026-12-01 — Phase 9

- **License: MIT** (the spec says open source without naming one; MIT is the simplest permissive
  choice). Releases publish to `Trancezzzz/zer0bot` (public, so installed apps can fetch updates
  without a token).
- **Only native modules are runtime `dependencies`.** electron-vite bundles everything else, so
  the desktop package lists `better-sqlite3`, `sqlite-vec` and `node-llama-cpp` as dependencies
  and the rest as devDependencies; electron-builder then ships just those. Installer: 141.6 MB.
- **macOS: per-arch builds instead of universal** (native binaries are per-arch packages that
  pnpm installs for the current CPU only). Windows: x64 only for now (sqlite-vec has no Windows
  arm64 build).
- **Releases publish immediately** (`releaseType: release`): installed apps only see published releases, so a draft would hold back the update.
- **Electronegativity** gates CI on HIGH findings; window security flags are spelled out at each
  `new BrowserWindow` so the static scan sees them.
- **Logs**: warnings and errors from the main process go to `<data>/logs/main.log` (1 MB rotation)
  with credential-looking strings redacted; chat content is never logged. "Copy diagnostics" in
  About copies versions, OS, connected provider ids and recent log lines.
- **PowerPoint and Excel** are parsed with fflate + small XML readers (slide text; sheets as
  tab-separated rows) instead of adding parser dependencies.
- **i18n without a library.** A typed `en` catalog plus `t(key, vars)` covers what's needed
  (placeholders, fallback to English, `lang` attribute); dates and numbers already format with the
  OS locale via `toLocale*`. Plurals can move to `Intl.PluralRules` when a second language lands.
- **Idle memory budget is borderline, by measurement.** Pre-warming the Quick Ask window costs
  ~36 MB but is what makes the hotkey open in well under 300 ms; we keep it and report the real
  number instead of tuning the test.

## 2026-12-01 — Bots, customisation, tools

- **No starter bots.** They were placeholder content. Cleanup is non-destructive: a starter is
  only deleted if it has no messages; otherwise it becomes an ordinary bot. Per-bot settings
  (starters, temperature, max tokens) live in the existing `personas.params` JSON, so no migration.
- **Free tools use official, documented APIs only:** Wikipedia's REST search, DuckDuckGo's
  Instant Answer API, Open-Meteo and Frankfurter. We don't scrape search-engine result pages
  (their terms forbid automated access); SearXNG (self-hosted) is the free full-web option.
  Free search is the default so web search works out of the box; it still asks before
  each search unless the user trusts the tool.
- **Grammar-constrained tool calls for the built-in engine.** node-llama-cpp's function calling
  forces valid JSON for a real tool, which fixes small models echoing the tool catalog. Its
  grammar makes every property required, so optional properties may be null and nulls are
  dropped before the tool runs.
- **Sandboxes: WSL 2 on Windows, Docker/Podman elsewhere, Alpine Linux everywhere.** WSL needs
  no extra install on most Windows 11 PCs and gives each bot a real, separate distro; the image is
  Alpine's official minirootfs (≈3.7 MB, SHA-256 from Alpine's release feed). Inside, `automount`
  and `interop` are off so the bot can't reach Windows files or launch Windows programs. "Full
  access" means full access inside the box (root, network, packages), never to the host. Known
  limit: WSL 2 and container networking can reach services on this PC's network (as any program
  inside a VM can); documented in SECURITY.md.

- **Per-bot boxes, informed by Grok Bot.** Grok Bot gives an account one shared Linux VM; each Bot
  gets its own screen on it, and files, browser sessions and logins are shared between Bots
  (reviewers flag this, plus the lack of a per-action audit log). We keep one tiny isolated box per
  bot and borrow what works: a watchable side panel with a busy indicator, user takeover (typing
  commands), and add what reviewers missed: a persistent activity log of every command with who ran
  it. No always-on VM: boxes run only while used.

- **Tools always on (no Search/Tools buttons).** Every chat gets the configured tools plus a short
  generated guide in the system prompt ("You have tools… when to use them"), built only from the
  tools that chat actually has. Look-ups and the sandboxed code runner are trusted by default so
  bots act without interrupting; MCP tools and non-full-access sandboxes still ask, and local-only
  chats always ask before anything leaves the computer. Callers can still opt out with
  `tools: false` (no UI uses it).

- **Web search runs on the user's own SearXNG.** The keyless Wikipedia/DuckDuckGo-answers source was
  not web search ("best laptop 2026" returned an article on a music genre). Free web-search APIs with
  real coverage don't exist, and zer0bot itself still never scrapes result pages: it installs
  SearXNG, open-source meta-search software, on the user's computer (WSL distro or Docker container,
  bound to 127.0.0.1). The user's own engine queries Google, Bing, Brave and others, like a browser
  would. The server runs as a foreground child process zer0bot owns, because WSL kills background
  jobs when their wsl.exe exits. A fallback chain (local engine, key provider, free sources) keeps
  search answering while it installs or if an engine is blocked.
- **Projects group chats across bots** (folders, not separate bots): instructions append to the
  bot's own, and the project's default model beats the bot's but not an explicit pick.
- **Knowledge has an owner id, not a bot FK**: `knowledge_sources.bot_id` holds a bot id or a project
  id. Without the FK, files of owners deleted by sync on another device are swept at startup.
- **Default agent step limit is 25** (spec said 10): the user asked for a more autonomous, Grok-like
  bot. Existing installs keep their saved limit; approval prompts still guard risky tools.
- **Location is opt-in and coarse**: a typed city (Open-Meteo geocoding) or a one-off IP lookup
  (ipapi.co) only when the user presses Detect. Only the place name and timezone reach the model.
- **No Windows publisherName until builds are signed**: with it set, electron-updater rejects every
  unsigned installer (0.1.2–0.1.6 could never auto-update on Windows). Updates are still checked
  against the SHA-512 in latest.yml, served over HTTPS from GitHub Releases.
