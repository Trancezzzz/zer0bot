# \# zer0bot: Project Spec (CLAUDE.md)

# 

# > Save this file as `CLAUDE.md` in the root of an empty repo. Claude Code reads it

# > automatically at the start of every session. Treat it as the source of truth for

# > the project.

# 

# \## 1. What we're building

# 

# zer0bot is an \*\*original, open-source desktop application\*\*: a native app for

# Windows, macOS, and Linux that users download, install, and launch like any other

# program. It is \*\*not a website or a hosted web app\*\*. There's no web server to deploy,

# and no browser tab. Everything runs on the user's own computer.

# 

# zer0bot is an AI chat client that talks to many AI providers through their \*\*official

# public APIs\*\* and to \*\*local models running on the user's machine\*\*, all from one

# clean interface.

# 

# \- Tagline: \*\*"zer0bot: zero lock-in. every model. one chat."\*\*

# \- Category: multi-provider desktop LLM client (similar in spirit to Jan, LM Studio's

# &#x20; chat, Msty, or Chatbox). It's our own product with its own name, design, and code,

# &#x20; and it does not copy any other company's branding, assets, or proprietary UI.

# \- Users bring their own API keys or run local models. zer0bot does not resell access

# &#x20; or bypass any provider's terms.

# \- Local-first: all chats, files, settings, and keys live on the user's device. It works

# &#x20; fully offline with local models.

# 

# \## 2. Ground rules for the coding agent

# 

# \- This is a \*\*desktop app\*\*. Do not build a Next.js site, a hosted backend, or anything

# &#x20; that needs a server deployment. The UI runs inside Electron's window; the logic runs

# &#x20; in Electron's main process.

# \- Use only \*\*official, documented provider APIs and SDKs\*\*. If a provider has no

# &#x20; official third-party sign-in, use API keys. No scraping, no reuse of consumer-app

# &#x20; sessions or cookies, no impersonating official clients.

# \- Use secure defaults: OS-level secret storage, all provider calls from the main

# &#x20; process, a locked-down renderer, and no telemetry unless the user opts in.

# \- Use TypeScript strict mode everywhere. No `any` without a comment explaining why.

# \- Write tests alongside features. Every provider adapter gets mocked-HTTP unit tests.

# \- Work in phases (section 15). At the end of each phase: run lint, typecheck, and

# &#x20; tests, make sure `pnpm dev` launches the app, update `docs/PROGRESS.md`, and commit.

# \- When a requirement is unclear, choose the simplest option that fits this spec, write

# &#x20; the decision in `docs/DECISIONS.md`, and keep going.

# \- Never hard-code secrets.

# 

# \## 3. Platform and stack

# 

# \*\*Why Electron:\*\* zer0bot needs Node.js in the app itself for provider SDKs, MCP

# servers over stdio, document parsing, SQLite, and running local models in-process.

# Electron gives one TypeScript codebase for all of that on every desktop OS.

# 

# | Layer | Choice |

# |---|---|

# | App shell | Electron (latest stable) |

# | Build tooling | electron-vite + pnpm workspaces |

# | UI (renderer) | React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui, Radix, lucide-react |

# | State | Zustand (UI), TanStack Query (data from main process) |

# | Main ↔ UI | Typed IPC via electron-trpc (or a small typed IPC layer), validated with zod |

# | Database | SQLite via better-sqlite3 + Drizzle ORM, stored in the OS app-data folder |

# | Vector search | sqlite-vec |

# | Secrets | Electron `safeStorage` (backed by macOS Keychain, Windows DPAPI, Linux libsecret) |

# | Built-in local models | node-llama-cpp (runs GGUF models in-process, GPU when available) |

# | Testing | Vitest, MSW (HTTP mocks), Playwright for Electron (e2e) |

# | Packaging | electron-builder: `.exe` installer (NSIS), `.dmg` (macOS universal), `.AppImage` + `.deb` (Linux) |

# | Updates | electron-updater with GitHub Releases |

# | CI | GitHub Actions building all three OSes |

# 

# \### Repo layout

# 

# ```

# apps/

# &#x20; desktop/

# &#x20;   src/main/       # Electron main process: windows, tray, IPC, DB, providers, tools

# &#x20;   src/preload/    # minimal, typed bridge exposed via contextBridge

# &#x20;   src/renderer/   # React UI

# &#x20;   resources/      # icons, tray icons, installer assets

