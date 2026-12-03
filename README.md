# zer0bot

**zero lock-in. every model. one chat.**

An open-source desktop AI chat client for Windows, macOS and Linux. Bring your own API keys for
the major AI providers, or run models privately on your own computer. Chats, files, settings and
keys stay on your machine. No account, no telemetry.

![zer0bot chatting with the Coder bot](docs/screenshots/07-reply.png)

## Download

Get the latest installer from [GitHub Releases](https://github.com/Trancezzzz/zer0bot/releases/latest):

| Windows | macOS | Linux |
|---|---|---|
| `zer0bot-<version>-setup-x64.exe` | `zer0bot-<version>-arm64.dmg` (Apple silicon) | `.AppImage` · `.deb` |

The app updates itself in the background and asks before restarting.

**Just the terminal agent (zer0)?**

```powershell
irm https://raw.githubusercontent.com/Trancezzzz/zer0cli/main/install.ps1 | iex   # Windows
```

```sh
curl -fsSL https://raw.githubusercontent.com/Trancezzzz/zer0cli/main/install.sh | sh   # macOS, Linux
```

Needs Node.js 20+. zer0 has its own repository: [Trancezzzz/zer0cli](https://github.com/Trancezzzz/zer0cli). zer0bot includes it and keeps the `zer0` command up to date.

## Features

**Every model, one chat**
- Cloud: OpenAI, Anthropic, Google Gemini, xAI, Mistral, Groq, DeepSeek, Together, Fireworks,
  Cohere, Perplexity, OpenRouter (official sign-in), Azure OpenAI, plus any OpenAI-compatible
  endpoint.
- Local: a built-in engine (llama.cpp, GPU via Vulkan/Metal) with a model manager that picks models
  that fit your hardware, plus Ollama, LM Studio, llama.cpp server, vLLM, LocalAI and Jan.
- Local-only chats never touch the cloud, including titles, search, embeddings and images.

**Chat**
- Bots with their own instructions, model, tools and knowledge; pinned bots in the sidebar.
- Streaming, stop, regenerate, edit and resend, with branches you can flip through.
- Markdown, highlighted code, math, Mermaid diagrams and tables; reasoning panels; citations.
- Compare 2–4 models side by side (with blind mode and a personal leaderboard).
- Slash commands, `@bot` mentions, a prompt library with fill-in variables, attachments and images.
- Canvas for long documents and code, with history, diffs and a sandboxed live preview.

**Tools and knowledge**
- Web search, read a page, calculator, sandboxed code runner, files in folders you share.
- MCP servers (stdio and HTTP); anything that acts outside zer0bot asks first.
- Attach files and folders to a bot: PDF, Word, PowerPoint, Excel, CSV, Markdown, code. Hybrid
  keyword and vector search with page-level citations.

**Desktop**
- Quick Ask: a global hotkey opens a floating prompt over any app.
- Tray icon, screenshot-to-ask, ask about the clipboard, drag and drop, notifications,
  `zer0bot://` links, launch at login.
- Voice input and read-aloud, `/image` generation (OpenAI or a local Automatic1111).
- Opt-in memory, a usage and cost page, import/export (`.zer0bot`, Markdown, JSON, ChatGPT and
  Claude exports), full backup and restore, app lock, and an optional local OpenAI-compatible API.
- Themes (Graphite, Obsidian, zer0 Classic, Nord, Midnight), custom accent, text size, density,
  app scale, resizable sidebar, reduced motion, high contrast, full keyboard navigation.

| | |
|---|---|
| ![Compare mode](docs/screenshots/15-compare.png) | ![Tools with approval](docs/screenshots/19-tool-cards.png) |
| ![Quick Ask](docs/screenshots/13-quick-ask.png) | ![Canvas preview](docs/screenshots/26-canvas-preview.png) |
| ![Knowledge with citations](docs/screenshots/21-knowledge-citations.png) | ![Appearance](docs/screenshots/22-appearance.png) |

## Privacy and security

Keys are encrypted with your OS keychain and only sent to the provider they belong to. Windows
are sandboxed with a strict Content-Security-Policy, and every main-process call is validated.
Nothing is sent anywhere you didn't connect. Details: [docs/SECURITY.md](docs/SECURITY.md).

## Develop

```sh
pnpm install
pnpm dev        # launch the app
pnpm test       # unit tests
pnpm --filter @zer0bot/desktop test:e2e   # Electron end-to-end (Playwright)
pnpm lint && pnpm typecheck
pnpm --filter @zer0bot/desktop dist      # installers for this OS
```

- [Building, signing and releasing](docs/BUILDING.md)
- [Adding a provider](docs/ADDING_A_PROVIDER.md)
- [Brand](docs/BRAND.md) · [Progress](docs/PROGRESS.md) · [Decisions](docs/DECISIONS.md)

## License

MIT
