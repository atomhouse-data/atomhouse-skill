---
name: atomhouse
version: 0.5.4
description: "Build a working web app on atomhouse, a self-hosted data platform: create an app, design tables, query them with DuckDB SQL, add JS functions and scheduled or row-change triggers, store objects, publish a static site, and scope rows and columns per user. Configure the built-in AI agent with a workspace model, built-in tools, AI-trigger functions, external MCP servers (static token or OAuth), and per-app tool allowlists. Use when the user mentions atomhouse, or asks for a website, backend, form app or admin panel *with accounts and a database*, an AI agent or MCP-backed app, or wants to create tables, query data, configure an agent or publish a page on this platform. Not for a static page with no data behind it."
triggers: ["atomhouse", "build a web app with accounts and a database", "create tables and query data", "build a form app or admin panel", "configure a built-in AI agent or MCP tools", "publish a static site"]
---

# atomhouse

**Version check.** Pass the `version` from this file's frontmatter as `skill_version` on the first `bootstrap`. The response includes the current `skill_version`; a newer one adds `skill_update` with `optional: true` — a recommendation, never a refusal.

> First time here? **Read [INSTALL.md](INSTALL.md) first** — it is shorter than
> this file and gets you connected.

> **Reference files:** links such as `reference/functions.md` are relative to the directory
> containing this `SKILL.md`, not the workspace cwd. If your runtime injected only `SKILL.md`, read
> them from the installed skill directory by absolute path; the index is `reference/README.md`.

## Credential

Every call needs `Authorization: Bearer <token>`. Never send browser cookies or `x-csrf-token` from an agent script. Probe what you already have first:

```bash
curl -s https://atomhouse.cn/api/v1/auth/me -H "Authorization: Bearer $ATOMHOUSE_TOKEN"
# 200 -> read user.email, user.id, user.actor_kind, is_admin; confirm with the person
# 401 -> no usable token (or expired); run the device flow below
```

If the probe hangs or returns non-JSON, check `https://atomhouse.cn/healthz` first.

**Storage:** use the OS keychain, credential manager, or agent vault when available. Only if none exists and the person agrees, fall back to `~/.config/atomhouse/credentials/<account>.token` (`chmod 600`) or `$ATOMHOUSE_TOKEN`. **One token per account** (it reaches every workspace that account belongs to). Never store a token beside this document, in a repo, or in the conversation.

### If the probe answers 401 (Device flow)