# packages/

# &#x20; core/             # shared types, unified message format, utilities

# &#x20; providers/        # provider adapters + registry (runs in main process)

# &#x20; tools/            # tool-calling layer, built-in tools, MCP client

# &#x20; rag/              # document parsing, chunking, embeddings, retrieval

# &#x20; ui/               # shared components + design tokens

# docs/

# &#x20; PROGRESS.md  DECISIONS.md  ADDING\_A\_PROVIDER.md  BRAND.md  SECURITY.md  BUILDING.md

# ```

# 

# \## 4. Desktop-native features

# 

# These are what make zer0bot feel like a real application:

# 

# \- \*\*Native window\*\* with custom title bar (traffic lights on macOS, standard controls

# &#x20; on Windows/Linux), remembers size and position, multiple windows supported.

# \- \*\*Native menus\*\*: File / Edit / View / Chat / Window / Help, with standard shortcuts.

# \- \*\*System tray / menu-bar icon\*\* with quick actions: New chat, Quick Ask, Recent chats,

# &#x20; pause local model, Quit.

# \- \*\*Quick Ask\*\*: a global hotkey (default ⌥Space / Alt+Space, user-configurable) opens a

# &#x20; small floating, Spotlight-style prompt window over any app. The answer streams there,

# &#x20; with "Open in full window" to continue the chat.

# \- \*\*Ask about selection / clipboard\*\*: tray and hotkey actions to send clipboard text or

# &#x20; an image to zer0bot.

# \- \*\*Screenshot to ask\*\*: capture a screen region (with OS permission prompts) and attach

# &#x20; it to a chat for vision models.

# \- \*\*Drag and drop\*\* files from the desktop or file manager into any chat.

# \- \*\*Native notifications\*\* when a long response, agent run, or model download finishes

# &#x20; while the window is in the background.

# \- \*\*Deep links\*\*: `zer0bot://` protocol to open chats or prompts from other apps.

# \- \*\*File associations\*\*: open `.zer0bot` chat-export files directly.

# \- \*\*Launch at login\*\* (optional), \*\*start minimized to tray\*\* (optional).

# \- \*\*Auto-update\*\* in the background with a "Restart to update" banner.

# \- \*\*Fully offline\*\* with built-in or Ollama local models.

# 

# \## 5. Brand and design

# 

# \- The name is always written \*\*zer0bot\*\* (lowercase, with the digit zero).

# \- Logo: a wordmark where the "0" is a ring/orb. The same ring is the app icon, tray

# &#x20; icon (monochrome template version for macOS), loading spinner, and "thinking"

# &#x20; animation (it pulses while streaming).

# \- Theme: dark-first. Background #0A0A0B, surfaces #141416 / #1C1C1F, text #EDEDED,

# &#x20; muted #8A8A8F, a single accent electric cyan #00E5FF used sparingly. Full light theme,

# &#x20; plus "follow system" by default.

# \- Fonts bundled with the app (no CDN): Inter (UI), JetBrains Mono (code).

# \- Feel: fast, quiet, uncluttered, with generous spacing and subtle 150ms transitions.

# &#x20; Respect the OS reduced-motion setting.

# \- Empty state: centered "0" ring, the line "What are we building today?", and 4

# &#x20; suggestion chips.

# \- Theme customizer: accent color, font size, density (comfortable/compact).

# \- Accessibility: WCAG 2.2 AA, full keyboard navigation, visible focus rings, screen

# &#x20; reader support for streaming text, labels on every icon button.

# \- i18n-ready from day one, shipping with English first.

# 

# \## 6. Default assistant persona

# 

# Every new chat starts with this system prompt, which users can edit or turn off:

# 

# > You are zer0bot, a direct, witty, and genuinely helpful assistant. Be concise by

# > default, go deep when asked, admit uncertainty, and never pad answers.

# 

# The persona is model-agnostic and works the same on any provider or local model.

# 

# \## 7. First-run onboarding

# 

# 1\. Welcome screen with the "0" ring animation.

# 2\. "How do you want to run AI?"

# &#x20;  - \*\*On this computer (private, offline)\*\*: detect GPU/RAM, recommend a small model

# &#x20;    that fits (for example a 3–8B GGUF), and download it with a progress bar. Also

# &#x20;    detect a running Ollama or LM Studio and offer to use it.

# &#x20;  - \*\*With cloud providers\*\*: pick providers and paste API keys.

