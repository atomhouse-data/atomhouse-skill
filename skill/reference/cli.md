# AtomHouse CLI Reference (`scripts/atomhouse.mjs`)

Compatible with **Node 14+** (zero external dependencies; uses `fetch` on Node 18+ and built-in `http`/`https` on Node 14/16).

## Shared app across platforms

Run `node scripts/atomhouse.mjs app platforms -w acme -a crm` to list Web sites, WeChat configuration, OAuth callbacks and their shared REST and realtime URLs. Keep the same workspace and app when adding a platform. An unavailable result means the server could not return that platform’s configuration.

## Smart devices

Use `app iot get|enable|disable|list -w WORKSPACE -a APP`. Send a complete desired state with `app iot desired -w home -a lights --id DEVICE_ID --json '{"on":true}'`. Unpair with `app iot unbind -w home -a lights --id DEVICE_ID` only when requested. This deletes state and revokes the credential. See [smart-devices.md](smart-devices.md).

## Mobile apps

Read `app oauth get -a APP [-w WS]` first. On CN use the returned `hosted_redirect_uri` when available. For a new iOS app use `app oauth set -a APP --json '{"enabled":true,"redirect_uris":[],"hosted":{"ios":{"team_id":"ABCDE12345","bundle_id":"com.example.crm"}}}'`. Preserve existing Android settings and custom URLs. See [mobile-app.md](mobile-app.md) for both platforms.

For custom domains, read the current settings first. Use `app oauth set -a APP --json '{"enabled":true,"redirect_uris":["https://login.example.com/callback"]}'` with the complete list. Removing a callback revokes its sessions. Verify pending domains with `app oauth verify -a APP --domain login.example.com`. See [mobile-app.md](mobile-app.md) for DNS verification, link association and runtime login.

## Scope & Safety Rules

- **`-w / --workspace <slug>`**: **Optional everywhere.** Defaults to your account's default workspace; pass `-w` to target another workspace.
- **`-a / --app <slug>`**: **Required for all in-app resources** (`app update/ai/access/role`, `table`, `sql`, `object`, `site`, `fn`, `release`). Omitted for auth commands, `workspace *`, and `app create`.
- **`-s / --site <slug>`**: Optional on `site *` (defaults to the first site in the app).
- **Required vs Optional**: `<arg>` is required, `[arg]` is optional. Run `node scripts/atomhouse.mjs <resource> --help` anytime.
- **Security**: stored tokens (`0600`) are bound to their login `origin`; non-local `http://` is refused unless `--allow-insecure-http`; `token set` only accepts stdin/TTY; `site connection set` supports `--auth-secret-env <VAR>`.

---

## Auth (`connect`, `login`, `claim`, `whoami`, `token`)

```bash
# 0. Idempotent one-step connect (returns summary if already signed in; starts Device Flow otherwise)
node scripts/atomhouse.mjs connect --base-url https://atomhouse.cn

# 1. Start non-blocking Device Flow (prints user_code + verification_uri_complete immediately)
node scripts/atomhouse.mjs login --base-url https://atomhouse.cn

# Send the visible approval message from INSTALL.md and END the chat turn.
# 2. Only after the user replies, claim once from the same IP with the original code.
node scripts/atomhouse.mjs claim <USER-CODE>

# 3. Verify active account (includes account.id & atom_id), workspaces, and server-supported tools
# (`connect`, `whoami` & `workspace info` default to compact summary; pass --full to expand apps/tables)
# (auto-upgrade checks skill_version; pass --no-upgrade or ATOMHOUSE_NO_AUTO_UPGRADE=1 to skip)
node scripts/atomhouse.mjs whoami
node scripts/atomhouse.mjs whoami --full
node scripts/atomhouse.mjs doctor --base-url https://atomhouse.cn
node scripts/atomhouse.mjs capabilities
node scripts/atomhouse.mjs upgrade --check   # check only
node scripts/atomhouse.mjs upgrade           # download & apply update from server
node scripts/atomhouse.mjs logout            # revoke current session and clear local token

# 4. Manage credentials (multi-account via --account <name>)
echo "$TOKEN" | node scripts/atomhouse.mjs token set --account work --base-url https://atomhouse.cloud
node scripts/atomhouse.mjs token path --account work
node scripts/atomhouse.mjs token clear --account work
```