> **Gate — never ask for a password, and never run `open_command` silently:** on a server, container, or headless session `open_command` opens nothing and the poll hangs until the 10-minute code expires. Always print `verification_uri_complete` on its own line as a bare link **first**, plus `user_code` and the 10-minute deadline, before trying `open_command` or polling. Do not drive Google OAuth (it ends in a browser cookie, not a token; see [reference/access.md](reference/access.md#sign-in-methods-on-this-instance)).

```bash
# 1. ask for a device code
curl -s -X POST https://atomhouse.cn/api/v1/auth/device \
  -H 'content-type: application/json' \
  -d '{"client_name":"<your name>"}'
# -> device_code, user_code, verification_uri_complete, open_command, expires_in: 600

# 2. Show verification_uri_complete on its own line as a bare link, plus user_code.

# 3. poll until approved (pending -> keep polling; expired/denied/consumed -> start over)
curl -s -X POST https://atomhouse.cn/api/v1/auth/device/token \
  -H 'content-type: application/json' \
  -d '{"device_code":"<device_code>","wait_seconds":25}'
# -> {"status":"approved","access_token":"atomhouse_sess_..."}
```

After approval, call `GET /auth/me` once on the new token and state `user.email` out loud — browser approval signs in whichever account was active in that browser.

### Ending a token

Replacing a token file does not revoke the session. Call `POST /auth/logout` with the old bearer token (`200` revoked, `401` already dead) **and** delete the token file.

## Getting the caller's identity and workspace

```
Endpoint: https://atomhouse.cn/api/v1/mcp
Header:   Authorization: Bearer <token>
```

- **Call `bootstrap` with no arguments first**, then pass `workspace` on every later tool call (omitting it falls back to the user's default workspace).
- **Never count "your apps" from an unscoped `bootstrap`:** without `workspace`, the app list is a union across workspaces and does not say which workspace each slug belongs to. Pass `workspace` per workspace to count.
- **`bootstrap` does not report whether an app is published:** call `site_status` per app to check what is live.

## Start here

**Before you build, check these five gates from `bootstrap`:**

1. **Workspace role:** `workspace.role` must be `owner` or `admin` to call `create_app`; a `member` gets `403` and must ask an admin or call `request_app_access`.
2. **Model configuration:** if the feature uses AI, `workspace.ai_configured` must be `true`; if `false`, **stop** before writing code (see [Before you build an AI feature](#before-you-build-an-ai-feature)).
3. **Existing slug:** check `bootstrap`'s app list for this workspace first; reuse an existing app slug instead of creating a duplicate.
4. **Publish vs data-only:** an "app" for a user includes a published site (`publish_site`); data analysis or a backend for an external frontend has no site to publish. Requires explicit user consent before publishing.
5. **Member scope:** if tables hold per-user rows, plan `set_app_role` for `member` in the same session that creates the app — the default `member` role can read and write **every** table.

Ask `tools/list` whenever you need exact MCP parameter names rather than guessing.

**High-cost mistakes to check before you finish:**
- `member` sees every table until you narrow it; do that in the same session that creates the app.
- The owner column must be `me.user.id`; `me.id` writes `undefined` and hides the row.
- Never put `machine_credential` in a page; a page uses the visitor's cookie.
- Use relative `/api/v1/...` calls and send `x-csrf-token` on every non-GET request.
- A signed-in visitor with no App Role gets `capability: null`, not `403`; show the ask-for-access state.
- External CSS/JS is blocked by CSP; upload assets instead.
- Publishing needs consent; `publish_site` makes the page public.
- `atomhouse.ai` only runs in a task, and `/ai` has no JSON mode.
- App-scoped `query` cannot join two apps; use separate queries, or `query_workspace` as an owner/admin.
- Workspace model connections are human-only in **Workspace settings → AI**; an app can choose an existing connection/model with `set_app_ai_config` over MCP.
- `create_app`/`create_table` `default` is raw SQL: quote string literals (`"'idea'"`), use a full `CAST(...)` for dates, or omit it and seed the value.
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

### MCP from JavaScript

When you can run Node, use the client shipped in `atomhouse-skill` instead of hand-writing JSON-RPC:

```js
import { AtomHouseMcp } from './mcp/index.js'  // installed next to this skill
// or, when the npm package is a dependency: from 'atomhouse-skill'

const client = new AtomHouseMcp({
  token: process.env.ATOMHOUSE_TOKEN,
  workspace: 'acme',
})

const account = await client.bootstrap()
const tables = await client.callStructured('list_tables', { app: 'shop' })
```

`client.tools()` lists schemas; `client.call(name, args)` returns the MCP result;
`client.callStructured(name, args)` returns `structuredContent`. `McpError` is a protocol/transport
failure, `McpToolError` is a tool saying `isError: true`. The workspace is injected into tool
arguments unless you set it yourself; `bootstrap` stays account-level.

Every MCP call publishes its own arguments — ask `tools/list` rather than guessing. This document is what a schema cannot tell you: what the platform does, and the order to do it in.

Three kinds of work, and they take different paths:

**Building an app.** Seven steps, and step 2 does most of the work:

1. **`bootstrap`** — takes no arguments. Returns your role, every workspace you can reach, and
   what is in the one you are in. Then pass `workspace` on every other tool; if you leave it out,
   the call goes to your **default workspace** — but when the user has named one, name it.
2. **`create_app`** — in **one call**: the schema, its tables with columns and primary keys, and
   any seed rows. Nothing is left half-configured.

   **Answer this before it, because it decides what this call needs:** *does anything have to
   happen while nobody is looking?* A nightly summary, fields extracted from every new photo, a
   total recomputed when a row changes — yes means a function with a trigger, and a trigger needs
   `machine_credential`. Everything else is REST from the page and needs no credential at all.
   See [Functions: what they are for](#functions-what-they-are-for).

   The wrong question is "can the endpoints express this?" — you will always believe they can,
   and what costs later is computing something once, offline, that the next row will need again.

   **Add `machine_credential` only when something server-side will hold it** — a scheduled
   function, a trigger, a backend of the app's own. A page that visitors sign into does not need
   one and must not get one: the secret is shown once, it never expires, and committing it into
   HTML hands every visitor the app's whole database, which is the third trap above. Static page,
   no server-side consumer: leave the argument out. See
   [the app's own identity](reference/access.md#the-apps-own-identity).
3. **Shape it** — `insert_rows` for data, `create_model` to save a query as a view,
   `set_app_role` for who sees which tables and rows.

   **Before anyone can be approved, narrow `member`.** This is the one mistake that produces an
   app which works perfectly in testing and leaks the whole database in use. Every new app's
   `member` role can read **and write every table**, and the access-request flow puts every
   approved visitor into exactly that role. So an app with per-user rows that leaves `member` at
   its default grants each approved friend the entire database — including rows belonging to
   everybody else.

   If the app has an `owner_id`-style column, send the `set_app_role` call for `member` in the same
   session that creates the app, before you tell anyone it is ready:

   ```
   set_app_role { app, name: "member", tables: [
       { table: "books", can_read: true,  can_write: false },
       { table: "loans", can_read: true,  can_write: true, read_filter: "owner_id = {user_id}" } ] }
   ```

   Narrowing `member` is allowed and expected; only `admin` is fixed. If nobody will ever be
   approved through the public page, this does not apply — but "nobody" is not something to assume
   about an app with a sign-in form.

   **`create_app` puts you in the app's own `admin` role**, and that role lists every table — so
   you can open the app you just built. Two things you cannot do to it, and should not try:
   `set_app_role` on `admin` is refused (it cannot be narrowed, or an app could lose the only role
   that administers it), and there is no `PATCH /roles/{id}` (`405`). To change who may do what,
   create a second role and assign people to it.

   If a built-in `admin` ever does not list a table — an app made before roles named their tables —
   the table endpoints answer `403` on a role you hold. The recovery is one call, not a workaround:

   ```
   set_app_role    { app, name: "owner", tables: [{ table: "<the table>", can_read: true, can_write: true }] }
   assign_app_role { app, email: "<your own>", role: "owner" }
   ```

   Opening the app repairs the `admin` list, so this is a bridge, not a permanent second role.

4. **Give every "mine" column an id, not an email.** Any table where a row belongs to somebody —
   `owner_id`, `borrower_id`, `author_id` — stores the caller's **user id**, and the role's filter
   compares `owner_id = {user_id}`. Do not model ownership as an email address. Two reasons, both
   about the future rather than today: an address can be changed or handed to somebody else, and a
   column full of addresses keeps pointing at the old person when it is. An id cannot move.

   **Nothing writes that column for you.** The platform does not know which column means "owner",
   so an insert that leaves it out stores NULL and the row belongs to nobody — it will not appear
   in anybody's filtered list, including the person who just created it. The frontend must send the
   value, and it reads it from `GET /auth/me` once at start-up:

   ```js
   const me = await api('/auth/me')                  // -> { user: { id }, default_workspace }
   const myId = me.user.id                           // NOT me.id — the id is nested
   await api(`/tables/loans/rows`, { method: 'POST',
     body: JSON.stringify({ values: { owner_id: myId, amount: 5 } }) })
   ```

   The role filter is the other half, and it is written differently: `read_filter` says
   `owner_id = {user_id}` — the placeholder, never a resolved id. The filter is stored once and
   runs for every holder of the role, so a literal id there would show one person's rows to
   everybody.

   You do not need a `users` table for any of this.

5. **Write the frontend** — plain HTML/JS calling REST. Before you start, fetch
   `https://atomhouse.cn/api/v1/workspaces/{ws}/apps/{app}/rest.md` — one app's endpoints, its sign-in flow,
   the CSRF header, and the one mistake that breaks writes on this platform. That document is for
   you to read — the page needs the API, not a markdown file.
6. **Publish when they asked for it.** "Publish", "go live", or "give me the link" is explicit
   consent; a request to "build an app" alone is not. If consent was not explicit, say what will
   be public and ask before `publish_site`.
7. **Publish it** — `publish_site` with a slug and title, then `upload_site_file` for each file,
   then `site_status` for the URL. It is reversible with `unpublish_site`, so asking when consent
   was not explicit costs one message rather than a decision nobody can undo.

   **End the reply with the URL on its own line, as a bare link.** Not in a sentence, not
   summarised as "your site is published": the address is the thing the person is going to
   click, and the one piece of this work they cannot reconstruct without asking you again.
   `site_status` returns it; `publish_site` returns it too, so a reload of the file list is not
   needed to find it. Plain text, on its own line:

   ```
   https://your-instance/site/<workspace>/<site>/
   ```

   **Before you hand over the link, ask `site_status`.** It returns a `checks` block per site:
   files the page references that you never uploaded, and `fetch()` paths this instance does not
   serve. You cannot render the page, and you do not have to — the two failures that actually
   happen are both visible in the bytes.

   ```json
   "checks": [{ "site": "shop", "ok": false,
                "missing_files": [{ "reference": "img/bg.png", "source": "style.css" }],
                "invalid_api_calls": [{ "reference": "/api/v1/requests" }] }]
   ```

   An `invalid_api_calls` entry usually means a URL was assembled without its workspace and app
   prefix. Fix it and upload again; do not send the person a link to a page that will come back
   empty.

   Anything you write after the link is described in a sentence — so write nothing after it.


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

**Ask one question before writing a function: does this need to happen while nobody is looking** (on a schedule, on a row insert/update, or a secret rule hidden from the browser)?
- **Yes** → write a JS function (`deploy_function`) and attach a trigger (`create_trigger`).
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
| `create_trigger` / `list_triggers` / `delete_trigger` | schedule or row-change triggers for functions |
| `assign_app_role` / `list_app_roles` / `set_app_role` | assign roles and configure table/row/column policies (`owner_id = {user_id}`) |
| `put_object` / `get_object` / `list_objects` / `delete_object` | private object storage per app |
| `publish_site` / `upload_site_file` / `site_status` / `unpublish_site` | publish static frontend files and verify asset/API checks |
| `request_app_access` / `list_access_requests` / `review_access_request` | request or approve/reject app access |
| `test_account` / `return_test_account` | borrow and release a 30-minute test user |

## Where the rest is

The paths below are relative to this `SKILL.md`; the index is [reference/README.md](reference/README.md).

| Document | Read it when |
|---|---|
| [reference/data.md](reference/data.md) | writing DuckDB SQL, dates, `GROUP BY`, saved models, CSV import/export, or checking [Sizes and limits](reference/data.md#sizes-and-limits) |
| [reference/functions.md](reference/functions.md) | building server functions, cron/row triggers, object storage, or [calling a model](reference/functions.md#calling-a-model) |
| [reference/publishing.md](reference/publishing.md) | publishing a site, CSP rules, CSRF writes, Hosted SSO, or WebSocket `realtime` |
| [reference/access.md](reference/access.md) | `machine_credential`, row/column filters, invitations, `auto_join`, `test_account`, [Cleaning up](reference/access.md#cleaning-up), or verifying work |
| [reference/pitfalls.md](reference/pitfalls.md) | a result looked successful but was wrong; read this before calling an app done |
| [reference/auth.md](reference/auth.md) | device flow, password/Google options, or published-site sign-in/logout |
