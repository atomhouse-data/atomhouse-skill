# Install AtomHouse Skill

Use the origin of the `install.md` or `skill.zip` URL as `BASE_URL` (e.g. `https://atomhouse.cn`).
You can also read this guide before downloading via `GET <BASE_URL>/api/v1/install.md`.

On Windows, use `Invoke-WebRequest` for `CRYPT_E_REVOCATION_OFFLINE`. Keep TLS verification enabled.

| Agent | Skill directory (`<skill-dir>`) | Notes |
|---|---|---|
| Claude Code | `~/.claude/skills/atomhouse` | Project scope: `./.claude/skills/atomhouse` |
| Antigravity | `~/.gemini/config/skills/atomhouse` | Project scope: `./.agents/skills/atomhouse`; if using a separate skill registry, refresh it after installing or upgrading |
| Codex | `~/.codex/skills/atomhouse` | Reuse `~/.agents/skills/atomhouse` if present. Project scope: `./.agents/skills/atomhouse` |
| Cursor | `~/.cursor/skills/atomhouse` | Project scope: `./.cursor/skills/atomhouse`. Check for a shared `./.agents/skills/atomhouse` first |
| WorkBuddy | `~/.workbuddy/skills/atomhouse` | If `atomhouse__*` (e.g. SkillHub) already exists, update the active copy in place |
| Other agents | `<skills-dir>/atomhouse` | Unzip so `SKILL.md` sits directly under `atomhouse/` |

> **Avoid duplicate installs:** run `ls "<skills-dir>"` before unzipping. If `atomhouse` or `atomhouse__*` already exists, identify the active directory and update it in place — do not keep two folders with `name: atomhouse`.

```bash
# Fresh installation only. Replace the directory and origin with the selected values.
SKILLS_DIR="<skills-dir>"
BASE_URL="https://atomhouse.cn"
mkdir -p "$SKILLS_DIR" &&
  archive=$(mktemp) &&
  curl -fsSL "$BASE_URL/api/v1/skill.zip" -o "$archive" &&
  unzip -nq "$archive" -d "$SKILLS_DIR"
```

For a **new installation on Windows**, set `$SkillsDir` to the parent directory for the selected Agent. For example, WorkBuddy uses `$SkillsDir = Join-Path $HOME '.workbuddy/skills'`. Check for an existing installation first.

```powershell
$BaseUrl = 'https://atomhouse.cn'
$Archive = Join-Path ([IO.Path]::GetTempPath()) ("atomhouse-" + [guid]::NewGuid() + ".zip")
try {
  Invoke-WebRequest -Uri "$BaseUrl/api/v1/skill.zip" -OutFile $Archive -ErrorAction Stop
  Expand-Archive -LiteralPath $Archive -DestinationPath $SkillsDir -ErrorAction Stop
} finally {
  Remove-Item -LiteralPath $Archive -ErrorAction SilentlyContinue
}
$CLI = Join-Path $SkillsDir 'atomhouse/scripts/atomhouse.mjs'
node $CLI connect --base-url $BaseUrl
```

If this command returns a link, follow the authorization step below and stop. Do not run connect a second time.

**Alternative Node 18+ shortcut for a new installation** (replace `codex` with your target)
```bash
npx -y atomhouse-skill add --target codex --base-url https://atomhouse.cn --connect
```

## Connect

Use Node 14+ for the CLI. If Node or shell execution is unavailable, follow [reference/mcp-fallback.md](reference/mcp-fallback.md).
For headless use without an explicit profile, supply `ATOMHOUSE_TOKEN` and optionally `ATOMHOUSE_BASE_URL` through the environment.
Keep a selected `--account work` (substitute your profile) on every call. It ignores `ATOMHOUSE_TOKEN` and prefers the saved deployment over `ATOMHOUSE_BASE_URL`. For a second instance use a separate profile. Explicit `login` can clear the selected profile’s previous token when changing deployments.

Set `CLI="<skill-dir>/scripts/atomhouse.mjs"` and run `node "$CLI" connect --base-url https://atomhouse.cn`.
Use your deployment origin in both commands. The CLI uses Node built-ins and stores local credentials under `~/.atomhouse_cfg/` with mode 0600.
`connect`, `whoami` and `workspace info` only report available updates. Continue the task with the installed version. On network failures see [proxy and installation checks](reference/troubleshooting.md) before retrying authorization.

For diagnosis, `doctor` reports `status` and `next_action`. An exit code of 1 with `login_required` means installation succeeded and sign-in is needed. Avoid reinstalling. See [recovery steps](reference/troubleshooting.md).

If connected, confirm the active account and relevant workspace. Continue the requested task. Offer “Build an app” or “Query existing data” only for an installation-only request.

## Authorize when prompted

`connect` and `login` return immediately. Send the following as the final visible reply with the complete public URL including its fragment and the displayed code. Keep device secrets and tokens private.

[点击这里打开 AtomHouse 授权](VERIFICATION_URI_COMPLETE)

核对授权码 USER-CODE，点击「同意授权」后，回到这里回复「已授权」。

In English use “Open AtomHouse authorization” and ask for “Approved”. In plain text put the full URL on its own line.
Wait for confirmation without opening a browser, polling or requesting another code.
Only after confirmation, execute the returned claim command once from the same IP. Keep its exact script path, public code, account and deployment. For structured output use `connect --json` and retain the returned `after_user_confirmation` command in task context. Never assume shell variables persist.
After a successful claim resume the original task. JSON mode omits unrelated workspaces. If pending, resend the same link and wait. A local timeout does not mean expiry.
Stop on denial. If consumed, check `node "$CLI" whoami`. Only request a new code after confirmed expiry or an explicit request.

For a requested update, use `node "$CLI" upgrade --check` first. If the check fails or `latest` is null, [diagnose and retry](reference/troubleshooting.md#version-check-failed) before claiming an update status. If `server_older` is true, keep the installed version. When the server is newer, run `node "$CLI" upgrade` in place. Reserve `--force --allow-downgrade` for an explicitly requested rollback. Refresh the agent’s skill registry if applicable.
