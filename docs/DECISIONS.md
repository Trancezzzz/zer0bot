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