---

## `workspace`

```bash
# Show compact account & workspace summary (default); pass --full or -a <app> to expand apps and tables
node scripts/atomhouse.mjs workspace info
node scripts/atomhouse.mjs workspace info -w my-team
node scripts/atomhouse.mjs workspace info --full -w my-team

# Read-only SQL across all apps in the workspace (owner/admin only)
node scripts/atomhouse.mjs workspace query "SELECT count(*) FROM app_crm.leads"
node scripts/atomhouse.mjs workspace query "SELECT * FROM app_shop.orders LIMIT 10" -w my-team

# Borrow / return the workspace throwaway test account (30m lease)
node scripts/atomhouse.mjs workspace test-account borrow
node scripts/atomhouse.mjs workspace test-account return

# Add / remove workspace members (admin/owner only)
node scripts/atomhouse.mjs workspace member add --email alice@example.com --role member
node scripts/atomhouse.mjs workspace member remove --atom-id alice01
```

---

## `app` (Apps, AI Config, Access Requests & Roles)

```bash
# Create app (slug must be 1-16 lowercase [a-z0-9] with no hyphens; ASCII names auto-derive, Chinese names require --slug)
node scripts/atomhouse.mjs app create "Notes App" --description "Team notes"
node scripts/atomhouse.mjs app create "客户反馈" --slug feedback -w my-team \
  --json '{"tables":[{"name":"items","columns":[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"title","type":"VARCHAR","nullable":false}],"primary_key":["id"]}]}'

# Update app display name, description, or access-request toggle
node scripts/atomhouse.mjs app update -a feedback --name "客户反馈墙" --description "Public feedback" --requests-open true

# Built-in AI configuration (providers/API keys are configured by a human in Workspace -> Models)
node scripts/atomhouse.mjs app ai get -a feedback
node scripts/atomhouse.mjs app ai set -a feedback --provider openai --model gpt-4o \
  --builtin-tools data_query,data_schema,file_read --external-mcp false --max-steps 12

# Access requests
node scripts/atomhouse.mjs app access request -a feedback --capability write --reason "Need to post feedback"
node scripts/atomhouse.mjs app access list -a feedback --status pending
node scripts/atomhouse.mjs app access review req_123 -a feedback --approve --note "Welcome"

# App roles (row & column policies)
# Note: `assign` ONLY grants or replaces a role — it NEVER revokes access. Use `revoke` to remove.
node scripts/atomhouse.mjs app role list -a feedback
node scripts/atomhouse.mjs app role set member_own -a feedback --label '{"zh":"普通成员","en":"Member"}' --description "Read/write own rows" \
  --json '{"tables":[{"table":"items","can_read":true,"can_write":true,"read_filter":"owner_id = {user_id}","write_filter":"owner_id = {user_id}"}]}'
# Anonymous visitors: the `guest` role only (`--guest-ai true` / `--guest-functions true` are opt-in when explicitly needed)
node scripts/atomhouse.mjs app role set guest -a feedback \
  --json '{"tables":[{"table":"items","can_read":true,"can_write":false,"read_filter":"published = true"}]}'
node scripts/atomhouse.mjs app role assign member_own -a feedback --email alice@example.com
node scripts/atomhouse.mjs app role assign member_own -a feedback --atom-id alice01
node scripts/atomhouse.mjs app role revoke -a feedback --atom-id alice01
node scripts/atomhouse.mjs app role delete member_own -a feedback
```

---

## `table` & `sql`

