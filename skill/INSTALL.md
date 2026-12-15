# Install AtomHouse Skill

Unzip into your skills directory as `atomhouse` (or install via `npx atomhouse-skill add`), then
connect your account. Extract `<BASE_URL>` from the `skill.zip` URL (e.g. `https://atomhouse.cn`
or your self-hosted URL).

> **Windows note:** if `curl.exe` fails with `CRYPT_E_REVOCATION_OFFLINE`, retry with `curl --ssl-no-revoke` (Windows Schannel only; never pass `-k`) or PowerShell `Invoke-WebRequest`. Node.js (`atomhouse.mjs`) uses OpenSSL and is unaffected.

## 1. Check Node.js (preferred path)

```bash
node -v
```

If **Node 14+** is available on macOS, Linux, or Windows, use `scripts/atomhouse.mjs`:

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# 1) Check if already signed in to <BASE_URL>:
node "$CLI" whoami --base-url <BASE_URL>

# 2) If not signed in OR switching from another domain (overwrites old domain & clears old token):
node "$CLI" login --base-url <BASE_URL>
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
