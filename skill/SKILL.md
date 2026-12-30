---
name: atomhouse
version: 0.12.1
description: "Build and launch hosted full-stack web apps, iOS and Android apps, smart devices with Web pairing, mini programs, forms, and admin panels on AtomHouse with isolated databases, role-based access, JS functions & scheduled triggers, object storage, and built-in AI/MCP. Use when the user mentions AtomHouse or wants to build and deploy an online app with accounts and a database. Not for local-only codebases or static pages with no backend."
triggers: ["atomhouse", "atomhouse app", "atomhouse site", "atomhouse integration", "AtomHouse IoT", "智能设备扫码绑定", "build and host a web app with accounts and database", "带账号和数据库的网站", "做一个可以直接上线的表单或管理后台", "给应用加 AI 助手"]
---

# atomhouse

> First time here or signed out? **Read [INSTALL.md](INSTALL.md)** and run `node "<skill-dir>/scripts/atomhouse.mjs" connect --base-url https://atomhouse.cn`.
> **Auth red line:** after `connect`/`login` prints an auth link, send it as your final visible reply and end the turn — never poll or hide the link before the user replies.
> Links like `reference/cli.md` resolve relative to this `SKILL.md` directory (not your project cwd).

## 1. CLI vs App REST API (Do Not Mix Them)

| Task | What to use |
|---|---|
| **You (the Agent) building or operating** — apps, tables, SQL, objects, JS functions & triggers, AI config, sites, roles, integrations | **CLI**: `node <skill-dir>/scripts/atomhouse.mjs ...` (never `curl POST/PATCH/DELETE` to mutate config or data) |
| **Verifying runtime REST endpoints** — read-only smoke checks on `/api/v1/...` or `/s/...` | `curl` **GET only** |
| **Code inside the app you generate** — frontend `fetch()` or external backend calling your app at runtime | **App REST API**: `/api/v1/workspaces/{ws}/apps/{app}/...` (see [reference/rest-api.md](reference/rest-api.md)) |

Never invoke `atomhouse.mjs` or embed your personal `atomhouse_sess_...` token inside generated app code.

## 2. Connect & Scope Rules