# &#x20;  - \*\*Both\*\*.

# 3\. Pick theme and Quick Ask hotkey.

# 4\. Land on the empty chat, ready to go.

# 

# \## 8. Chat experience

# 

# \### Layout

# \- Collapsible left sidebar: chats grouped by Today / Yesterday / Last 7 days / Older,

# &#x20; with full-text search, pin, rename, delete, and archive.

# \- \*\*Projects\*\*: folders of chats with shared files, shared instructions, and an

# &#x20; optional default model.

# \- Main pane: messages plus a composer docked at the bottom.

# \- Optional right panel: \*\*Canvas\*\* (8.4).

# 

# \### Composer

# \- Auto-growing text box. Paste or drop files and images.

# \- Model picker grouped by provider, with capability badges:

# &#x20; 👁 vision · 🛠 tools · 🧠 reasoning · 📏 long context · 🏠 local · 💲 price tier.

# &#x20; Includes favorites, a "recent" row, and fuzzy search.

# \- Toggles: \*\*Think\*\* (reasoning), \*\*Search\*\* (web), \*\*Tools\*\*, \*\*Memory\*\*.

# \- Slash commands: `/model`, `/persona`, `/clear`, `/compare`, `/prompt <name>`,

# &#x20; `/image`, `/export`.

# \- `@` mentions a model or persona inline to send that one message to a different model.

# \- Token counter with a context-window bar that warns at 80%.

# 

# \### Messages

# \- Streaming with stop, regenerate, edit-and-resend, copy, and branch navigation (← 2/3 →).

# \- Each assistant message shows the model name, latency, tokens, and cost (hover for

# &#x20; details).

# \- Markdown, syntax-highlighted code (Shiki) with copy, "save as file" (native save

# &#x20; dialog), and "open in Canvas"; KaTeX math; Mermaid diagrams; sortable tables.

# \- Collapsible reasoning panel when the model returns reasoning content.

# \- Citations: numbered inline markers + source cards under the answer.

# \- Tool calls shown as collapsible "⚙ Used: web\_search" cards with inputs and outputs.

# \- Thumbs up/down with an optional note, stored locally.

# 

# \### 8.4 Canvas

# \- Side panel for long outputs: documents and code.

# \- Live preview for HTML/CSS/JS and React snippets in an isolated, sandboxed view with

# &#x20; no Node access, no network by default, and a strict CSP.

# \- Version history, diff view, inline "ask zer0bot to edit this selection", and

# &#x20; "Save to disk".

# 

# \### 8.5 Compare mode

# \- Send one prompt to 2–4 models at once and show them in columns, streaming

# &#x20; independently.

# \- Show latency, tokens, and cost for each column.

# \- "Continue with this answer" turns the chosen branch into the main chat.

# \- Optional blind mode: hide model names until the user picks a winner, and keep a

# &#x20; personal leaderboard.

# 

# \### 8.6 Personas (custom bots)

# \- Users create personas: name, avatar, system prompt, default model, parameters,

# &#x20; enabled tools, and attached knowledge files.

# \- Persona gallery with built-in starters (Coder, Writer, Tutor, Analyst, Translator).

# \- Import and export personas as files.

# 

# \### 8.7 Prompt library

# \- Saved prompts with `{{variables}}` that open a fill-in form before sending.

# \- Tags, search, and favorites. Insert with `/prompt`.

# 

# \### 8.8 Memory (opt-in, off by default)

# \- When enabled, zer0bot can save short facts the user approves ("Remember that I

# &#x20; prefer Python").

# \- A Memory page lists everything stored, with edit, delete, and "forget everything".

# \- Injected as a compact block in the system prompt, with a per-chat on/off toggle.

# 

# \### 8.9 Voice

# \- Push-to-talk (also from the Quick Ask hotkey) and hands-free conversation mode.

# \- Speech-to-text: provider transcription APIs, or local Whisper (whisper.cpp) bundled

# &#x20; as an optional download.

# \- Text-to-speech: provider TTS APIs, or local Piper/Kokoro as an optional download.

# \- Read-aloud button on every message.

# 

# \### 8.10 Images

# \- Image generation via provider image APIs, or local (ComfyUI / Automatic1111 API if

# &#x20; the user runs them).

# \- Gallery view per chat, saved to disk with a native save dialog.

# 

# \### 8.11 Import, export, backup