```bash
# Inspect schema
node scripts/atomhouse.mjs table list -a feedback
node scripts/atomhouse.mjs table describe items -a feedback

# Create table (--columns required unless passed via --json / --data-file)
node scripts/atomhouse.mjs table create items -a feedback \
  --columns '[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"title","type":"VARCHAR","nullable":false}]' \
  --primary-key id

# Read, insert, update, delete rows
node scripts/atomhouse.mjs table read items -a feedback --limit 20 --offset 0 --count \
  --filters '[{"column":"id","op":"gte","value":1}]' --sort '["id"]'
node scripts/atomhouse.mjs table insert items -a feedback --json '[{"title":"First item"}]'
node scripts/atomhouse.mjs table update items -a feedback --json '[{"pk":{"id":1},"values":{"title":"Edited item"}}]'
node scripts/atomhouse.mjs table delete items -a feedback --keys '[{"id":1}]'

# Drop table (requires exact --confirm <table>)
node scripts/atomhouse.mjs table drop old_items -a feedback --confirm old_items

# Saved SQL views (models)
node scripts/atomhouse.mjs table model list -a feedback
node scripts/atomhouse.mjs table model create recent_items -a feedback \
  --sql "SELECT id, title FROM items ORDER BY id DESC LIMIT 50" --description "Latest 50 items" --sources items

# Direct DuckDB SQL (SELECT or ALTER TABLE)
node scripts/atomhouse.mjs sql "SELECT count(*) AS total FROM items" -a feedback
node scripts/atomhouse.mjs sql "ALTER TABLE items ADD COLUMN done BOOLEAN DEFAULT false" -a feedback
```

---

## `object` (Private App Storage)

```bash
node scripts/atomhouse.mjs object list -a feedback --prefix exports/ --limit 50
node scripts/atomhouse.mjs object put exports/summary.txt --file ./summary.txt -a feedback --content-type text/plain
node scripts/atomhouse.mjs object put private/note.txt --content "secret" -a feedback --visibility private
node scripts/atomhouse.mjs object put shared/doc.txt --content "team" -a feedback --visibility users --users alice01,bob@example.com
node scripts/atomhouse.mjs object acl shared/doc.txt -a feedback --visibility roles --roles editor,reviewer
node scripts/atomhouse.mjs object get exports/summary.txt -a feedback --out ./downloaded-summary.txt
node scripts/atomhouse.mjs object delete exports/summary.txt -a feedback
```

---

## `site` (Static Hosting, External APIs & Custom Domains)

```bash
# Initial publication. For an existing site use only the needed upload commands.
node scripts/atomhouse.mjs site publish -a feedback --slug portal --title "Feedback Portal" --index-file index.html
node scripts/atomhouse.mjs site upload index.html --file ./dist/index.html -a feedback
node scripts/atomhouse.mjs site upload assets/logo.png --file ./dist/logo.png -a feedback --release "$RELEASE_ID"
node scripts/atomhouse.mjs site upload --dir ./dist -a feedback            # batch upload directory (5-way parallel, skips dotfiles & node_modules)
node scripts/atomhouse.mjs site download index.html -a feedback --out ./downloaded-index.html
node scripts/atomhouse.mjs site download --all -a feedback --out ./site-backup
node scripts/atomhouse.mjs site status -a feedback
node scripts/atomhouse.mjs site unpublish -a feedback -s portal

# Browser fetch() CSP allowlist
node scripts/atomhouse.mjs site origins set https://api.example.com,https://cdn.example.com -a feedback
node scripts/atomhouse.mjs site origins clear -a feedback

# Server-side external HTTP API connections (secrets read from env var, never argv)
node scripts/atomhouse.mjs site connection list -a feedback
node scripts/atomhouse.mjs site connection set stripe -a feedback \
  --url https://api.stripe.com --auth-type bearer --auth-secret-env STRIPE_KEY \
  --methods GET,POST --timeout-ms 5000 --enable
node scripts/atomhouse.mjs site connection delete stripe -a feedback

# Custom domains (Pro+ plans)
node scripts/atomhouse.mjs site domain list -a feedback
node scripts/atomhouse.mjs site domain add app.example.com -a feedback --icp "京ICP备..."
node scripts/atomhouse.mjs site domain verify app.example.com -a feedback
node scripts/atomhouse.mjs site domain delete app.example.com -a feedback
```

---

## `fn` & `release`

