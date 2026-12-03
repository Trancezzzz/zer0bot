# What's new

## 0.1.45
- **zer0 moved to its own repository**: https://github.com/Trancezzzz/zer0cli. Nothing changes in zer0bot: it still includes zer0 and keeps the `zer0` command up to date, and the old one-line install commands still work. zer0's own changes are now listed in that repository's changelog.

## 0.1.44
- **zer0 runs commands more reliably on Windows**: Windows paths like `C:\Users\you\app` now work in Git Bash (backslashes used to send `cd` nowhere).
- **Failed commands say why**: instead of just "exit code 1", zer0 shows the line that explains it (e.g. `npm error enoent Could not read package.json`).
- **Fewer wasted steps**: zer0 checks a project's build and test commands exist before running them, never `cd`s into the folder it's already in, and doesn't rerun a failing command unchanged.
- "Thought for …" only shows for thinking that took 2 seconds or more.

## 0.1.43
- **zer0 looks sharper**: inline `code` sits on a soft lavender chip instead of bright cyan, headings and **bold** text stand out, links are underlined, answers get a violet bullet, steps show a bold tool name with quieter details, and failures show a ✗.
- **Fixed: zer0bot could stay running after you closed it** (no window, still in Task Manager), which also stopped updates from installing on quit. It now always exits within a few seconds.