# \- Export a chat or all data as Markdown, JSON, or a `.zer0bot` archive with attachments.

# \- Import from the official data exports of other chat apps (JSON) where the format is

# &#x20; documented.

# \- One-click full backup and restore of the local database (keys excluded unless the

# &#x20; user chooses an encrypted, password-protected backup).

# \- "Open data folder" menu item.

# 

# \### Keyboard shortcuts

# ⌘/Ctrl+N new chat · ⌘/Ctrl+K search chats · ⌘/Ctrl+/ model picker ·

# ⌘/Ctrl+Shift+C compare · ⌘/Ctrl+B sidebar · ⌘/Ctrl+. Canvas · Esc stop ·

# ↑ edit last message · ⌘/Ctrl+, settings · global Quick Ask hotkey.

# 

# \## 9. Provider engine (`packages/providers`, runs in the main process)

# 

# ```ts

# export interface ChatProvider {

# &#x20; id: string;                         // "openai" | "anthropic" | "ollama" | "builtin" | ...

# &#x20; displayName: string;

# &#x20; authMethods: Array<"api\_key" | "oauth" | "none" | "custom\_base\_url">;

# &#x20; listModels(creds: Credentials): Promise<ModelInfo\[]>;

# &#x20; streamChat(req: UnifiedChatRequest, creds: Credentials, signal: AbortSignal):

# &#x20;   AsyncIterable<UnifiedChunk>;

# &#x20; embed?(input: string\[], creds: Credentials): Promise<number\[]\[]>;

# &#x20; supports: { vision: boolean; tools: boolean; reasoning: boolean;

# &#x20;             json: boolean; embeddings: boolean; audio: boolean };

# }

# ```

# 

# \- \*\*Unified format\*\*: `UnifiedChatRequest` / `UnifiedChunk` cover text, images, files,

# &#x20; tool calls and results, reasoning deltas, citations, usage, and finish reasons. Each

# &#x20; adapter only translates to and from its provider's native API.

# \- Streams are forwarded from main to renderer over IPC in small batches (every \~16ms)

# &#x20; so the UI stays smooth.

# \- \*\*Cloud adapters (official APIs):\*\* OpenAI, Anthropic, xAI, Google Gemini, Mistral,

# &#x20; Groq, DeepSeek, Together, Fireworks, Cohere, Perplexity, OpenRouter, Azure OpenAI,

# &#x20; AWS Bedrock, Google Vertex AI.

# \- \*\*Generic OpenAI-compatible adapter:\*\* base URL + key + custom headers, covering

# &#x20; most other services.

# \- \*\*Local models:\*\*

# &#x20; - \*\*Built-in engine\*\* (node-llama-cpp): a model manager screen to browse recommended

# &#x20;   GGUF models, download with pause/resume and checksum verification, see disk size

# &#x20;   and RAM/VRAM needs, load/unload, and delete. Uses GPU (Metal / CUDA / Vulkan)

# &#x20;   when available.

# &#x20; - \*\*Ollama\*\*: auto-detect `localhost:11434`; list, pull (with progress), and delete

# &#x20;   models from inside zer0bot.

# &#x20; - \*\*LM Studio, llama.cpp server, vLLM, LocalAI, Jan\*\*: presets on the compatible

# &#x20;   adapter.

# &#x20; - \*\*Privacy rule:\*\* chats using a local model never send data to any cloud service.

# &#x20;   Titles, summaries, embeddings, and search queries for those chats use local models

# &#x20;   only. Show a 🏠 "Local only" badge on those chats.

# \- \*\*Model registry\*\*: `registry.json` bundled with the app (context window, pricing,

# &#x20; capabilities), updated through app updates or an optional "check for registry

# &#x20; update", with a fallback to live `listModels`.

# \- \*\*Reliability\*\*: retry with backoff on 429/5xx, respect `Retry-After`, timeouts,

# &#x20; AbortSignal for stop, and optional \*\*fallback chains\*\* (if model A fails, use model B

# &#x20; and show a small notice). Clear offline detection with a friendly banner.

# \- \*\*Smart router (optional)\*\*: an "Auto" model choice that picks a model using rules

# &#x20; the user sets (for example, "code → model X, quick questions → cheapest model,

# &#x20; images → a vision model, offline → local model").

# 

# \## 10. Provider connections and security

# 

# \### Connecting providers (Settings → Providers)

