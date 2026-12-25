---
name: atomhouse
version: 0.7.15
description: "Build a working web app on atomhouse, a self-hosted data platform: create an app, design tables, query them with DuckDB SQL, add JS functions and scheduled or row-change triggers, store objects, publish a static site, and scope rows and columns per user. Configure the built-in AI agent with a workspace model, built-in tools, AI-trigger functions, external MCP servers (static token or OAuth), and per-app tool allowlists. Use when the user mentions atomhouse, or asks for a website, backend, form app or admin panel *with accounts and a database*, an AI agent or MCP-backed app, or wants to create tables, query data, configure an agent or publish a page on this platform. Not for a static page with no data behind it."
triggers: ["atomhouse", "build a web app with accounts and a database", "create tables and query data", "build a form app or admin panel", "configure a built-in AI agent or MCP tools", "publish a static site"]
---

# atomhouse

> First time here? **Read [INSTALL.md](INSTALL.md) first** to connect your account.
> **Reference files:** links like `reference/cli.md` are relative to the directory containing this
> `SKILL.md` (not your project cwd). Resolve them against the installed skill directory; the full
> index is [reference/README.md](reference/README.md).

## 1. CLI vs App REST API (Do Not Mix Them)

| Task | What to use |
|---|---|
| **You (the Agent) building or operating** — create/update apps, design/alter tables, run SQL, upload objects, deploy JS functions & triggers, configure AI, publish sites, manage members & roles | **CLI**: `node <skill-dir>/scripts/atomhouse.mjs ...` (never `curl POST/PATCH/DELETE` to mutate config or data) |
| **Verifying runtime REST endpoints** — read-only smoke checks on `/api/v1/...` or `/s/...` | `curl` **GET only** (read-only verification) |
| **Code inside the app you generate** — frontend `fetch()` in HTML/JS, or external backend calling your app at runtime | **App REST API**: `/api/v1/workspaces/{ws}/apps/{app}/...` (see [reference/rest-api.md](reference/rest-api.md)) |

Never invoke `atomhouse.mjs` or embed your personal `atomhouse_sess_...` token inside generated app code.

## 2. Runtime Selection

1. Check `node -v`. If **Node 14+** is available (macOS / Linux / Windows), **always prefer**
   `node <skill-dir>/scripts/atomhouse.mjs`.
2. If `node` is missing or `< 14`, fall back to raw `curl` / native MCP via
   [reference/mcp-fallback.md](reference/mcp-fallback.md).

