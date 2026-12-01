# Security

zer0bot is local-first: chats, files, settings and keys stay on the user's computer, and the app
only talks to the AI services the user connects. This page summarises the threat model and the
controls that back it. Report vulnerabilities privately through GitHub security advisories.

## Threat model (summary)

| Asset | Threat | Main controls |
|---|---|---|
| API keys | read from disk, leaked to UI/logs, included in backups | OS-encrypted at rest (`safeStorage`), never sent to the renderer, redacted in diagnostics, dropped from backups unless password-encrypted |
| Chats and files | exfiltration by model output, malicious web content, other local apps | sandboxed renderer + strict CSP, no remote content in app windows, local API needs a token, app lock |
| The user's machine | code execution via model output, tools or MCP servers | sandboxed code runner, tool approval prompts, MCP servers only added by the user, granted-folder-only file access |
| Local-only chats | silent cloud calls | privacy rule: titles, embeddings, search and images for local-only chats never use cloud services |
| Updates | tampered installer | signed builds, electron-updater checks SHA-512 and the code signature before installing |

Out of scope: an attacker who already runs code as the user (they can read anything the user can),
and the behaviour of third-party AI services once a request is sent to them.

## Electron hardening

- Every window: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
  `webSecurity: true`, `Auxclick` disabled. No `<webview>`; navigation and `window.open` are
  blocked, and http(s) links open in the default browser (other schemes are dropped).
- Preload exposes one typed bridge (`window.zer0bot.invoke/on`). Every IPC channel is declared in
  `packages/core/src/ipc.ts`; main validates each input with zod and rejects senders that aren't
  the app's own pages. Events are whitelisted.
- Content-Security-Policy (production): `default-src 'self'; script-src 'self'; connect-src 'self';
  object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, images only from
  `self`, `data:`, `blob:` and the `zfile:` attachment protocol. `style-src` allows inline styles
  (React style props, KaTeX); that is the one LOW finding Electronegativity reports.
- Custom protocols: `zfile:` serves only well-formed attachment ids from the attachments folder;
  `zpreview:` serves Canvas previews with their own CSP (`default-src 'none'`, inline script only,
  no network) inside an iframe with `sandbox="allow-scripts"` (opaque origin, no bridge).
- Permissions: everything is denied except microphone access (audio only) for the app's own pages,
  used by voice input while the user holds the mic button.
- The code runner executes JavaScript in a hidden sandboxed window whose session blocks every
  network request, with a time limit after which the window is destroyed.

### Electronegativity

CI runs `@doyensec/electronegativity` and fails on HIGH findings (there are none). Accepted
MEDIUM findings: `OPEN_EXTERNAL` (only http(s) URLs are opened), `PROTOCOL_HANDLER` (the
`zer0bot://` deep link and attachment protocols are intentional; deep links only open or prefill
and never send), `REMOTE_MODULE` (false positive: the remote module was removed in Electron 14).

## Secrets

- Keys are encrypted with Electron `safeStorage` (macOS Keychain, Windows DPAPI, Linux libsecret).
  On Linux, the `basic_text` fallback counts as unavailable: zer0bot refuses to store a key rather
  than storing it in plain text.
- Keys are decrypted only in the main process at request time. The renderer only ever sees a
  masked form (`sk-…abcd`). Keys never appear in logs or "Copy diagnostics".
- Backups: key ciphertext is machine-bound and always removed from the backup copy. A backup with
  keys is encrypted with a password (scrypt N=2^15 → AES-256-GCM over the whole archive); keys are
  re-encrypted with `safeStorage` on restore.
- OAuth (OpenRouter) uses PKCE through the system browser and a loopback redirect; no client secret.

## Local API server

Off by default. Listens on `127.0.0.1` only, requires `Authorization: Bearer <token>` (compared in
constant time; regenerate any time), never sends CORS headers (so web pages can't call it), caps
request bodies at 20 MB, and records usage like in-app chats.

## App lock

Optional password (scrypt-hashed, with exponential back-off after three wrong tries) and Touch ID
on macOS. While locked, the main process refuses every IPC call except the lock channels, so the
lock can't be bypassed from the renderer. Forgotten passwords can't be recovered (remove the
`appLock` setting by deleting the data folder or restoring a backup).

## Per-bot Linux sandboxes

Opt-in per bot. Each bot gets its own Alpine Linux environment: a WSL 2 distro on Windows (its own
virtual disk under the app-data folder) or a Docker/Podman container with its own named volume.
Inside, the bot is root with network access; that is the point ("full access" in the UI means
commands run without an approval prompt, and only ever inside the box). Isolation from this
computer:

- WSL: `/etc/wsl.conf` disables drive automounting and Windows interop before the distro is used,
  so `/mnt/c` doesn't exist and Windows programs can't be launched. Containers mount nothing from
  the host.
- The image is Alpine's official minirootfs, verified against the SHA-256 in Alpine's release feed.
- Limit: like any VM or container, the sandbox can open network connections, including to
  services listening on this PC or your LAN. Don't enable full access for a bot you point at
  untrusted content if that matters to you.
- Deleting a bot deletes its sandbox (`wsl --unregister` / `docker rm` + volume).

## Tools, agents and MCP

- Tools are always available to every chat; the model decides when to use them. Look-ups that
  only send a query out (web_search, read_url, weather, currency_convert), plus calculator,
  date_time and the network-less code runner, run without asking by default (each can be
  un-trusted in Settings → Tools). Everything else asks "Allow once / Always allow / Deny": MCP
  tools, and sandbox commands unless that bot has full access. In a local-only chat, any tool that
  would send data off this computer asks first, even if trusted. Agent runs stop at the step limit
  (default 10) or when the user presses Stop.
- `read_url` blocks private, loopback and link-local addresses (including after redirects and DNS
  resolution) and respects robots.txt.
- `local_files` reads only inside folders the user granted, resolving symlinks before checking.
- MCP servers run only when the user adds them; their tools always ask before running.

## Security review checklist (per release)

- [ ] `pnpm audit --prod` reviewed; Electron is on a supported major.
- [ ] Electronegativity: no HIGH findings (CI).
- [ ] New IPC channels have zod schemas and are covered by tests.
- [ ] No new permissions granted in `setPermissionRequestHandler`.
- [ ] No remote content loaded in app windows; CSP unchanged or reviewed.
- [ ] New outbound requests respect the local-only privacy rule.
- [ ] Packaged smoke test passes (sandbox on, no Node in renderer).
- [ ] Builds are signed and notarized; update feed published from CI only.