# \- One card per provider: status, "Test connection", and the list of models it unlocks.

# \- \*\*API key\*\*: paste, validate, then show it masked only (`sk-…abcd`).

# \- \*\*Official OAuth\*\*: only for flows a provider officially documents for third-party

# &#x20; apps (OpenRouter's OAuth PKCE is a supported example). Desktop flow: open the

# &#x20; system browser, then receive the callback on a `zer0bot://` deep link or a temporary

# &#x20; loopback port. Build a pluggable `OAuthProvider` interface so new official sign-in

# &#x20; options are easy to add.

# \- \*\*"Continue with ChatGPT / Claude" style buttons\*\*: show them only if that provider

# &#x20; offers an official third-party sign-in for its API at build time. Otherwise the card

# &#x20; says "Connect with API key" and opens the provider's official key page in the

# &#x20; system browser.

# \- \*\*Custom endpoint\*\*: name, base URL, optional key, optional headers, model list

# &#x20; override.

# 

# \### Electron security (required)

# \- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` for every

# &#x20; renderer, `webSecurity` on.

# \- Preload exposes only a small typed API through `contextBridge`. Every IPC call is

# &#x20; validated with zod in the main process.

# \- Strict Content-Security-Policy. The app never loads remote web content in its main

# &#x20; windows. External links open in the user's default browser.

# \- API keys are encrypted with `safeStorage` and never sent to the renderer after

# &#x20; saving. All provider calls happen in the main process.

# \- Optional \*\*app lock\*\*: password or OS biometric (Touch ID / Windows Hello) on launch.

# \- Code runner and Canvas previews run isolated with no Node access and no network by

# &#x20; default.

# \- Signed and notarized builds (macOS notarization, Windows code signing). Document the

# &#x20; steps in `docs/BUILDING.md`, with unsigned dev builds allowed locally.

# \- Auto-updates verify signatures before installing.

# 

# \## 11. Knowledge and RAG (`packages/rag`)

# 

# \- Attach files or whole folders to a chat, project, or persona: PDF, DOCX, PPTX, XLSX,

# &#x20; CSV, MD, TXT, HTML, and code files.

# \- Optional \*\*watched folders\*\*: re-index automatically when files change.

# \- Parse, then chunk (semantic + size-based), then embed (any embeddings provider or a

# &#x20; local embeddings model), then store in sqlite-vec.

# \- Hybrid retrieval (vector + SQLite FTS5 keyword search) with optional reranking.

# \- Answers cite the file name and page or section. Clicking a citation opens a preview

# &#x20; or reveals the file in Finder/Explorer.

# \- Indexing runs in a background worker thread with progress shown in the UI.

# 

# \## 12. Tools and agents (`packages/tools`)

# 

# \- Unified tool-calling layer mapped to each provider's native function calling, with a

# &#x20; text-based fallback for models without native tool support.

# \- Built-in tools:

# &#x20; - `web\_search`: Tavily, Brave Search API, or a user's self-hosted SearXNG

# &#x20; - `read\_url`: fetch a page and extract readable text (respect robots.txt)

# &#x20; - `calculator`

# &#x20; - `code\_runner`: Python via Pyodide or JavaScript in an isolated worker, with no

# &#x20;   file or network access by default and time/memory limits

# &#x20; - `image\_generate`

# &#x20; - `knowledge\_search`: RAG over attached files

# &#x20; - `local\_files`: read files only inside folders the user explicitly grants

# \- \*\*MCP client\*\*: users add MCP servers (stdio and HTTP) from Settings. Each tool can

# &#x20; be enabled or disabled per chat or persona.

# \- \*\*Approval prompts\*\*: any tool that changes something outside zer0bot (writes files,

# &#x20; sends data to an external service, runs a command) needs the user to click "Allow"

# &#x20; each time unless the user marks it trusted.

# \- Agent mode: the model can call tools in a loop up to a step limit the user sets

# &#x20; (default 10), with a visible step-by-step timeline and a stop button.

# 

# \## 13. Local API server (optional, off by default)

# 

# \- When the user turns it on, zer0bot runs an \*\*OpenAI-compatible API on localhost

# &#x20; only\*\* (`127.0.0.1`, port configurable) at `/v1/chat/completions` and `/v1/models`,

# &#x20; protected by a local access token.

# \- This lets other apps on the same computer (editors, scripts) use any model connected

# &#x20; in zer0bot through one endpoint, with the same usage tracking.

