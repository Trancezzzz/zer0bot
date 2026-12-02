# Building zer0bot

## Requirements

- Node.js 22+ (CI uses 24) and pnpm 11 (`corepack enable` picks up the version from `package.json`).
- Windows: nothing else; native modules use prebuilt binaries. If a rebuild is needed, install the
  "Desktop development with C++" workload from Visual Studio Build Tools.
- macOS: Xcode Command Line Tools.
- Linux: `build-essential`, `libsecret-1-dev` (keys are stored with libsecret; without a keyring
  zer0bot refuses to store keys rather than saving them in plain text).

## Develop

```sh
pnpm install          # also rebuilds better-sqlite3 for Electron
pnpm dev              # launches the desktop app with hot reload
pnpm lint && pnpm typecheck
pnpm test             # unit tests (desktop tests run inside Electron-as-Node)
pnpm --filter @zer0bot/desktop test:e2e     # Playwright for Electron, against a scripted mock model
pnpm --filter @zer0bot/desktop demo         # opens the app with the mock model, for screenshots
```

Optional suites:

- `ZER0BOT_E2E_LOCAL=1 … test:e2e local-model` downloads a small GGUF model and chats offline.
- `ZER0BOT_E2E_PACKAGED=1 npx playwright test packaged` (from `apps/desktop`, after `dist:dir`)
  launches the packaged app and checks native modules, sandboxing, start time and idle memory.

Useful environment variables: `ZER0BOT_USER_DATA=<dir>` uses a separate data folder;
`ZER0BOT_E2E=1` keeps Quick Ask open on blur and disables update checks.

## Installers

From `apps/desktop`:

```sh
pnpm dist:dir   # unpacked app in dist/<platform>-unpacked (fast, for testing)
pnpm dist       # installers for the current OS
```

| OS | Output | Notes |
|---|---|---|
| Windows | `zer0bot-<v>-setup-x64.exe` (NSIS) | per-user install, choose folder, Start menu + desktop shortcuts |
| macOS | `zer0bot-<v>-<arch>.dmg` + `.zip` (for updates) | build arm64 on Apple silicon and x64 on Intel (see below) |
| Linux | `.AppImage`, `.deb` | registers the `zer0bot://` handler |

Only the three native modules (`better-sqlite3`, `sqlite-vec`, `node-llama-cpp`) ship in
`node_modules`; everything else is bundled by electron-vite, which keeps the installer around
140 MB. Native files are unpacked from the asar archive (`asarUnpack`) because they can't be loaded
from inside it. CUDA builds of llama.cpp are excluded (Vulkan covers NVIDIA, AMD and Intel GPUs);
local models are downloaded separately and are never in the installer.

**Why no universal macOS build:** pnpm installs native binaries for the current CPU only, and
`node-llama-cpp` ships separate per-arch packages, so `lipo`-merging them isn't possible. The
release workflow builds arm64 on `macos-latest`. Intel Macs: the `macos-13` runner never started for
this repo, so build `--mac --x64` on an Intel Mac by hand if you need it.

## Signing and notarization

Unsigned builds work locally (Windows SmartScreen and macOS Gatekeeper will warn). Releases should
be signed; electron-builder reads these environment variables (set them as GitHub secrets in the
`release` environment):

**Windows** — an OV/EV code-signing certificate:

- `WIN_CSC_LINK`: the `.pfx` as base64 or an https URL; `WIN_CSC_KEY_PASSWORD`: its password.
- Then add `win.signtoolOptions.publisherName` (the certificate subject) back to
  `electron-builder.yml`, so electron-updater only installs updates signed by you. Leave it out
  while builds are unsigned: with it set, every unsigned update is rejected (that broke 0.1.5 → 0.1.6).
- For cloud HSM signing (Azure Trusted Signing), replace the above with `win.azureSignOptions`.

**Windows, free: SignPath Foundation (open-source projects)**