```bash
# Deploy, test, and call JS functions
# Note: `fn deploy` --method uses lowercase (get|post|any); `fn test`/`call` use GET|POST.
# On `fn test`, use `--query` for string query params and `--body` for JSON request payloads.
node scripts/atomhouse.mjs fn list -a feedback
node scripts/atomhouse.mjs fn deploy digest --file ./digest.js -a feedback \
  --description "Daily digest" --method post --timeout-ms 5000 --ai-tool
node scripts/atomhouse.mjs fn test digest --file ./digest.js -a feedback --method GET --query '{"limit":"10"}'
node scripts/atomhouse.mjs fn test digest --file ./digest.js -a feedback --method POST --body '{"items":[1,2]}'
node scripts/atomhouse.mjs fn call digest -a feedback --method POST --body '{"force":true}'

# Run & poll async function tasks (required for atomhouse.ai / long-running work)
node scripts/atomhouse.mjs fn task start digest -a feedback --method POST --body '{"force":true}'
node scripts/atomhouse.mjs fn task status task_123

# Toggle a deployed function as an AI Tool
node scripts/atomhouse.mjs fn ai-tool digest -a feedback --enable --description "Run daily digest"

# Scheduled & row-change triggers
node scripts/atomhouse.mjs fn trigger list digest -a feedback
node scripts/atomhouse.mjs fn trigger create digest -a feedback --kind schedule --interval-secs 3600
node scripts/atomhouse.mjs fn trigger create digest -a feedback --kind calendar --at 09:00
node scripts/atomhouse.mjs fn trigger create digest -a feedback --kind table_change --table items --events any
node scripts/atomhouse.mjs fn trigger delete digest trig_123 -a feedback

# Stage high-risk changes. A low-risk live edit needs no release.
node scripts/atomhouse.mjs release list -a feedback
# Only create if there is no existing draft.
node scripts/atomhouse.mjs release create -a feedback --note "Validate a new workflow"
# Set RELEASE_ID from release.id, then follow hosting-advanced.md.
node scripts/atomhouse.mjs release review "$RELEASE_ID" -a feedback
# After verification and explicit approval for the reviewed ID:
# node scripts/atomhouse.mjs release promote "$RELEASE_ID" -a feedback
# Discard only when requested. Test rows will be deleted.
# node scripts/atomhouse.mjs release discard "$RELEASE_ID" -a feedback
```

---

## `showcase`

```bash
# Share a published site to /showcases ("分享作品")
node scripts/atomhouse.mjs showcase share -a feedback --title "Customer Feedback Wall" \
  --tagline "Collect and triage user feedback" --category productivity \
  --tags feedback,saas --access-mode open --description-file ./SHOWCASE.md

# Upload screenshots / demo videos (max 10 items: 5 MiB images, 30 MiB videos)
node scripts/atomhouse.mjs showcase media add -a feedback --file ./screenshot.png --caption "Main board"
node scripts/atomhouse.mjs showcase media delete <key> -a feedback

# Browse or inspect showcases
node scripts/atomhouse.mjs showcase list --category productivity --order hot --limit 10
node scripts/atomhouse.mjs showcase list --mine
node scripts/atomhouse.mjs showcase get -a feedback
node scripts/atomhouse.mjs showcase get --slug <showcase-slug>

# Remove showcase
node scripts/atomhouse.mjs showcase delete -a feedback
```

---

## `blog`

```bash
# Upload an image (<= 10 MiB) or video (<= 50 MiB) for a blog post
node scripts/atomhouse.mjs blog media add --file ./cover.png
node scripts/atomhouse.mjs blog media add --file ./demo.mp4

# Publish or draft a technical article to /blog ("创作博客")
node scripts/atomhouse.mjs blog create --title "DuckDB Tips" \
  --summary "Fast analytics in the browser" --category tech \
  --tags duckdb,rust --content-file ./post.md --status published

# Update an existing post (by --id or --slug)
node scripts/atomhouse.mjs blog update --slug duckdb-tips-abc123 \
  --content-file ./post-v2.md

# Browse, inspect, or delete posts
node scripts/atomhouse.mjs blog list --category tech --order latest --limit 10
node scripts/atomhouse.mjs blog list --mine
node scripts/atomhouse.mjs blog get --slug duckdb-tips-abc123
node scripts/atomhouse.mjs blog delete --slug duckdb-tips-abc123
```

## External Data Integrations (On-Demand)

For external databases, REST APIs, SaaS/ERP connectors, webhooks, edge agents, and AI-generated mappings (`integration presets|conn|task|preview|ai-mapping|agent`), see [integrations.md](integrations.md) (kept separate so it is only loaded when needed).