If `node` is missing or `< 14`, switch to [reference/mcp-fallback.md](reference/mcp-fallback.md).

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"
node "$CLI" connect --base-url https://atomhouse.cn  # idempotent: summary if signed in, auth link if not
node "$CLI" claim <USER-CODE>                        # next turn only, after user confirms
node "$CLI" doctor --base-url https://atomhouse.cn   # self-check Node, skill version, health, and auth
node "$CLI" capabilities                             # list MCP tools supported by this server
node "$CLI" logout                                   # revoke current session and clear local token
```

- **`-w / --workspace <slug>`**: Optional everywhere — defaults to your default workspace.
- **`-a / --app <slug>`**: Required for in-app resources (`app update/ai/access/role`, `table`, `sql`, `object`, `site`, `fn`, `release`, `showcase share/delete/media`, `integration`). Omitted for auth commands, `workspace *`, `app create`, `showcase list/get --slug`, and `blog *`.
- `whoami`, `workspace info`, and `connect` return compact summaries by default; pass `--full` (or `-a <app>`) to expand apps and tables.
- Auto-upgrade checks `skill_version` during `connect`/`whoami`/`workspace info` (disable with `ATOMHOUSE_NO_AUTO_UPGRADE=1` or `--no-upgrade`; run `node "$CLI" upgrade [--check]` manually).
- Run `node "$CLI" <resource> --help` anytime for exact `<required>` vs `[optional]` flags.

### Choose the edit target before changing an existing app

Follow the user's chosen target. Otherwise decide by impact, even for a one-line edit. Inspect the current implementation and run `release list -a APP` before changing a deployed app. Read-only inspection and normal business record operations do not need a version.

- **Low risk → edit live directly.** For isolated copy, styling, layout or a narrow fix with unchanged access, data and contracts, save only the affected files or function and verify the result. Do not create a release, republish the site or upload an entire build for a one-file fix.
- **High risk → stage automatically.** For schema changes, coordinated UI/function changes, critical logic (payments, orders, stock), AI tool access, or uncertain production impact, use the [draft workflow](reference/hosting-advanced.md) before writing. Test with synthetic rows, show the preview and review, then wait for approval for that exact version before promotion. Never silently fall back to live.
- **Existing draft:** continue it only for the same task. Never discard or promote unrelated work. If live edits could be overwritten, flag the conflict and resolve the intended target first.
- **Live-only settings:** roles, triggers, integrations, site access, credentials and external services are outside the draft. Explain their impact and get separate authorization for changes. Never change live tables just to clear a blocker.

Draft data and copied samples are discarded on publish or discard. They never merge into live data. Review changes and dependencies before a rollback too.

## 3. Capabilities, CLI & On-Demand Reference

> **Do NOT preload all reference files.** A simple CRUD web app only needs this `SKILL.md` + [reference/rest-api.md](reference/rest-api.md). Load other docs strictly on demand.

| Domain | CLI Resource | Key Operations | Read Reference ONLY When |
|---|---|---|---|
| **Workspace** | `workspace` | `info [--full]`, cross-app `query`, `test-account borrow\|return`, `member add\|remove` | — |
| **Apps & Access** | `app` | `create`, `platforms`, `update`, `access request\|list\|review`, `role list\|set\|assign\|revoke\|delete` | [reference/access.md](reference/access.md) (roles, RLS/column policies, 403s) |
| **Data, SQL & Objects** | `table`, `sql`, `object` | `list`, `describe`, `create`, `read`, `insert`, `update`, `delete`, `model`, `object put\|get\|acl` | [reference/data.md](reference/data.md) (date math, `Hugeint` sums, CSV, binary rules) |
| **Functions & Triggers** | `fn` | `deploy`, `test`, `call`, `task start\|status`, `trigger create\|list\|delete` | [reference/functions.md](reference/functions.md) (JS runtime, schedules, `atomhouse.http`) |
| **Built-in AI** | `app ai`, `fn ai-tool` | `app ai get\|set` (provider/model/tools/MCP), expose functions as AI tools | [reference/ai.md](reference/ai.md) (`atomhouse.ai`, external MCP OAuth) |
| **Sites, Domains & Releases** | `site`, `release` | `publish`, `upload --dir`, `download --all`, `status`, `origins`, `connection`, `domain`, `release` | [reference/hosting-advanced.md](reference/hosting-advanced.md) (releases, secrets, custom domains) |
| **Showcases ("分享作品")** | `showcase` | `share`, `media add\|delete`, `list`, `get`, `delete` | [reference/showcases.md](reference/showcases.md) (publishing to `/showcases`) |
| **Creator Blog ("创作博客")** | `blog` | `create`, `update`, `delete`, `list`, `get`, `media add` | [reference/blog.md](reference/blog.md) (articles on `/blog`) |
| **Smart devices / IoT / ESP32 / Raspberry Pi** | `app iot` | Web pairing, Ed25519 device identity and state over HTTPS/WSS | [reference/smart-devices.md](reference/smart-devices.md) before generating firmware |
| **iOS / Android / Flutter / React Native** | `app oauth` | Configure allowed callbacks, browser PKCE, app-scoped REST and WebSocket | [reference/mobile-app.md](reference/mobile-app.md) before building native login |
| **WeChat Mini Program** | — | Native `wx.login()` → Bearer token backend (no Site required) | [reference/wechat-miniprogram.md](reference/wechat-miniprogram.md) |
| **Data Integrations ("集成")** | `integration` | Sync DBs, REST APIs, SaaS/ERP, webhooks, edge agents (low-frequency) | [reference/integrations.md](reference/integrations.md) (do NOT preload) |
| **Full CLI Flags** | — | Complete flags & examples for all commands | [reference/cli.md](reference/cli.md) |
| **App Runtime REST API** | — | Frontend `fetch()` / backend runtime calls inside generated apps | [reference/rest-api.md](reference/rest-api.md) |
| **No-Node Fallback** | — | Remote MCP or `curl` JSON-RPC when Node 14+ is unavailable | [reference/mcp-fallback.md](reference/mcp-fallback.md) |
| **Troubleshooting** | `doctor` | Common 401/403/CSRF/claim/origin issues & fixes | [reference/troubleshooting.md](reference/troubleshooting.md) |

## 4. Core CLI Workflows

### One app across Web, WeChat, iOS and Android

Use one workspace and one AtomHouse app for a product that shares data. Inspect the existing project and run `node "$CLI" workspace info --full` and `node "$CLI" app platforms -w WS -a APP` before adding a platform. Reuse the same app slug, tables, objects, functions and roles. Create the backend once for a new product. An unavailable platform entry means its configuration could not be read. Keep the existing app.

Publish Web sites under this app. Configure [WeChat](reference/wechat-miniprogram.md) on it and enable [iOS and Android sign-in](reference/mobile-app.md) with `app oauth get` and `app oauth set` using the same -w and -a. Preserve all existing callbacks when adding a new one. Prefer the exact `hosted_redirect_uri` returned by the instance when available. Supply the signed app identities in hosted and keep both platforms when updating it. Custom domains require DNS verification. Users sign in separately on each platform. Use the same AtomHouse identity for private rows and offer WeChat binding before the first write. Avoid duplicate tables and cross-platform sync jobs.

For hardware, open the device’s pairing QR in a browser and let the user confirm it. Use the dedicated IoT API. Keep Agent login, app credentials and user tokens off the device. The [Python lamp example](scripts/smart-device.py) runs locally.

For native sign-in, use a system browser with PKCE. Use ASWebAuthenticationSession with an HTTPS callback on supported iOS versions or Safari with Universal Links, and Android Custom Tabs with verified App Links. Avoid embedded WebViews. Implement [return to the app](reference/mobile-app.md#return-to-the-app) for both hosted and custom callbacks. Verify the handoff on a signed device build before claiming it works. Keep API and WebSocket traffic on the AtomHouse API host.

### Path A — Inspect & Query Existing Data

```bash
node "$CLI" workspace info --full
node "$CLI" table list -a <app>
node "$CLI" table describe <table> -a <app>          # ALWAYS describe before writing SQL
node "$CLI" table read <table> -a <app> --limit 20 --count
node "$CLI" sql "SELECT count(*) FROM <table>" -a <app>
node "$CLI" table model create active_users -a <app> --sql "SELECT id, name FROM users WHERE active = true"
node "$CLI" workspace query "SELECT count(*) FROM app_<slug>.<table>" [-w <ws>]
```

### Path B — Build, Secure & Publish a Full-Stack App

The commands below illustrate initial setup. For an existing app apply the risk rules above and skip unrelated provisioning, role changes and sample writes. Draft operations must include the exact `--release ID` where supported.

1. **Reuse the existing app or create it once** (**slug: 1–16 lowercase `[a-z0-9]`, no hyphens**):
   ```bash
   node "$CLI" app create "My App" --slug myapp --description "Notes tracker" \
     --json '{"tables":[{"name":"notes","columns":[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"owner_id","type":"VARCHAR","nullable":false},{"name":"body","type":"VARCHAR","nullable":false}],"primary_key":["id"]}]}'
   ```
   *(Use `owner_id` / `{user_id}` rather than email for row policies. Alter tables with `ALTER TABLE` via `sql` — never `table drop`.)*

2. **Manage rows & private objects**:
   ```bash
   node "$CLI" table insert notes -a myapp --json '[{"owner_id":"u1","body":"Hello"}]'
   node "$CLI" table update notes -a myapp --json '[{"pk":{"id":1},"values":{"body":"Updated"}}]'
   node "$CLI" object put exports/report.txt --file ./report.txt -a myapp
   ```
   > **Store binary files in object storage, not DuckDB columns.** Upload images/audio/video/PDFs with `object put ... --file` and store only the key + metadata in table rows (no base64/BLOB chunks).

3. **Create at least one non-admin role & verify access** (see [reference/access.md](reference/access.md)):
   A new app only has the built-in `admin` role (no default `member` role). **Always create at least one non-admin user-facing role** tailored to the app (e.g. `user`, `member`, `staff`, `editor`, `reader`) with table permissions, row filters, and a localized `--label`, so normal users can be invited, assigned, or auto-approved without giving them `admin`:
   ```bash
   node "$CLI" app role set user -a myapp --label '{"zh":"普通用户","en":"User"}' --description "Own rows only" \
     --json '{"tables":[{"table":"notes","can_read":true,"can_write":true,"read_filter":"owner_id = {user_id}","write_filter":"owner_id = {user_id}"}]}'
   node "$CLI" app access review <request-id> -a myapp --approve
   ```
   > **Private by default; public sites need explicit visitor access.** Keep internal/personal sites private (login-required) by default. When an app genuinely needs public access (e.g. public portal, showcase, public form), you may request public site access — once public, explicitly handle visitor access so the app doesn't fail with `401`:
   > - **Guest read/write**: create a `guest` role with minimal table permissions (e.g. public read or insert-only form submit); keep `--guest-ai` and `--guest-functions` **off** unless needed.
   > - **In-app sign-in**: add a sign-in button redirecting to `https://<instance>/api/v1/site-auth?return=${encodeURIComponent(location.href)}` (check `/api/v1/auth/me` for current session). Can be combined with `guest` (details in [reference/access.md](reference/access.md)).
   If you borrow a test account (`workspace test-account borrow`), **always** revoke its app role, remove workspace membership, and return it (`workspace test-account return`) when done.

