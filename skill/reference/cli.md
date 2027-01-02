# AtomHouse CLI Reference (`scripts/atomhouse.mjs`)

Compatible with **Node 14+** (zero external dependencies; uses `fetch` on Node 18+ and built-in `http`/`https` on Node 14/16).

Set `CLI` to the absolute path of this installation's `scripts/atomhouse.mjs`. Examples use a POSIX shell. For client-specific setup see [the task index](../SKILL.md#choose-the-shortest-workflow).

Each invocation may start in a new process. Resolve the absolute CLI path again when necessary. Claude Code can resolve `${CLAUDE_SKILL_DIR}/scripts/atomhouse.mjs` from the loaded skill. For PowerShell, use single-quoted paths with spaces, and UTF-8 files via `--data-file` for JSON payloads instead of POSIX heredocs.

```powershell
node 'C:\My Skills\atomhouse\scripts\atomhouse.mjs' sql 'SELECT count(*) FROM orders' --account work -w retail -a sales
```

## Project defaults

For repeated work in one directory, after the user selects a target, save the profile and scope locally. Run the commands independently. Replace example values. A saved account supplies its deployment. For a new account include `--base-url URL`.

```sh
node "$CLI" context init --account work -w retail -a sales -s portal
node "$CLI" context show
node "$CLI" sql "SELECT count(*) FROM orders"
# Only to forget the local defaults for this directory
node "$CLI" context clear
```

Defaults are private to the current computer and exact working directory. They contain no credentials or release IDs. They apply to app resources, workspace and diagnostics. Use explicit profiles for login, claim, logout, token management, updates, blog and showcase operations. Profile and deployment conflicts stop locally. Changing workspace drops inherited app and site. Changing app drops inherited site. Use `--no-context` and explicit targets for a one-off exception. Never assume a draft is selected by context.

## Scope & Safety Rules

- Keep the selected `--account NAME` and `--base-url URL` across commands. Explicit profiles use stored credentials only. Without a profile, `ATOMHOUSE_TOKEN` overrides the default credential.
- For draft resources pass `--preview --release ID`. The preview flag rejects a missing ID and live-only commands before sending a request. List, create and review releases separately.

Examples are alternatives, not a script. Replace placeholders (including angle brackets), keep the same explicit workspace for related calls and check the intended app. Use only authorized writes. Deletions, publishing and changing permissions each need a clear request. Follow [draft review](releases.md) for high-impact edits.

- **`-w / --workspace <slug>`**: Pass `-w` explicitly for the selected workspace. REST commands require it if multiple workspaces have no marked default.
- **`-a / --app <slug>`**: **Required for all in-app resources** (`app update/ai/access/role`, `table`, `sql`, `object`, `site`, `fn`, `release`). Optional for `workspace info` to expand a specific app. Omit for auth, other workspace commands and `app create`.
- **`-s / --site <slug>`**: Select the intended existing site explicitly. Bulk downloads require this when several sites exist. Use `--slug` to name a new site at publication.
- **Required vs Optional**: `<arg>` is required, `[arg]` is optional. Run `node "$CLI" <resource> --help` anytime.
- **Security**: stored tokens (`0600`) are bound to their login `origin`; non-local `http://` is refused unless `--allow-insecure-http`; `token set` only accepts stdin/TTY; `site connection set` supports `--auth-secret-env <VAR>`.

---

## Auth (`connect`, `login`, `claim`, `whoami`, `token`)

Use [installation and connection](../INSTALL.md) for `connect`, `login` and `claim`. If approval is pending, show the verification link and stop. Do not start another login.

```bash
node "$CLI" whoami
node "$CLI" doctor --base-url https://atomhouse.cn
node "$CLI" capabilities
node "$CLI" capabilities --json  # full tool schemas
```