## 3. Connect & Scope Rules

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"
node "$CLI" whoami                                 # check active account (id, atom_id, email) & workspaces
node "$CLI" capabilities                           # list MCP tools supported by this server instance
node "$CLI" login --base-url https://atomhouse.cn  # non-blocking: prints code & bare link
node "$CLI" claim <USER-CODE> --wait               # same-IP claim (polls 6s up to 10m)
```

- **`-w / --workspace <slug>`**: **Optional everywhere** — defaults to your default workspace; pass `-w` to target another workspace.
- **`-a / --app <slug>`**: **Required for all in-app resources** (`app update/ai/access/role`, `table`, `sql`, `object`, `site`, `fn`, `release`, `showcase share/delete/media`, `integration`). Omitted for `login`, `claim`, `whoami`, `token`, `workspace *`, `app create`, `showcase list`, `showcase get --slug`, and `blog *`.
- Run `node "$CLI" capabilities` before relying on newer/optional tools (older self-hosted servers may not support every command; e.g. `app update` returns `unknown tool "update_app"` if unsupported).
- `whoami` and `workspace info` automatically check `skill_version` and upgrade the skill from the server if a newer version is available (disable via `ATOMHOUSE_NO_AUTO_UPGRADE=1` or `--no-upgrade`; or run `node "$CLI" upgrade [--check]` manually).
- Run `node "$CLI" <resource> --help` anytime to see `<required>` vs `[optional]` flags.

## 4. Platform Capabilities Map

| Domain | CLI Resource | What you can do |
|---|---|---|
| **Workspace** | `workspace` | Inspect account/apps/tables (`info`), cross-app read-only SQL (`query`), borrow/return throwaway test account (`test-account`) |
| **Apps** | `app` | Scaffold app + tables + seed rows (`create`), update name/description/requests_open (`update`), manage access requests & roles |
| **Data & SQL** | `table`, `sql` | List/describe/create/drop tables, read/insert/update/delete rows, run DuckDB SQL & `ALTER TABLE`, create saved SQL views (`table model`) |
| **Object Storage** | `object` | Store, read (`--out`), list, and delete private files per app (UTF-8 or binary base64) |
| **Functions & Triggers** | `fn` | Deploy, dry-run test, and invoke JS functions; expose functions as AI tools (`ai-tool`); schedule interval/daily/weekly/monthly or row-change triggers |
| **Built-in AI** | `app ai`, `fn ai-tool` | Read/update app AI provider/model, built-in tool allowlist, external MCP servers, step limit, and custom function AI tools |
| **Sites, Domains & HTTP** | `site`, `release` | Publish static sites, upload files, manage preview/live releases, bind custom domains (`domain`), allowlist browser `fetch` (`origins`), seal server-side API secrets (`connection`) |
| **Showcases** | `showcase` | Share published sites to the public `/showcases` gallery, upload screenshots/videos, browse or inspect showcases |
| **Blog** | `blog` | Publish technical articles (Markdown + images/videos) to `/blog`, upload media, browse or edit posts |
| **Data Integrations** | `integration` | Sync external DBs, REST APIs, SaaS/ERP, webhooks, or edge agents into tables (low-frequency — read [reference/integrations.md](reference/integrations.md) only when needed) |

## 5. Core CLI Workflows

### Path A — Inspect & Query Existing Data

```bash
node "$CLI" workspace info
node "$CLI" table list -a <app>
node "$CLI" table describe <table> -a <app>          # ALWAYS describe before writing SQL
node "$CLI" table read <table> -a <app> --limit 20 --count
node "$CLI" sql "SELECT count(*) FROM <table>" -a <app>
# Saved reusable view & cross-app read-only SQL:
node "$CLI" table model create active_users -a <app> --sql "SELECT id, name FROM users WHERE active = true"
node "$CLI" workspace query "SELECT count(*) FROM app_<slug>.<table>" [-w <ws>]
```

> **DuckDB rules:** do not guess column names; read [reference/data.md](reference/data.md) before
> writing date math, `SUM` aggregates (which return string `Hugeint`), or `GROUP BY`.

### Path B — Build, Secure & Publish a Full-Stack App

1. **Create or update the app** (scaffold tables & seed rows in one call via `--json` or `--data-file`; **app slug must be 1–16 lowercase `[a-z0-9]` with no hyphens**):
   ```bash
   node "$CLI" app create "My App" --slug myapp --description "Notes tracker" \
     --json '{"tables":[{"name":"notes","columns":[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"owner_id","type":"VARCHAR","nullable":false},{"name":"body","type":"VARCHAR","nullable":false}],"primary_key":["id"]}]}'
   # Update name, description, or access-request toggle later:
   node "$CLI" app update -a myapp --description "Updated notes tracker" --requests-open true
   ```
   *(Use `owner_id` / `{user_id}` rather than email for row policies. To alter an existing table, run `ALTER TABLE` via `sql` — never `table drop`.)*

2. **Manage tables, rows & private objects** (details in [reference/data.md](reference/data.md)):
   ```bash
   node "$CLI" table insert notes -a myapp --json '[{"owner_id":"u1","body":"Hello"}]'
   node "$CLI" table update notes -a myapp --json '[{"pk":{"id":1},"values":{"body":"Updated"}}]'
   node "$CLI" object put exports/report.txt --file ./report.txt -a myapp
   node "$CLI" object get exports/report.txt -a myapp --out ./downloaded.txt
   ```

   > **Binary files belong in object storage, not in table columns.** Upload images, audio,
   > video, PDFs and other attachments with `object put ... --file` and keep only the key plus
   > queryable metadata (content type, size, hash, …) in the row. Do not store base64 `VARCHAR`
   > or `BLOB` values (or a table of `data_b64` chunks) in DuckDB: they bloat the workspace and
   > make otherwise simple scans, counts and checksums slow and memory-hungry. See
   > [reference/data.md](reference/data.md) → "Binary files".

3. **Create roles & verify access** (before approving members — see [reference/access.md](reference/access.md)):
   **A new app has only the `admin` role. There is no default `member` role.** Create the app's real user roles now with `app role set` (for example `reader`, `editor`, or a domain role like `parent`) and give each the tables/rows/columns it needs. Assign people to those roles explicitly; do not assume `member` exists or create a catch-all member role unless the app really needs one.
   ```bash
   node "$CLI" app role list -a myapp
   node "$CLI" app role set reader -a myapp --description "Own rows only" \
     --json '{"tables":[{"table":"notes","can_read":true,"can_write":false,"read_filter":"owner_id = {user_id}"}]}'
   node "$CLI" app access list -a myapp --status pending
   node "$CLI" app access review <request-id> -a myapp --approve
   # Anonymous visitors need an app role named `guest` (unauthenticated visitors only).
   # Tables: read/insert by that role; /ai and /fn also need their own switches.
   node "$CLI" app role set guest -a myapp --guest-ai true --guest-functions true \
     --json '{"tables":[{"table":"notes","can_read":true,"can_write":false,"read_filter":"published = true"}]}'
   # Optional: borrow a throwaway workspace account to test sign-in & permissions.
   # IMPORTANT: after testing, you MUST revoke app roles, remove workspace membership, and return it:
   node "$CLI" workspace test-account borrow [-w <ws>]
   node "$CLI" app role revoke -a myapp --atom-id <test-atom-id>
   node "$CLI" workspace member remove --atom-id <test-atom-id> [-w <ws>]
   node "$CLI" workspace test-account return [-w <ws>]
   ```

4. **Publish static site & upload files** (advanced hosting in [reference/hosting-advanced.md](reference/hosting-advanced.md)):
   ```bash
   node "$CLI" site publish -a myapp --slug web --title "My App"
   node "$CLI" site upload index.html --file ./dist/index.html -a myapp
   node "$CLI" site status -a myapp
   ```
   **Post-publish verification checklist:** after `site status` reports zero errors, verify **both a read AND a write** (`POST`/`PATCH`/`DELETE`) using a real signed-in browser/session before handing off — read-only `200` checks do not catch CSRF token mismatches or write-policy bugs.

5. **Optional capabilities (read the linked doc only when needed; full CLI examples in [reference/cli.md](reference/cli.md))**:
   - **Serverless JS functions & triggers**: deploy/test/call JS endpoints (`fn deploy|test|call`) and schedule interval/daily/row-change triggers (`fn trigger create`) — details in [reference/functions.md](reference/functions.md).
   - **Built-in AI agent & AI tools**: select workspace provider/model, built-in tools & external MCP (`app ai get|set`), and expose app functions as AI tools (`fn ai-tool`) — details in [reference/ai.md](reference/ai.md).
   - **External HTTP, custom domains & release versioning**: allowlist browser `fetch` origins (`site origins set|clear`), seal server-side API secrets (`site connection set`), bind custom domains (`site domain add|verify`), and manage draft/live releases (`release create|promote|discard`) — details in [reference/hosting-advanced.md](reference/hosting-advanced.md).
   - **Public Showcases ("分享作品")**: share a published site to `/showcases` (`showcase share|media|list|get|delete`) — details in [reference/showcases.md](reference/showcases.md).
   - **Creator Blog ("创作博客")**: publish Markdown technical articles with images/videos to `/blog` (`blog create|update|delete|list|get|media add`) — details in [reference/blog.md](reference/blog.md).
   - **WeChat Mini Program (微信小程序)**: use AtomHouse as a native Mini Program backend (`wx.login()` → Bearer token, DevTools CLI, domain whitelist, no Site required) — details in [reference/wechat-miniprogram.md](reference/wechat-miniprogram.md).
   - **External Data Integrations ("集成", low-frequency)**: sync external DBs (Postgres/MySQL/SQL Server/Oracle/ClickHouse), REST APIs, SaaS/ERP, webhooks, or on-prem edge agents with visual/JS transforms and AI-generated mappings (`integration conn|task|preview|ai-mapping|agent`) — read [reference/integrations.md](reference/integrations.md) ONLY when needed.

## 6. Generated App REST API (Quick Rules)

> **Gate:** Read [reference/rest-api.md](reference/rest-api.md) before writing frontend or backend app code.

When writing frontend HTML/JS hosted on an AtomHouse Site:

- **Base path & auth**: call `/api/v1/workspaces/{ws}/apps/{app}/...` with `credentials: 'include'`. Every browser write (`POST`, `PATCH`, `DELETE`) **must** send `x-csrf-token` (read from the `*_csrf` cookie).
- **Use `GET` for filtered reads**: `GET /tables/{table}/rows?limit=50&order=id:desc&filter=status:eq:open` needs no CSRF header; reserve `POST /query` for complex SQL.
- **`rows` is a 2D positional array, NOT objects**: `GET /tables/{table}/rows`, `POST /query`, and `atomhouse.query()` all return `{ columns: [...], rows: [[v0, v1, ...], ...] }` where each column item is `{ name, type_name }` (or `{ name, type }`) — extract `typeof c === 'string' ? c : c.name` when mapping `row[i]` to objects.
- **Exact write & upload shapes**: `POST /tables/{table}/rows` takes `{"values":{...}}` or `{"rows":[...]}`; `PATCH` takes `{"pk":{...},"values":{...}}`; `DELETE` takes `{"pk":{...}}`; object uploads use `POST /objects?key=...` with multipart `FormData` (`file`).
- **Hosted AtomHouse Cloud**: do **not** build a password login/registration form in the page. Public-access sites needing user identity redirect to `https://<instance>/api/v1/site-auth?return=${encodeURIComponent(location.href)}`. Logout calls `POST /api/v1/auth/logout` (with `x-csrf-token`) + `location.reload()`.
- **No external CDNs**: CSP blocks external scripts/styles/fonts — bundle everything and upload via `site upload`.
- **External server-to-server callers**: mint an app-scoped credential (`atomhouse_app_...`) and pass `Authorization: Bearer ...` (never embed your personal `atomhouse_sess_...` token).