4. **Publish static site & upload files**:
   ```bash
   node "$CLI" site publish -a myapp --slug web --title "My App"
   node "$CLI" site upload --dir ./dist -a myapp
   node "$CLI" site status -a myapp
   ```
   **Post-publish check:** verify the changed path in a signed-in session. Test writes with synthetic data in a draft or an explicitly authorized test environment. Do not create live records to verify cosmetic changes.
   **After publishing the site (handoff reply — keep it short, in the user's language):** share the live app URL and created role(s), then briefly note what they can do next:
   - **Share the app link**: send the URL directly; for an open app, enable sign-in auto-approval in Console → Site so signed-in visitors can use it right away.
   - **Showcase & blog**: share to the Showcase gallery (supports cloneable/paid templates) or publish a creator blog post.
   - **Expand to more platforms**: reuse the same app & data for a WeChat Mini Program, iOS/Android app, or smart device.
   - **Iterate & analyze data**: come back anytime to add features, run SQL / cross-app data analysis, or connect external data & scheduled jobs.

## 5. Generated App REST API (Quick Rules)

> **Gate:** Read [reference/rest-api.md](reference/rest-api.md) before writing frontend or backend app code.

- **Base path & CSRF**: call `/api/v1/workspaces/{ws}/apps/{app}/...` with `credentials: 'include'`. Every browser write (`POST`, `PATCH`, `DELETE`) **must** send `x-csrf-token` (from the `*_csrf` cookie).
- **Use `GET` for filtered reads**: `GET /tables/{table}/rows?limit=50&order=id:desc&filter=status:eq:open` needs no CSRF header; reserve `POST /query` for complex SQL.
- **`rows` is a 2D positional array, NOT objects**: responses return `{ columns: [...], rows: [[v0, v1, ...], ...] }` — map column names via `typeof c === 'string' ? c : c.name`.
- **Write & upload shapes**: `POST /tables/{table}/rows` takes `{"values":{...}}` or `{"rows":[...]}`; `PATCH` takes `{"pk":{...},"values":{...}}`; `DELETE` takes `{"pk":{...}}`; object uploads use `POST /objects?key=...` with multipart `FormData` (`file`).
- **Hosted AtomHouse Cloud**: do **not** build password login forms. Redirect public-access sites to `https://<instance>/api/v1/site-auth?return=${encodeURIComponent(location.href)}`; logout calls `POST /api/v1/auth/logout` (with `x-csrf-token`) + `location.reload()`.
- **No external CDNs**: CSP blocks external scripts/styles/fonts — bundle everything and upload via `site upload`.
- **Server-to-server callers**: mint an app credential (`atomhouse_app_...`) and pass `Authorization: Bearer ...` (never embed `atomhouse_sess_...`).