- Run `upgrade --check` to inspect the available version. An error or [missing latest version](troubleshooting.md#version-check-failed) means the update status is unknown. Only run `upgrade` to install a user-requested update. Discovery commands only report newer versions.
- To import an existing credential from a protected environment, use `printf '%s' "$TOKEN" | node "$CLI" token set --account work`. Specify the same account and intended `--base-url` on later calls.
- `token path --account work` locates the file. `token clear --account work` clears local credentials. `logout` also revokes the current session. Only disconnect on request.

## `workspace`

Prefer resource commands such as `table list -w myteam -a feedback` for a known target. Even scoped `workspace info` can include account and workspace summaries. If the app slug is unknown and discovery requires `workspace info -w myteam --full`, filter locally to the needed app names before sending output to the Agent. Never paste a full inventory into a report.

```bash
# Discover a workspace only if its slug is unknown.
node "$CLI" workspace info
# When metadata for one app is needed, expand just that app.
node "$CLI" workspace info -w myteam -a feedback

# Read-only SQL across all apps in the workspace (owner/admin only)
node "$CLI" workspace query "SELECT count(*) FROM app_crm.leads" -w myteam
node "$CLI" workspace query "SELECT * FROM app_shop.orders LIMIT 10" -w myteam

# Test-account lease returns a one-time password. See access.md for private handling and cleanup.
node "$CLI" workspace test-account borrow -w myteam
node "$CLI" workspace test-account return -w myteam

# Add / remove workspace members (admin/owner only)
node "$CLI" workspace member add -w myteam --email alice@example.com --role member
# node "$CLI" workspace member remove -w myteam --atom-id alice01
```

---

## `app` (Apps, AI Config, Access Requests & Roles)

```bash
# Create app (slug must be 1-16 lowercase [a-z0-9] with no hyphens; ASCII names auto-derive, Chinese names require --slug)
node "$CLI" app create "Notes App" -w myteam --description "Team notes"
node "$CLI" app create "客户反馈" --slug feedback -w myteam \
  --json '{"tables":[{"name":"items","columns":[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"title","type":"VARCHAR","nullable":false},{"name":"owner_id","type":"VARCHAR"},{"name":"published","type":"BOOLEAN","default":"false"}],"primary_key":["id"]}]}'

# Update app display name and description
node "$CLI" app update -w myteam -a feedback --name "客户反馈墙" --description "Public feedback"

# Read-only delivery readiness check (roles, auto-join, site public state, functions, drafts, AI)
node "$CLI" app doctor -w myteam -a feedback

# --expires-days accepts 1–3650 whole days or explicit 0 for permanent access. Omit to keep the duration.
# Configure automatic join for signed-in visitors (rejects admin/guest; opens requests_open)
node "$CLI" app auto-join -w myteam -a feedback --enable --role reader --expires-days 30
# node "$CLI" app auto-join -w myteam -a feedback --disable
```

See [AI configuration](ai.md) and [roles, access requests and revocation](access.md). Assigning another role does not revoke access.

## `table` & `sql`

```bash
# Inspect schema
node "$CLI" table list -w myteam -a feedback
node "$CLI" table describe items -w myteam -a feedback

# Only if items does not already exist (--columns required unless passed via --json / --data-file)
node "$CLI" table create items -w myteam -a feedback \
  --columns '[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"title","type":"VARCHAR","nullable":false},{"name":"owner_id","type":"VARCHAR"},{"name":"published","type":"BOOLEAN","default":"false"}]' \
  --primary-key id

# Read, insert, update, delete rows
node "$CLI" table read items -w myteam -a feedback --limit 20 --offset 0 --count \
  --filters '[{"column":"id","op":"gte","value":1}]' --sort '[{"column":"id","desc":false}]'
node "$CLI" table insert items -w myteam -a feedback --json '[{"title":"First item","owner_id":"TEST_USER_ID"}]'
node "$CLI" table update items -w myteam -a feedback --json '[{"pk":{"id":1},"values":{"title":"Edited item"}}]'
# node "$CLI" table delete items -w myteam -a feedback --keys '[{"id":1}]'

# Drop table (requires exact --confirm <table>)
# node "$CLI" table drop old_items -w myteam -a feedback --confirm old_items

# Saved SQL views (models)
node "$CLI" table model list -w myteam -a feedback
node "$CLI" table model create recent_items -w myteam -a feedback \
  --sql "SELECT id, title FROM items ORDER BY id DESC LIMIT 50" --description "Latest 50 items" --sources items

# Direct DuckDB SQL (SELECT or ALTER TABLE)
node "$CLI" sql "SELECT count(*) AS total FROM items" -w myteam -a feedback
node "$CLI" sql "ALTER TABLE items ADD COLUMN done BOOLEAN DEFAULT false" -w myteam -a feedback
```

---

## `object` (Private App Storage)

```bash
node "$CLI" object list -w myteam -a feedback --prefix exports/ --limit 50
node "$CLI" object put exports/summary.txt --file ./summary.txt -w myteam -a feedback --content-type text/plain
node "$CLI" object put private/note.txt --content "secret" -w myteam -a feedback --visibility private
node "$CLI" object put shared/doc.txt --content "team" -w myteam -a feedback --visibility users --users alice01,bob@example.com
node "$CLI" object acl shared/doc.txt -w myteam -a feedback --visibility roles --roles editor,reviewer
node "$CLI" object get exports/summary.txt -w myteam -a feedback --out ./downloaded-summary.txt
# node "$CLI" object delete exports/summary.txt -w myteam -a feedback
```

---

## `site` (Static Hosting, External APIs & Custom Domains)

```bash
# Initial publication. For an existing site use only the needed upload commands.
node "$CLI" site publish -w myteam -a feedback --slug portal --title "Feedback Portal" --index-file index.html
node "$CLI" site upload index.html -s portal --file ./dist/index.html -w myteam -a feedback
# Draft only. Set RELEASE_ID from release.id in releases.md.
node "$CLI" site upload assets/logo.png --file ./dist/logo.png -w myteam -a feedback -s portal --preview --release "$RELEASE_ID"
# Live only. Include --preview --release ID for a draft upload.
node "$CLI" site upload --dir ./dist -w myteam -a feedback -s portal            # batch upload directory (5-way parallel, skips dotfiles & node_modules)
node "$CLI" site download index.html -s portal -w myteam -a feedback --out ./downloaded-index.html
# Live only. For drafts, download individual paths with --release ID.
node "$CLI" site download --all -w myteam -a feedback -s portal --out ./site-backup
node "$CLI" site status -w myteam -a feedback
# Set site access (admins toggle directly; other managers submit a review request for --public)
node "$CLI" site access set -w myteam -a feedback -s portal --public --reason "Public feedback portal"
# node "$CLI" site access set -w myteam -a feedback -s portal --private
# node "$CLI" site unpublish -w myteam -a feedback -s portal
# Customize site entry appearance (login, register, request, consent)
node "$CLI" site entry get -w myteam -a feedback
node "$CLI" site entry set -w myteam -a feedback --json '{"mode":"dark","layout":"split","accent":"#10b981","headline":"Feedback Portal"}'
node "$CLI" site entry set -w myteam -a feedback --logo-file ./logo.png --backdrop-file ./backdrop.html
# node "$CLI" site entry reset -w myteam -a feedback
```

For browser origins, server-side connections and custom domains see [advanced hosting](hosting-advanced.md).

## `fn` & `release`

```bash
# Deploy, test, and call JS functions
node "$CLI" fn config -w myteam -a feedback  # Keys and types only. Never request secret values.
# Check run_as, enabled and method before changing existing functions. --run-as caller|service changes HTTP data permissions.
# Note: `fn deploy` --method uses lowercase (get|post|any); `fn test`/`call` use GET|POST.
# On `fn test`, use `--query` for string query params and `--body` for JSON request payloads.
node "$CLI" fn list -w myteam -a feedback
node "$CLI" fn deploy digest --file ./digest.js -w myteam -a feedback \
  --description "Daily digest" --method post --timeout-ms 5000 --ai-tool
node "$CLI" fn test digest --file ./digest.js -w myteam -a feedback --method GET --query '{"limit":"10"}'
node "$CLI" fn test digest --file ./digest.js -w myteam -a feedback --method POST --body '{"items":[1,2]}'
node "$CLI" fn call digest -w myteam -a feedback --method POST --body '{"force":true}'

# Run & poll async function tasks (required for atomhouse.ai / long-running work)
node "$CLI" fn task start digest -w myteam -a feedback --method POST --body '{"force":true}'
node "$CLI" fn task status task_123 -w myteam

# Toggle a deployed function as an AI Tool
node "$CLI" fn ai-tool digest -w myteam -a feedback --enable --description "Run daily digest"

# Scheduled & row-change triggers
node "$CLI" fn trigger list digest -w myteam -a feedback
node "$CLI" fn trigger create digest -w myteam -a feedback --kind schedule --interval-secs 3600
node "$CLI" fn trigger create digest -w myteam -a feedback --kind calendar --at 09:00
node "$CLI" fn trigger create digest -w myteam -a feedback --kind table_change --table items --events any
# node "$CLI" fn trigger delete digest trig_123 -w myteam -a feedback
```

See [function runtime and triggers](functions.md) and [release review, promotion and rollback](releases.md). Deployments without a release target can affect live users.

## `showcase`

[Listing, media and templates](showcases.md). Confirm visibility and price before publishing.

## `blog`

[Articles and media](blog.md). Use `--status draft` when preparing a new post for review.

## External Data Integrations (On-Demand)

For external databases, REST APIs, SaaS/ERP connectors, webhooks, edge agents, and AI-generated mappings (`integration presets|conn|task|preview|ai-mapping|agent`), see [integrations.md](integrations.md) (kept separate so it is only loaded when needed).
