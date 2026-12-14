# Install AtomHouse Skill

Unzip into your skills directory as `atomhouse` (or install via `npx atomhouse-skill add`), then
connect your account.

## 1. Check Node.js (preferred path)

```bash
node -v
```

If **Node 14+** is available on macOS, Linux, or Windows, use `scripts/atomhouse.mjs` inside this
skill directory (zero dependencies, origin-bound tokens, no raw `curl` needed):

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# 1) Check if already signed in:
node "$CLI" whoami

# 2) If not signed in, start non-blocking Device Flow (prints code & link immediately):
node "$CLI" login --base-url https://atomhouse.cn
# International service: https://atomhouse.cloud
# Self-hosted instance:  replace with your instance URL
```

**Important:** show `verification_uri_complete` on its own line as a bare link to the user (never
run `open_command` silently). Then wait for approval (polls every 6s up to 10m):

```bash
node "$CLI" claim <USER-CODE> --wait
```

Once connected, verify your workspaces & apps:

```bash
node "$CLI" workspace info
```

Reply briefly: connected (state `user.email`), and mention two next steps:
- **Build an app** — `app create` + `site publish`
- **Query existing data** — `table list` + `table describe` + `sql`

## 2. If Node 14+ is NOT available

Fall back to [reference/mcp-fallback.md](reference/mcp-fallback.md) for the `curl` + `/api/v1/mcp`
onboarding steps.
