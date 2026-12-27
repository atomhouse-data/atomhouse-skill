# Install AtomHouse Skill

Use the origin of the `skill.zip` URL as `BASE_URL` (e.g. `https://atomhouse.cn`).
You can also read this guide before downloading via `GET <BASE_URL>/api/v1/install.md`.

On Windows, for `curl.exe` `CRYPT_E_REVOCATION_OFFLINE` use `Invoke-WebRequest`
or `curl --ssl-no-revoke` (Schannel only). Never use `-k`.

## Where to Install

| Agent | Skill directory (`<skill-dir>`) | Notes |
|---|---|---|
| Claude Code | `~/.claude/skills/atomhouse` | Project scope: `./.claude/skills/atomhouse` |
| Antigravity | `~/.gemini/config/skills/atomhouse` | Project scope: `./.agents/skills/atomhouse`; if using a separate skill registry, refresh it after installing or upgrading |
| Codex | `~/.codex/skills/atomhouse` | Project scope: `./.agents/skills/atomhouse` |
| Cursor | `~/.cursor/skills/atomhouse` | Project scope: `./.agents/skills/atomhouse` |
| WorkBuddy | `~/.workbuddy/skills/atomhouse` | If `atomhouse__*` (e.g. SkillHub) already exists, overwrite in place or remove the old copy first |
| Other agents | `<skills-dir>/atomhouse` | Unzip so `SKILL.md` sits directly under `atomhouse/` |

> **Avoid duplicate installs:** run `ls "<skills-dir>"` before unzipping. If `atomhouse` or `atomhouse__*` already exists, remove the old copy or update it in place with `upgrade` — do not keep two folders with `name: atomhouse`.

**No Node required (download & unzip):**

```bash
mkdir -p "<skills-dir>"
curl -fsSL "<BASE_URL>/api/v1/skill.zip" -o /tmp/atomhouse-skill.zip
unzip -oq /tmp/atomhouse-skill.zip -d "<skills-dir>"
```

**Shortcut (if Node 18+ is available):**

```bash
npx -y atomhouse-skill add --target <claude|antigravity|codex|cursor|workbuddy> --base-url https://atomhouse.cn --connect
```

## 1. First-Time Connect (1 Command)

Run `connect` directly — it checks Node version, validates any existing token, and either returns your account/workspace summary or starts a single non-blocking authorization request.

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"
node "$CLI" connect --base-url https://atomhouse.cn
```

- If `node` is missing or older than **Node 14**, switch immediately to [reference/mcp-fallback.md](reference/mcp-fallback.md).
- If the output contains `"status": "connected"`, you are done — report `account.email` and `workspaces` and ask what to build or query.
- If it prints an authorization link and `USER-CODE`, continue to step 2.

## 2. Send the Link and End This Turn

Immediately send this as the **final visible chat reply**, substituting the
complete URL (including its fragment) and the public code printed by `connect`:

[点击这里打开 AtomHouse 授权](VERIFICATION_URI_COMPLETE)

核对授权码 USER-CODE，点击「同意授权」后，回到这里回复「已授权」。

In English use “Open AtomHouse authorization” and ask for “Approved”.
In plain text put the full URL on its own line. Keep device secrets and tokens private.
Tool output and progress messages may be hidden. End the turn here — do **not**
open a browser, poll, start a background task, or request another code.

**Only after the user confirms**, claim once from the same IP and account:

```bash
node "$CLI" claim <USER-CODE>
```

`claim` prints your connected account and workspace summary directly — no extra `workspace info` call is needed.
Pending means resend the same link and stop. A local timeout does not mean expiry.
Offer a new link only on server-confirmed expiry or explicit request.
Stop on denial. If consumed, run `node "$CLI" whoami` first.

## 3. Behavior & Security Contract

- **Non-blocking auth**: `connect` and `login` make **one** HTTP request and exit immediately. They print only the public authorization URL and `USER-CODE` — never `device_code` or bearer tokens.
- **Zero-dependency CLI**: `scripts/atomhouse.mjs` uses only Node.js built-in modules (`fs`, `http`/`https`, `os`, `path`, `readline`, `url`, `zlib`). It has no third-party dependencies, never invokes `child_process`, communicates only with `<BASE_URL>`, and stores credentials strictly under `~/.atomhouse_cfg/` (mode `0600`).

## 4. Upgrading & Non-Interactive Environments

- **Upgrade an existing install**: run `node "$CLI" upgrade` (do not re-download `skill.zip` manually). Check first with `upgrade --check`. If your agent manages a separate skill registry (e.g. Antigravity), refresh the managed copy after upgrading.
- **Headless / CI / Sandbox (`ATOMHOUSE_TOKEN`)**: skip the Device Flow by setting `ATOMHOUSE_TOKEN` (and optionally `ATOMHOUSE_BASE_URL`), then run `node "$CLI" connect --base-url <BASE_URL>` or any CLI command directly.