## 0.1.42
- **Rewind to any earlier prompt** (like Claude Code's esc esc): press esc twice on an empty prompt, or /rewind, pick a prompt, and the files zer0 changed since then and the conversation go back to just before it, with that prompt in the box to edit.
- **`/rename`** names a session, so it's easy to find in `zer0 --resume` (like opencode).
- **A stalled model no longer hangs zer0**: if a provider stops sending for 3 minutes, zer0 stops waiting and says so (ZER0_STREAM_TIMEOUT sets the wait in seconds).

## 0.1.41
- **Fixed: the `zer0` command could stay on an old version.** zer0bot used to point it at the copy inside the app, so zer0 only updated when the app did. Now it runs one copy of its own that the app only ever upgrades.
- **`zer0 update`**: installs the latest zer0 (checksum verified), like Claude Code and opencode. zer0 also says once a day when a newer version is out (ZER0_NO_UPDATE_CHECK=1 turns it off).
- **Auto-compact**: when the context is 90% full after a turn, zer0 summarises the conversation by itself so it can keep going (ZER0_NO_AUTO_COMPACT=1 turns it off).
- **Ctrl+R**: search everything you've typed in this folder, across sessions, and put it back in the prompt.

## 0.1.40
- **Cleaner start**: the welcome box shows the full folder path and no longer has a hint line under it (press ? for keys and commands).
- **`# note` to remember**: `# always use pnpm` adds it to the project's ZER0.md (or AGENTS.md / CLAUDE.md), so every future session follows it.
- **`/doctor`**: checks Node, providers, whether the model answers, the shell, ripgrep, git, web search and MCP servers, and says what to fix.
- **Context meter**: the status bar shows how full the model's context is, turning yellow at 70% and red at 90% (with a /compact hint).
- **Bell** when a turn that took over 30 seconds finishes, in case you switched away (ZER0_NO_BELL=1 turns it off).

## 0.1.39
- **Fixed: the "Resume this session with" line didn't show after Ctrl+C on Windows.** There, Ctrl+C can arrive as a console signal, which closed zer0 instantly; zer0 now handles it like the key (one press counts once) and always prints how to resume.

## 0.1.38
- **zer0 fills the window** (like opencode): conversation above, prompt pinned at the bottom, PgUp/PgDn to scroll, and the terminal restored when you quit. `zer0 --inline` keeps the old style (like Claude Code); `/fullscreen` switches the default.
- **Web search and web fetch for every model, local ones included**, shaped like Claude Code's: search with site filters, and fetch that returns only the parts of a page about what you asked, so long docs fit small models. Works without a key; uses zer0bot's search engine, your SearXNG, or a Brave / Tavily key when available.
- **Ctrl+C like Claude Code**: closes a panel, stops zer0, or clears what you typed; on an empty prompt, twice quits and clears the prompt box from the screen.

## 0.1.37
- **zer0's panels fit the terminal**: the model picker, Connect and other panels are drawn full width under the conversation (like Claude Code) and always fit the window, so the terminal no longer scrolls mid-redraw and leaves copies of the frame behind. Long lists scroll inside the panel.

## 0.1.36
- **Install zer0 with one line**: `irm https://raw.githubusercontent.com/Trancezzzz/zer0bot/master/install.ps1 | iex` on Windows, `curl -fsSL …/install.sh | sh` on macOS and Linux. Checks the download's SHA-256; no admin rights.
- **Memory**: long zer0 sessions no longer keep every printed line twice or copy the whole transcript on every frame; undo history is capped (30 turns, 200 file changes); the local-model helper and retries no longer leave listeners behind.

## 0.1.35
- **Resume sessions like Claude Code**: `zer0 --resume` (or `-r`) opens a picker of this folder's sessions, grouped by day; `zer0 --resume <id>` (or words from the title) reopens one; `/resume` does it in the app. When you quit, zer0 shows the exact command to come back.
- **`--dangerously-skip-permissions`**: zer0 acts without asking, for every tool, with a red warning while it's on. Rules that block an action still apply.
- **No more "Terminate batch job (Y/N)?"** on Windows when you press Ctrl+C: the `zer0` command now starts zer0 outside cmd's batch mode.
- Quitting with Ctrl+C saves the session first, so even a half-finished turn can be resumed.

## 0.1.34
- **zer0 is obsidian all the way through**: violet-tinted dark surfaces, lavender highlights and frames everywhere (welcome, your messages, prompt, suggestions, approvals, code), with the brand cyan kept for small accents.
- **More choices when zer0 asks first**: allow once, for the session, or always in this project (saved as a rule like `run_command(npm test*)`), or decline and type what zer0 should do instead.
- **New commands**: `/copy` the last answer, `/export` the conversation as Markdown, `/context` to see how full the model's memory is, `/permissions` to see, add and remove rules.
- zer0 no longer repeats what it just did ("File created: …, Content: …"); the steps on screen already show it.

## 0.1.33
- **New look for zer0's panels**: the model picker, Connect and every other panel open centred in a dark obsidian frame, with clearer selection and key hints.
- **MCP servers you can manage**: `/mcp` shows each server's state and tools, and can reconnect, disable, enable, remove or add one. In a terminal: `zer0 mcp add | list | remove | enable | disable`. Switched-off servers stay configured.
- **Skills**: put `SKILL.md` instructions in `.zer0/skills/<name>/` (or zer0's settings folder) and zer0 loads them only when a task needs them. `/skills` switches them on or off. Claude Code skills work as they are.
- **Plugins**: folders that bundle commands, skills and MCP servers, switched on or off in `/plugins`. Claude Code plugins work too (their hooks aren't run).
- Your commands also work from the command line: `zer0 "/name args"`.

## 0.1.32
- **Hooks in zer0**: run your own commands after zer0 edits a file (a formatter or linter; failures go back to zer0 to fix) or when it finishes a turn. Set them in zer0's settings.json; project folders can't add hooks, so opening a cloned repo never runs its commands.

## 0.1.31
- **Rate replies**: thumbs up or down on any answer, with an optional note. Kept on this computer only.
- **Your own commands in zer0**: put a prompt in `.zer0/commands/name.md` (or zer0's settings folder) and run it as `/name`; `$ARGUMENTS` is replaced by what you type after it. Existing `.claude/commands` files work too.
- Text you type while a chat is still opening is no longer cleared.
- Tests now run green on Windows, macOS and Linux.

## 0.1.30
- **Files from a bot's Linux computer show up in the chat**: when a bot makes a report, chart or CSV it hands it over with a Save button.
- **Your attachments go into the Linux computer too** (`/workspace/uploads`), so the bot's code can work on them directly.
- **The Linux computer sets itself up in the background** after you turn it on, so the first chat doesn't wait for the download.
- **Budget alerts**: a notification when this month's spend passes 80% and 100% of your budget (Settings → Usage).
- **Opt-in crash reports** (Settings → About): after a crash, zer0bot offers a prefilled GitHub issue you review first. It never includes chats or keys.
- Quick Ask no longer drops a question typed right after the hotkey, before it finished loading.

## 0.1.29
- **MCP in zer0**: connect MCP servers (programs or URLs) from `.mcp.json` or settings, and the agent can use their tools; `/mcp` shows what's connected.
- **Sub-agents**: zer0 can hand a self-contained job (like exploring a large codebase) to a helper agent with its own context, so the main conversation stays short.
- **Images**: mention a picture with `@screenshot.png` and models that can see get the image itself.
- Fixed the CI smoke test for fresh installs and a race in the end-to-end tests on slow machines.

## 0.1.28
- **Better zer0 panels**: the model picker groups models by provider, shows recently used ones first and starts on your current model; Connect shows what's connected and checks local servers live; key entry has its own field with inline errors.
- **/rewind in zer0**: undo the whole last turn, every file it changed and its place in the conversation, with your prompt back in the box to edit.
- **Permission rules**: `.zer0/settings.json` can always allow (e.g. `npm test`) or always block (e.g. editing `.env`) specific actions.
- An installed `zer0` command now always runs the copy that comes with zer0bot, so it updates with the app.

## 0.1.27
- **zer0 handles long work better**: conversations are trimmed to fit the model automatically (old tool output first, then early turns), and /compact summarises to free up room. Great for local models with small memory.
- **More reliable**: rate limits and overloaded providers are retried; errors explain what to do (rejected key, unknown model, server not running, conversation too long); a model repeating the same step is stopped; commands that wait for input fail at once instead of hanging.
- **New in zer0**: `zer0 -c` continues your last session, /init writes a ZER0.md for the project, /review reviews your uncommitted changes, /commit commits them with a good message.

## 0.1.26
- **zer0 tools upgraded**: edits work on Windows files (CRLF line endings, stray spaces, even line numbers copied by mistake), commands run in Git Bash or PowerShell instead of cmd, search and file lists skip .gitignored files and read in parallel (and use ripgrep when installed), plus a **todo checklist** the agent keeps for multi-step work and **fetch_url** for reading docs.
- **zer0 looks better**: a compact welcome, one-line messages, live todo checklists, step durations, "Thought for Ns" for thinking models, tables, and colour-highlighted code.
- **Smoother streaming**: long replies are drawn in batches instead of on every word.

## 0.1.25
- **Fixed zer0 crashing on start** ("Raw mode is not supported"): the app runs on Node.js again, and your downloaded models run in a small background helper on zer0bot's engine, kept loaded between messages.
- zer0 no longer hangs when started from tools that leave input open, and always exits after a one-off task.

## 0.1.24
- **zer0 runs your downloaded models**: models you downloaded in zer0bot appear in zer0 as "On this computer" (`local/…`) and run directly on your PC, offline, with your GPU when possible. zer0bot doesn't need to be open. Ollama, LM Studio, llama.cpp, Jan, KoboldCpp and vLLM servers are found automatically too, and /connect adds any other server by URL.
- **A better typing box in zer0**: Delete removes forward, Home/End and Ctrl+←/→ move by line and word, Ctrl+W/U/K delete, ↑/↓ move between lines, Shift/Alt+Enter or Ctrl+J add a line, and pasting multi-line text no longer sends it early.

## 0.1.23
- **zer0 now works like Claude Code in your terminal**: the conversation is written into the terminal itself instead of taking over the screen, so there's no flicker, the mouse wheel scrolls, you can select and copy text, and everything stays in your scrollback after you quit. Only the prompt and status line update.

## 0.1.22
- **zer0 has a new look**, in the style of Claude Code and opencode: a welcome box with tips, your messages on a panel, steps like `Update(auth.ts)` with diffs on green and red bands, numbered "Do you want to make this edit?" questions with a preview, floating panels for commands and models, and a quiet status line.

## 0.1.21
- **zer0 works on its own**, like opencode: connect Anthropic, OpenAI, OpenRouter, Gemini, xAI, Groq, Mistral, DeepSeek, Together or Fireworks right in the app (/connect, paste a key; it's checked before saving), or use keys already in your environment. Ollama and LM Studio are used automatically, and zer0bot stays optional. One model list across every provider, and your last model is remembered.

## 0.1.20
- **One-click zer0 setup**: "Install the zer0 command" also turns on the Local API server it needs.
- zer0 explains how to connect to zer0bot in three steps when it can't reach it, instead of showing a technical error.

## 0.1.19
- **zer0 command fixes**: installing it now puts zer0bot's version first on your PATH, ahead of other `zer0` commands (for example an old npm package), and Settings warns if another `zer0` would still run instead. PATH entries that use variables like `%USERPROFILE%` are kept intact.

## 0.1.18
- **zer0 opens a full-screen terminal app** (like opencode): conversation with diffs of every edit, a sidebar with model, context, changed files and permissions, and a prompt with @file and !command.
- **Build and Plan agents** (Tab): Plan only reads and proposes a plan; Build edits and runs.
- **Saved sessions** (Ctrl+X L), **undo** of zer0's file changes (Ctrl+X U), a **model switcher** (Ctrl+X M) and a **command palette** (Ctrl+P). Messages typed while zer0 works are queued.

## 0.1.17
- **zer0 in your terminal**: a coding agent like the ones in Claude Code or Codex, using any model connected in zer0bot. It reads, searches, edits and runs code in your project, asks before changing anything (yes / always / no), and follows a ZER0.md, AGENTS.md or CLAUDE.md in the folder. Install it from Settings → General → Local API server; no Node.js needed. Run `zer0` for a session or `zer0 "fix the failing test"` for one task.

## 0.1.16
- **New Answers settings** (Settings → General): answer length (Concise, Balanced, Detailed), always reply in a chosen language, and an on/off switch for automatic web searches.
- **Better update window**: shows the version you're moving to, formatted release notes, and what "Later" does. New setting: install downloaded updates when you quit.
- Preparing a Microsoft Store version (signed by Microsoft, no SmartScreen warning).

## 0.1.15
- **Bots work on their own Linux computer**: every bot now has it, with full access, and does maths, dates, conversions, data work and code there with real Python, without asking. The small calculator, date, currency and in-app code tools are retired whenever the Linux computer is available (they stay as a fallback without WSL or Docker). It is isolated and can't see this computer's files.
- **New sidebar**: New chat and Search at the top, bots as a compact row, then projects, then one **History** of every chat across all bots, grouped by date.
- **Up-to-date answers from older and local models**: when you ask about something that changes (news, prices, versions, "latest", "current", who holds a role), zer0bot searches the web first and hands the results to models that rarely search on their own. Every model is also told its built-in knowledge may be out of date and to trust fresh sources.
- **Smarter searches**: follow-ups like "is it still open?" become a proper search ("Joe's Pizza Brooklyn opening hours 2026") using the chat so far.
- **Knowledge dates in the model picker**: a small badge shows roughly how far each model's built-in knowledge goes (for example "Sep 24"), so you know which ones lean on web search.
- **More complete answers**: quick questions stay short; bigger ones (how-tos, comparisons, troubleshooting, planning) cover the key points, caveats and next steps, with specific names, numbers and commands.
- **Cleaner chat**: replies read as plain text instead of cards (Bubbles are still in Settings → Appearance), and a new chat centres its greeting and message box.

## 0.1.14
- **"Always allow" now sticks**: in chats with local models it kept asking every time. It's now remembered there too.
- Removing one MCP server no longer resets trust for every other server's tools.
- **Location is automatic**: detected from your connection and refreshed every few hours, with °F or °C picked from your country. Type a city to set it yourself, or clear it to turn it off.

## 0.1.13
- **Attach zip files**: a zipped project or folder arrives as its file tree plus the text of every readable file. Dependencies (node_modules, .git, build output) are skipped and oversized files are listed only. Bots can unpack it into their Linux computer to run and test it.
- **Any code or config file**: 140+ file types (Zig, Elixir, Scala, Terraform, Prisma, GraphQL, shell scripts and more), files like Dockerfile, Makefile and LICENSE, and any other file that is plain text.
- **Jupyter notebooks** (.ipynb): read cell by cell, code included.
- Knowledge folders index zips, notebooks and the new code file types too.

## 0.1.12
- **No more "out of device memory" crashes with local models**: if a model doesn't fit in your graphics memory, zer0bot automatically retries with a shorter context, then on the CPU, and remembers what worked. If it still can't fit, you get a clear explanation instead of a Vulkan error.
- **Better answers from every bot**: a shared writing style. Answers lead with the point, skip filler and em dashes, use tables, steps and code blocks where they help, give clear recommendations, and reply in your language.

## 0.1.11
- **Faster web search**: no more connection check before every search. If the search engine has stopped, zer0bot restarts it and retries automatically.
- **Bots stop testing their own internet access** and go straight to the task.
- **Better results**: direct answers and knowledge panels come first, and bots are guided to search more precisely and retry with other words.
- **Reads PDFs from the web**: links to PDFs are read like any page (up to 15 MB).
- Reading several pages from one site is quicker.

## 0.1.10
- **Knowledge syncs between your devices**: files and folders you give a bot or project now sync (end-to-end encrypted, text only). Other devices search them too and mark them "From another device".
- Deleting a chat also deletes its unsent draft.
- Fixed: stopping Talk mode while it was reading a reply could start listening again.
- Under-the-hood fixes to how chats, drafts and update notices load.

## 0.1.9
- **9 more local models**: Gemma 3 1B, Qwen 3 1.7B, Qwen 3 4B Instruct 2507, SmolLM3 3B, Phi 4 Mini, Qwen 2.5 Coder 3B, Mistral 7B v0.3, and DeepSeek R1 Distill 1.5B and 7B, plus a **Reasoning** filter.
- **Local API server** settings are tidier: a status badge, labelled Base URL and token rows, and a ready-to-copy example request.
- Fixed: Qwen 2.5 Coder 7B didn't show under the Coding filter.

## 0.1.8
- **Faster update detection**: zer0bot checks for updates as soon as it starts and every hour while it runs (it used to wait 4 hours), plus when your computer wakes or you come back to it.

## 0.1.7
- **Fixed automatic updates on Windows**: updates were downloaded and then rejected because the installer isn't code-signed yet. From this version on, updates install with one click.
- If an update ever fails, zer0bot now says so and offers a download link instead of staying silent.

## 0.1.6
- **Chat settings**: give one chat its own instructions, creativity, reply length and memory window. Each chat remembers its model and Think / Research / Memory.
- **Your location**: set it in Settings → General. Weather and time default to where you are; ask about anywhere else and the bot answers for that place.
- **New tools**: open links in your browser, read or copy to your clipboard, desktop notifications, and scheduling tasks straight from chat.
- **New local models**: Qwen 3.5 (0.8B to 9B), Gemma 4 E2B and E4B, and uncensored Qwen 3.5 2B, 4B and 9B, with filters for Fast, Coding and Uncensored.
- **Cloud providers**: a searchable, grouped list; each opens its own connect window with Test and Disconnect.
- **Drafts**: unsent text stays in each chat when you switch away.
- **What's new**: these notes, under Help → What's New.
- **Settings**: an About section with the version, update status and diagnostics; new options for spell check, automatic update checks, wrapping long code lines and following replies as they stream.
- Bot defaults for "remember the last N messages" and "Think by default". Bots can take up to 25 tool steps per reply.

## 0.1.5
- Deep research, private chats, scheduled tasks, hands-free Talk, image editing and running code from the Canvas.
- Paste images from anywhere; big ones are resized. A warning when the model can't see images.
- Update prompts with progress and notes; a new installer look.
- Fixes: looping models are stopped; the local API pauses while zer0bot is locked.

## 0.1.4
- Project shared files: documents every chat in a project can use.

## 0.1.3
- Command palette (Ctrl+K), chats in the sidebar, projects, and private web search on this computer.

## 0.1.2
- First public release.
