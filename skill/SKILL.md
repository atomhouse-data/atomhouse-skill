---
name: atomhouse
version: 0.7.0
description: "Build a working web app on atomhouse, a self-hosted data platform: create an app, design tables, query them with DuckDB SQL, add JS functions and scheduled or row-change triggers, store objects, publish a static site, and scope rows and columns per user. Configure the built-in AI agent with a workspace model, built-in tools, AI-trigger functions, external MCP servers (static token or OAuth), and per-app tool allowlists. Use when the user mentions atomhouse, or asks for a website, backend, form app or admin panel *with accounts and a database*, an AI agent or MCP-backed app, or wants to create tables, query data, configure an agent or publish a page on this platform. Not for a static page with no data behind it."
triggers: ["atomhouse", "build a web app with accounts and a database", "create tables and query data", "build a form app or admin panel", "configure a built-in AI agent or MCP tools", "publish a static site"]
---

# atomhouse

> **Version check.** Pass the `version` from this file's frontmatter as `skill_version` on the
> first `bootstrap`. The response includes the current `skill_version`; a newer one adds
> `skill_update` with `optional: true` — a recommendation, never a refusal.

> First time here? **Read [INSTALL.md](INSTALL.md) first** — it is shorter than
> this file and gets you connected.

> **Reference files:** links such as `reference/functions.md` are relative to the directory
> containing this `SKILL.md`, not the workspace cwd. If your runtime injected only `SKILL.md`,
> read them from the installed skill directory by absolute path; the index is
> `reference/README.md`.

## Credential

Every call needs `Authorization: Bearer <token>`. Never send browser cookies or `x-csrf-token`
from an agent script. Probe what you already have first:

```bash
curl -s https://atomhouse.cn/api/v1/auth/me -H "Authorization: Bearer $ATOMHOUSE_TOKEN"
# 200 -> read user.email, user.id, user.actor_kind, is_admin; confirm with the person
# 401 -> no usable token (or expired); run the device flow below
```

If the probe hangs or returns non-JSON, check `https://atomhouse.cn/healthz` first.

**Storage:** use the OS keychain, credential manager, or agent vault when available. Only if none
exists and the person agrees, fall back to `~/.config/atomhouse/credentials/<account>.token`
(`chmod 600`) or `$ATOMHOUSE_TOKEN`. **One token per account** (it reaches every workspace that
account belongs to). Never store a token beside this document, in a repo, or in the conversation.

### If the probe answers 401 (Device flow)

