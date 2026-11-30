# zer0bot

**zero lock-in. every model. one chat.**

An open-source desktop AI chat client for Windows, macOS, and Linux. Bring your own API keys or run
models locally. Everything stays on your machine.

![zer0bot chatting with the Coder bot](docs/screenshots/07-reply.png)

> Early development: see [docs/PROGRESS.md](docs/PROGRESS.md).

## Develop

```sh
pnpm install
pnpm dev        # launch the app
pnpm test       # unit tests
pnpm --filter @zer0bot/desktop test:e2e   # Electron end-to-end (Playwright)
pnpm lint && pnpm typecheck
```