## 7. Reference Index (Read Strictly on Demand)

> **Do NOT preload all reference files.** A simple CRUD web app only needs this `SKILL.md` +
> [reference/rest-api.md](reference/rest-api.md). Load other docs only when the task requires them.

Resolve links against this `SKILL.md` directory (not your project cwd):

| Document | Read ONLY when |
|---|---|
| [reference/rest-api.md](reference/rest-api.md) | writing frontend `fetch()` or backend code inside a generated app (endpoints, CSRF helper, SSO, WebSocket, CSP) |
| [reference/cli.md](reference/cli.md) | looking up full CLI flags & examples not shown above |
| [reference/data.md](reference/data.md) | writing complex DuckDB SQL, date math, `Hugeint` sums, saved models, or CSV import/export |
| [reference/functions.md](reference/functions.md) | writing JS functions, scheduled/row triggers, `atomhouse.http`, or object storage |
| [reference/ai.md](reference/ai.md) | configuring built-in AI, `atomhouse.ai.chat`/`.agent`, or external MCP OAuth |
| [reference/access.md](reference/access.md) | designing multi-user app roles, row/column policies, invitations, or debugging 403s |
| [reference/hosting-advanced.md](reference/hosting-advanced.md) | using draft/live releases, external API connections, or custom domains |
| [reference/showcases.md](reference/showcases.md) | sharing a published site to `/showcases` or browsing the public showcase gallery |
| [reference/blog.md](reference/blog.md) | publishing, editing, or browsing technical articles in `/blog` |
| [reference/wechat-miniprogram.md](reference/wechat-miniprogram.md) | building a native WeChat Mini Program (`wx.login()`, DevTools CLI, domain whitelist, `wx.request` helper) |
| [reference/integrations.md](reference/integrations.md) | syncing external databases, REST APIs, SaaS/ERP, webhooks, or edge agents into AtomHouse tables (low-frequency — do NOT preload) |
| [reference/mcp-fallback.md](reference/mcp-fallback.md) | Node 14+ is unavailable and you must fall back to `curl` + `/api/v1/mcp` |