SignPath Foundation signs open-source releases for free with its own certificate (Windows shows
"SignPath Foundation" as the publisher). The release workflow already has the steps; they switch on
when the settings below exist.

1. Apply at <https://signpath.org> (OSI license, public repo, releases built by GitHub Actions on
   GitHub-hosted runners: all true here).
2. In SignPath, create project `zer0bot` with signing policy `release-signing`, connect the GitHub
   repository (trusted build system), and add two artifact configurations:
   - slug `app` (the packaged app folder; signs zer0bot's own executable):
     ```xml
     <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
       <zip-file>
         <pe-file path="zer0bot.exe"><authenticode-sign/></pe-file>
       </zip-file>
     </artifact-configuration>
     ```
   - slug `installer` (the NSIS setup file):
     ```xml
     <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
       <zip-file>
         <pe-file path="*.exe"><authenticode-sign/></pe-file>
       </zip-file>
     </artifact-configuration>
     ```
3. In GitHub → Settings → Secrets and variables → Actions (environment `release`):
   - variable `SIGNPATH_ORGANIZATION_ID` (and `SIGNPATH_PROJECT_SLUG` / `SIGNPATH_POLICY_SLUG` if
     you named them differently), secret `SIGNPATH_API_TOKEN` (a CI user's token).
4. Push a release tag. The Windows job then packages the app, has SignPath sign it, builds the
   installer from the signed app, has that signed, refreshes `latest.yml`'s checksum
   (`scripts/refresh-latest-yml.mjs`) and uploads. Signed builds also set the update publisher check
   to "SignPath Foundation", so from then on only updates signed by it install.

**Windows, free: Microsoft Store**

Microsoft signs Store packages itself, so Store installs show no SmartScreen warning and list your
own name as the publisher. Registering as an individual developer is free.

1. Sign up at <https://partner.microsoft.com> (Windows & Xbox, individual account) and reserve the
   app name "zer0bot".
2. In the app's Product identity page, copy three values into GitHub variables (environment
   `release`): `MS_STORE_IDENTITY_NAME` (Package/Identity/Name), `MS_STORE_PUBLISHER`
   (Package/Identity/Publisher, starts with `CN=`) and `MS_STORE_PUBLISHER_NAME` (publisher display name).
3. Push a release tag. The Windows job also builds `zer0bot <version>.appx` and attaches it to
   the workflow run as the `microsoft-store-package` artifact. Download it and upload it to a new
   Partner Center submission (privacy policy URL, screenshots and age rating are asked once).
4. Store installs update through the Store; zer0bot's own updater switches itself off there.

**macOS** — an Apple Developer ID Application certificate:

- `CSC_LINK` / `CSC_KEY_PASSWORD`: the exported `.p12` (base64) and its password.
- Notarization runs automatically when `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` (from
  appleid.apple.com) and `APPLE_TEAM_ID` are set. The hardened runtime is on; entitlements are in
  `build-resources/entitlements.mac.plist` (JIT, microphone, network client, library validation
  off for our own signed native modules).

**Linux** — no signing; publish SHA-256 sums with the release.

## Releasing

1. Bump `version` in `apps/desktop/package.json`, update `docs/PROGRESS.md`, commit.
2. `git tag v0.2.0 && git push --tags`.
3. `.github/workflows/release.yml` builds Windows, macOS (arm64 + x64) and Linux, signs what it
   can, and publishes a GitHub Release with the `latest*.yml` update feeds.
4. Installed apps download the update in the background
   (SHA-512 checked, plus the code signature on Windows/macOS) and show "Restart to update".

## CI

`.github/workflows/ci.yml` runs on every push and PR, on Ubuntu, Windows and macOS: lint,
typecheck, unit tests, the Electron e2e suite (under xvfb on Linux), an unpacked package plus the
packaged smoke test, and an Electronegativity scan that fails on high-severity findings.