> **Gate — never ask for a password, and never run `open_command` silently:** on a server,
> container, or headless session `open_command` opens nothing and the poll hangs until the code
> expires. Always print `verification_uri_complete` on its own line as a bare link **first**, plus
> `user_code` and the deadline, before trying `open_command` or polling. Do not drive Google OAuth
> (it ends in a browser cookie, not a token; see
> [reference/auth.md](reference/auth.md#other-sign-in-methods)).

```bash
# 1. ask for a device code
curl -s -X POST https://atomhouse.cn/api/v1/auth/device \
  -H 'content-type: application/json' \
  -d '{"client_name":"<your name>"}'
# -> device_code, user_code, verification_uri_complete, open_command, expires_in

# 2. Show verification_uri_complete on its own line as a bare link, plus user_code.

# 3. poll until approved (pending -> keep polling; expired/denied/consumed -> start over)
curl -s -X POST https://atomhouse.cn/api/v1/auth/device/token \
  -H 'content-type: application/json' \
  -d '{"device_code":"<device_code>","wait_seconds":25}'
# -> {"status":"approved","access_token":"atomhouse_sess_..."}
```

After approval, call `GET /auth/me` once on the new token and state `user.email` out loud — browser
approval signs in whichever account was active in that browser.

### Ending a token

Replacing a token file does not revoke the session. Call `POST /auth/logout` with the old bearer
token (`200` revoked, `401` already dead) **and** delete the token file.

## Getting the caller's identity and workspace

```
Endpoint: https://atomhouse.cn/api/v1/mcp
Header:   Authorization: Bearer <token>
```

- **Call `bootstrap` with no arguments first**, then pass `workspace` on every later tool call
  (omitting it falls back to the user's default workspace).
- **Never count "your apps" from an unscoped `bootstrap`:** without `workspace`, the app list is a
  union across workspaces and does not say which workspace each slug belongs to. Pass `workspace`
  per workspace to count.
- **`bootstrap` does not report whether an app is published:** call `site_status` per app to check
  what is live.

## Start here
**Version check.** Pass the `version` from this file's frontmatter as `skill_version` on the first `bootstrap`. The response includes the current `skill_version`; a newer one adds `skill_update` with `optional: true` — a recommendation, never a refusal.
**Before you build, check these five gates from `bootstrap`:**

1. **Workspace role:** `workspace.role` must be `owner` or `admin` to call `create_app`; a `member` gets `403` and must ask an admin or call `request_app_access`.
2. **Model configuration:** if the feature uses AI, `workspace.ai_configured` must be `true`; if `false`, **stop** before writing code (see [Before you build an AI feature](#before-you-build-an-ai-feature)).
3. **Existing slug:** check `bootstrap`'s app list for this workspace first; reuse an existing app slug instead of creating a duplicate.
4. **Publish vs data-only:** an "app" for a user includes a published site (`publish_site`); data analysis or a backend for an external frontend has no site to publish. Requires explicit user consent before publishing.
5. **Member scope:** if tables hold per-user rows, plan `set_app_role` for `member` in the same session that creates the app — the default `member` role can read and write **every** table.

Ask `tools/list` whenever you need exact MCP parameter names rather than guessing.

**High-cost mistakes to check before you finish:**
- `member` sees every table until you narrow it; do that in the same session that creates the app.
- The owner column must be `me.user.id` — not `me.id` (which writes `undefined`), not the email, not the atom id.
- Never put `machine_credential` in a page; a page uses the visitor's cookie.
- Use relative `/api/v1/...` calls and send `x-csrf-token` on every non-GET request.
- A signed-in visitor with no App Role gets `capability: null`, not `403`; show the ask-for-access state.
- External CSS/JS is blocked by CSP; upload assets instead.
- Publishing needs consent; `publish_site` makes the page public.
- `atomhouse.ai` only runs in a task, and `/ai` has no JSON mode.
- A page can `fetch()` only same-origin and allowlisted origins. External calls need
  `set_site_connect_origins` (public, no-auth) or a site connection behind a function
  (`atomhouse.http`, keeps the key off the page).
- A custom domain is not live when `add_site_domain` returns: it needs the TXT record, then
  `verify_site_domain`, then — on a node with review on — an operator's approval.
- App-scoped `query` cannot join two apps; use separate queries, or `query_workspace` as an owner/admin.
- Workspace model connections are human-only in **Workspace settings → AI**; an app can choose an existing connection/model with `set_app_ai_config` over MCP.
- `create_app`/`create_table` `default` is raw SQL: quote string literals (`"'idea'"`), use a full `CAST(...)` for dates, or omit it and seed the value. Use `"unique": true` on a column or `"unique_keys": [["col1", "col2"]]` on the table to prevent duplicates.
See [reference/pitfalls.md](reference/pitfalls.md) for the full incident list.

### Path A — Analysing data that is already here

Pure MCP, no new app and no page:
`bootstrap` → `describe_table` → `query` (or `read_rows`). Save a repeated query as a view with `create_model`.

### Path B — Building an app (7 steps, with gates at the step that needs them)

1. **`bootstrap`** — call with no arguments, then pass `workspace` on every later tool.
2. **`create_app`** — creates the schema, all tables, primary keys, and seed rows in one call, and puts you in the app's `admin` role.
   > **Gate — never mint `machine_credential` for a browser page:** `machine_credential` is a permanent key that bypasses all row filters (`{user_id}`). Commit it into HTML and every visitor owns the whole database. Add `machine_credential` **only** when a scheduled/row trigger or external backend server needs it; browser pages use the visitor's cookie over REST (see [reference/access.md](reference/access.md#the-apps-own-identity)).
3. **Lock down `member` (`set_app_role`)** — narrow `member` in the **same session** that creates the app, before anyone is approved:
   > **Gate — default `member` sees every row:** approving an access request puts the visitor into `member`, which defaults to full read/write on every table. Narrow it immediately (`admin` is fixed and cannot be narrowed):
   ```json
   {"app": "library", "name": "member", "tables": [
     {"table": "books", "can_read": true, "can_write": false},
     {"table": "loans", "can_read": true, "can_write": true, "read_filter": "owner_id = {user_id}"}
   ]}
   ```
4. **Stamp per-user rows with `me.user.id`** — use a user id column (`owner_id`), never an email address (emails can change; user ids do not).
   > **Gate — `/auth/me` nests the id under `user`, and nothing writes `owner_id` automatically:** reading `me.id` writes `undefined` (`NULL`), making the row invisible to everyone including its creator. In the frontend, read `me.user.id`; in the role filter, write the literal placeholder `owner_id = {user_id}`:
   ```js
   const me = await api('/auth/me')       // -> { user: { id, email }, default_workspace }
   const myId = me.user.id                // NOT me.id
   await api('/tables/loans/rows', {
     method: 'POST',
     body: JSON.stringify({ values: { owner_id: myId, amount: 5 } }),
   })
   ```
5. **Write the frontend (plain HTML/JS calling REST)** — fetch `GET https://atomhouse.cn/api/v1/workspaces/{ws}/apps/{app}/rest.md` first for the app's exact endpoints and CSRF helper, and read [reference/publishing.md](reference/publishing.md). When updating a live app without disturbing visitors, use `create_release` → `"release": "draft"` on `upload_site_file` / `deploy_function` → preview via `?__preview=draft` → `promote_release` ([preview releases](reference/publishing.md#preview-releases--rollback)).
   > **Gate — three silent frontend failures (no `4xx` in console until a user hits them):**
   > - **White screen for signed-in users without an app role:** every new workspace member has `capability: null` until granted a role. Call `GET /api/v1/workspaces/{ws}/apps/{app}/access` **first**; it returns HTTP `200` with `capability: null` (not `403`), so `if (!r.ok)` misses it.
   > - **Reads work, writes return `403`:** calling an absolute `https://…/api/v1/…` drops the session cookie across origins. Always call `/api/v1/…` as a relative path with `credentials: 'include'` and the `x-csrf-token` header on writes.
   > - **Unstyled page (CSP block):** external CDNs (`unpkg`, `jsdelivr`, Google Fonts) are blocked by CSP. Upload libraries/styles with `upload_site_file` and reference them relatively.
   > - **Sign-in & logout on a published site:** on hosted AtomHouse Cloud, the platform gate signs visitors in — never build a password form or call `/auth/login` in the page. For public anonymous sites that need an identity, redirect top-level to `https://atomhouse.cn/api/v1/site-auth?return=<encodeURIComponent(location.href)>`. Always implement logout with `POST /api/v1/auth/logout` (with CSRF header) followed by `location.reload()`.

   ```js
   const r = await fetch(`/api/v1/workspaces/${ws}/apps/${app}/access`, { credentials: 'include' })
   if (r.status === 401) return showSignIn()          // no session
   const access = await r.json()                      // 200 even with no access
   if (!access.capability) return showAskForAccess(access.error)
   renderApp(access)                                  // read / write / ddl
   ```
6. **Confirm consent before publishing** — "publish", "go live", or "give me the link" is explicit consent; "build an app" alone is not. Ask first if consent was not explicit.
7. **Publish and verify (`publish_site` → `upload_site_file` → `site_status`)**:
   > **Gate — check `site_status` before handing over the link:** inspect `checks` (`missing_files` and `invalid_api_calls`) and fix any broken asset or API path before replying. End your reply with the published URL **on its own line as a bare link**, with nothing written after it:
   ```
   https://your-instance/site/<workspace>/<site>/
   ```

## How you get an app

`bootstrap` reports your role in this workspace. With `owner` or `admin`, you create the app yourself, and one MCP call builds everything (`create_app`). Seed rows may include explicit `id` values; the platform advances the sequence past seeded ids automatically.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
  "name": "create_app",
  "arguments": {
    "workspace": "<from bootstrap>",
    "slug": "myapp",
    "name": "My App",
    "description": "what it stores",
    "tables": [{
      "name": "items",
      "columns": [
        {"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},
        {"name":"title","type":"VARCHAR","nullable":false},
        {"name":"created_on","type":"DATE","default":"CAST(strftime(now(), '%Y-%m-%d') AS DATE)"}
      ],
      "primary_key": ["id"],
      "rows": []
    }]
  }
}}
```

**If your role is `member`**, ask an admin to create the app or request access to an existing one:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
  "name": "request_app_access",
  "arguments": {"workspace": "<from bootstrap>", "app": "existing-app",
                "capability": "read", "reason": "why you need it"}
}}
```

**Changing a table that already has data:** run `ALTER TABLE` through `query` (`ALTER TABLE notes ADD COLUMN archived BOOLEAN DEFAULT false;`). Never use `drop_table` to alter a schema — it deletes the data. `information_schema` is not exposed; use `list_tables` and `describe_table`.

## Working with data — over MCP

MCP is for you; REST is for the browser page (except CSV bulk import/export, which is REST-only; see [reference/data.md](reference/data.md#csv-bulk-load-and-what-it-will-not-do) and [Sizes and limits](reference/data.md#sizes-and-limits)).

| Tool | Does |
|---|---|
| `list_tables` / `describe_table` | list tables/views; inspect columns, types, nullability, primary key |
| `query` | DuckDB SQL, scoped to one app (plus DDL for app `admin`) |
| `read_rows` | paged rows with structured `filters` and `sort` arrays |
| `insert_rows` / `update_rows` / `delete_rows` | write rows (`update_rows` and `delete_rows` match by primary key) |

> **Gate — always call `describe_table` before writing SQL:** do not guess column names and do not run `SELECT *` to discover a schema. DuckDB is not Postgres: read [Dates](reference/data.md#dates) and [SQL](reference/data.md#sql) before writing date math, `SUM` aggregates (which return string `Hugeint`), or `GROUP BY`.

## Cross-app data

MCP `query` and `create_model` are bound to a single app's schema (`app_<slug>`). Referencing `FROM app_other.table` fails with `there is no schema`. To combine data across apps, query each app separately and merge in your code.

A workspace owner/admin can instead call the read-only MCP tool `query_workspace` (`{"sql": "..."}`) to query every app in the workspace in one statement. It is not available to members or app credentials. The separate REST endpoint `POST /api/v1/workspaces/{ws}/query` applies its own per-app checks and role policies; do not assume it has the same owner/admin-only rule.

## Managing the workspace

| Workspace role | Capabilities |
|---|---|
| `owner` / `admin` | Create apps, manage members, roles, and access requests (`assign_app_role`, `list_app_roles`, `set_app_role`, `list_access_requests`, `review_access_request`). |
| `member` | Use apps where granted an App Role; cannot create apps or manage roles (`403`). |
| `disabled` | Shut out; every call returns `403`. |

- **Inviting someone to the workspace:** call `POST /api/v1/workspaces/{ws}/invitations` with `{"email": "…", "role": "member"}`, `{"phone": "…"}`, `{"user_id": "…"}`, or `{"role": "member"}` (no recipient creates a single-use 8-character code). Optionally include `"app": {"app": "notes", "role": "reader"}` to grant an app role at the same time.
  > **Gate — nothing sends email:** if `token` in the invitation response is non-empty, it is the **only** copy of that single-use code. Print the code on its own line in your reply and state that it works once (see [reference/access.md](reference/access.md#adding-somebody-to-the-workspace)).
- **Borrowing a test account (`test_account`):** to test sign-in or multi-user row filters, borrow a 30-minute account with `test_account`, remove any memberships/rows it created when done, and release it with `return_test_account` (see [reference/access.md](reference/access.md#testing-with-a-borrowed-account-test_account)).

## Functions: what they are for

**Ask one question before writing a function: does this need to happen while nobody is looking** (on a schedule, at a set time, on a row insert/update, calling an authenticated external HTTPS API, or a secret rule hidden from the browser)?
- **Yes** → write a JS function (`deploy_function`) and attach a trigger (`create_trigger`) or proxy an external API through `atomhouse.http.request(connection, opts)` against a site-scoped connection (`set_site_connection`).
- **No** → call REST directly from the page.

A normal function request has a **2-second default (5-second max)** timeout and cannot call `atomhouse.ai`. Work that calls a model or runs up to 5 minutes must run as a task (`POST …/fn/{name}/tasks`). A function is either **API** or **AI trigger** (`ai_tool: true`); only AI-trigger functions appear in the app AI configuration and as app tools. Full API and trigger shapes: [reference/functions.md](reference/functions.md).

## Before you build an AI feature

> **Gate — check `workspace.ai_configured` in `bootstrap` before writing any AI page or function:**
> 1. If `workspace.ai_configured` is `false`, **stop immediately**. Tell the person to open **Workspace settings → AI** (`工作区设置 → AI`), click **`「添加大模型」`** / **Add a model**, and configure a provider and model. This is human-only; there is no MCP tool for workspace connections. The app's AI tab selects from that list.
> 2. **Never swallow `503` from `/ai` into an empty list:** `503` means no model connection is configured; always surface `error.message` from the response body to the user.
> 3. **Never pass `max_tokens: 1` to a reasoning model:** reasoning consumes the token budget before emitting text, returning an empty reply. Give it a real token budget.
> 4. **Set `readonly: true` on read-only agents:** `atomhouse.ai.agent` runs with the caller's permissions; use `readonly: true` so prompt injection in table data cannot trigger writes.

## AI configuration: workspace vs app

Workspace connections are human-only in **Workspace settings → AI**; no MCP tool can add, edit, test or read a key. An app admin can select an existing provider/model and built-in tools with `get_app_ai_config` / `set_app_ai_config` over MCP. The getter returns `available_providers` (names and models only). App AI usage is app-scoped. External MCP servers may use a static bearer token or app-scoped OAuth 2.1; OAuth connect/reconnect/clear is a browser action in the app AI tab, and its tokens are never returned; the node that owns the workspace refreshes them periodically. The app AI form also accepts manual authorization/token URLs, client ID/secret, scope and auth method for providers without dynamic registration; `set_app_ai_config` can record those fields (authorization_endpoint, token_endpoint, client_id, client_secret, scope, resource, token_auth_method), but consent itself must be completed by the person in the browser. A 401 means OAuth authorization or a valid token is required, not a generic outage. External tool names share the `builtin_tools` allowlist. Full fields and omission rules: [reference/functions.md](reference/functions.md#calling-a-model).

**Where it runs:** a waiting page uses `POST /workspaces/{ws}/apps/{app}/ai` (app-selected model, text + usage, no JSON mode); writes, triggers and batches use `atomhouse.ai.chat` or `.agent` inside a function **task** ([reference/functions.md#calling-a-model](reference/functions.md#calling-a-model)).

## Known errors and next steps

| Error or code | What it really means | Next step |
|---|---|---|
| `member cannot perform manage_apps` | Caller is workspace `member`, not `owner`/`admin`. | Switch to an owned workspace or ask an admin to create the app. |
| `there is no schema` | App-scoped `query` referenced another app's schema or used slug instead of `app_<slug>`. | Query one app at a time and merge in code. |
| `503` with model connection message | `workspace.ai_configured` is `false`. | Stop and ask the user to configure a model in **Workspace settings → AI** (`工作区设置 → AI`). Provider keys are human-only; an app admin can select a model with `set_app_ai_config` over MCP. |
| `413` / `limit_exceeded` | Upload, row capacity, or payload exceeded limits. | Split uploads/batches; see [Sizes and limits](reference/data.md#sizes-and-limits). |
| `504` / `timeout` | Workspace connection is busy or SQL exceeded 15s. | Retry after a short pause or aggregate/narrow the query. |
| `missing x-csrf-token header` | Non-GET browser request omitted the CSRF cookie value. | Read `atomhouse_csrf__<app>` first, then fall back to `atomhouse_csrf`, from `document.cookie`; send it as `x-csrf-token`. |
| `forbidden` on an app tool | Caller has no App Role in that app (or `admin` role predates a table). | Call `request_app_access` (or repair `admin` via `set_app_role` + `assign_app_role`). |

**Not provided by this platform:** durable multi-step workflow queues, general background job queues, outbound email delivery, or outbound webhooks.

## Every tool, in one list

Deleting an app, model, role, or site is REST-only — see [Cleaning up](reference/access.md#cleaning-up). Run `tools/list` on `https://atomhouse.cn/api/v1/mcp` for exact schemas.

| Tool | Does |
|---|---|
| `bootstrap` | **start here** — your role, workspaces, apps, and table counts |
| `create_app` | create an app, its tables, seed rows, and optional `machine_credential` |
| `create_table` / `drop_table` | create or drop tables (`ALTER TABLE` runs through `query`) |
| `list_tables` / `describe_table` | list tables and inspect column definitions |
| `create_model` / `list_models` | save a `SELECT` as a read-only view and list views |
| `read_rows` / `query` | paged filtered reads or DuckDB SQL, scoped to one app |
| `query_workspace` | read-only SQL across every app; workspace owner/admin only |
| `insert_rows` / `update_rows` / `delete_rows` | insert, update by PK, or delete by PK |
| `deploy_function` / `test_function` / `list_functions` | deploy and test server-side JS functions |
| `get_app_ai_config` / `set_app_ai_config` | read or change this app's model selection, built-in tools, external MCP and step limit; workspace connections remain human-only |
| `create_trigger` / `list_triggers` / `delete_trigger` | run a function on a schedule (every N seconds, or at a time of day), on a row change, or not at all |
| `assign_app_role` / `list_app_roles` / `set_app_role` | assign roles and configure table/row/column policies (`owner_id = {user_id}`) |
| `put_object` / `get_object` / `list_objects` / `delete_object` | private object storage per app |
| `publish_site` / `upload_site_file` / `site_status` / `unpublish_site` | publish static frontend files and verify asset/API checks |
| `add_site_domain` / `list_site_domains` / `verify_site_domain` / `delete_site_domain` | bind the customer's own domain to a site: add it, check the TXT proof it asks for, remove it |
| `set_site_connection` / `list_site_connections` / `delete_site_connection` | a named outbound HTTP API a site's functions may call; the secret is write-only |
| `set_site_connect_origins` | the exact `https` origins this site's pages may `fetch()` (CSP `connect-src`) |
| `request_app_access` / `list_access_requests` / `review_access_request` | request or approve/reject app access |
| `test_account` / `return_test_account` | borrow and release a 30-minute test user |

## Where the rest is

The paths below are relative to this `SKILL.md`; the index is [reference/README.md](reference/README.md).

| Document | Read it when |
|---|---|
| [reference/data.md](reference/data.md) | writing DuckDB SQL, dates, `GROUP BY`, saved models, CSV import/export, or checking [Sizes and limits](reference/data.md#sizes-and-limits) |
| [reference/functions.md](reference/functions.md) | building server functions, cron/row triggers, object storage, [calling a model](reference/functions.md#calling-a-model), or [calling the customer's API](reference/functions.md#calling-the-customers-api-atomhousehttp) |
| [reference/publishing.md](reference/publishing.md) | publishing a site, [custom domains](reference/publishing.md#custom-domains), [calling an external API or `fetch()`](reference/publishing.md#external-apis--fetch-from-a-site), CSP rules, CSRF writes, Hosted SSO, or WebSocket `realtime` |
| [reference/access.md](reference/access.md) | `machine_credential`, row/column filters, invitations, `auto_join`, `test_account`, [Cleaning up](reference/access.md#cleaning-up), or verifying work |
| [reference/pitfalls.md](reference/pitfalls.md) | a result looked successful but was wrong; read this before calling an app done |
| [reference/auth.md](reference/auth.md) | device flow, password/Google options, or published-site sign-in/logout |