# 

# \## 14. Usage, privacy, and diagnostics

# 

# \- Usage page: tokens and cost per message, chat, provider, and month, with optional

# &#x20; monthly budget warnings.

# \- No telemetry by default. Optional opt-in crash reports that strip chat content.

# \- Local logs in the app-data folder, with a "Copy diagnostics" button for bug reports

# &#x20; (keys and chat content redacted).

# \- Data stays on the device. Optional future add-on (not in scope now): end-to-end

# &#x20; encrypted sync between the user's own devices.

# 

# \## 15. Build phases

# 

# Each phase must end with lint, typecheck, and tests passing, the app launching with

# `pnpm dev`, `docs/PROGRESS.md` updated, and a commit.

# 

# 1\. \*\*Foundation\*\*: Electron + electron-vite + React scaffold, secure window setup,

# &#x20;  typed IPC, SQLite + Drizzle schema (conversations, messages with parent IDs for

# &#x20;  branching, attachments, providers, credentials, personas, prompts, projects,

# &#x20;  memories, usage), `safeStorage` secrets, brand theme, native menus, app icon.

# 2\. \*\*Provider core\*\*: interface, unified format, OpenAI + Anthropic + Ollama +

# &#x20;  generic OpenAI-compatible adapters, registry, retries, IPC streaming, and tests.

# 3\. \*\*Chat UI\*\*: sidebar, composer, model picker, streaming, stop/regenerate/edit,

# &#x20;  branching, markdown/code/math/mermaid rendering, empty state, onboarding.

# 4\. \*\*Desktop power\*\*: tray, Quick Ask global hotkey window, notifications, drag and

# &#x20;  drop, screenshot-to-ask, deep links, launch at login.

# 5\. \*\*Local models\*\*: built-in node-llama-cpp engine, model manager with downloads,

# &#x20;  hardware detection, local-only privacy rule.

# 6\. \*\*Power features\*\*: remaining adapters, Think, Search, uploads, Compare mode,

# &#x20;  personas, prompt library, slash commands, shortcuts.

# 7\. \*\*Knowledge and tools\*\*: RAG pipeline, watched folders, projects, citations, Canvas,

# &#x20;  tool layer, built-in tools, MCP client, approval prompts, agent mode.

# 8\. \*\*Extras\*\*: voice, image generation, memory, import/export/backup, local API server,

# &#x20;  app lock, usage page.

# 9\. \*\*Ship\*\*: electron-builder configs for all OSes, auto-update, signing/notarization

# &#x20;  docs, GitHub Actions release workflow, performance pass, accessibility audit,

# &#x20;  security review checklist, README with screenshots.

# 

# \## 16. Acceptance criteria

# 

# \- `pnpm dev` opens the zer0bot desktop window. `pnpm build` produces installers:

# &#x20; `.exe` (Windows), `.dmg` (macOS), `.AppImage` and `.deb` (Linux).

# \- A fresh install launches in under 3 seconds on a typical laptop, idles under 300 MB

# &#x20; of RAM (excluding loaded local models), and installer size stays under 200 MB

# &#x20; (local models are downloaded separately).

# \- With the network unplugged: download-free use of an already installed local model,

# &#x20; chat, attach a PDF and ask about it, and switch between two local models.

# \- With two cloud keys: start on one provider, switch to another mid-chat, regenerate,

# &#x20; and see both branches.

# \- Quick Ask opens from the global hotkey over another app in under 300 ms and streams

# &#x20; an answer.

# \- Compare mode streams 3 models side by side without one blocking another.

# \- Keys are unreadable in the SQLite file and never appear in the renderer or logs.

# \- Electron security checklist passes (Electronegativity scan with no high findings).

# \- All unit tests and the Playwright Electron e2e suite pass in CI on Windows, macOS,

# &#x20; and Linux.

# 

# \## 17. Docs to produce

# 

# \- `README.md`: what it is, screenshots, download links, feature list

# \- `docs/BUILDING.md`: dev setup, building installers, signing and notarization

# \- `docs/ADDING\_A\_PROVIDER.md`: a new adapter in under 100 lines

# \- `docs/BRAND.md`: logo, colors, type, voice

# \- `docs/SECURITY.md`: threat model summary, Electron hardening, secret handling

# \- `docs/PROGRESS.md` and `docs/DECISIONS.md`: kept up to date during the build

