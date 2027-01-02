# Generated App Runtime REST API (Frontend & Backend Code)

> **Single source of truth for generated app code:**
> - **Use `scripts/atomhouse.mjs` (CLI)** when *you (the Agent)* are building tables, deploying functions, or uploading site files.
> - **Use this REST API** inside the *HTML/JS/backend code your generated app runs* for end users.
> - **Never** embed your personal `atomhouse_sess_...` token or invoke `atomhouse.mjs` from generated code.

For iOS, Android, Flutter and React Native use [mobile-app.md](mobile-app.md) for authentication, supported endpoints and WebSocket headers. The cookie rules below apply to web pages.

## 1. Same-Origin Browser Calls (Published AtomHouse Sites)

Always use relative paths under `BASE = "/api/v1/workspaces/{ws}/apps/{app}"` (without a **trailing** `/api`; note that `app create`'s `api_url` ends in `/api` for schema discovery — never use it as `BASE` or requests will 404). Never hardcode a hostname like `http://localhost:...` or `https://atomhouse.cn`, so the site works on any custom domain too.

### Session cookies and CSRF for browser sessions

- Use `credentials: 'include'` for session requests. For deliberately anonymous calls see the guest example below.
- Send `x-csrf-token` on every cookie-authenticated write (`POST`, `PATCH`, `DELETE`). **Never** use a naive regex like `/[^=]*_csrf=/`: when multiple AtomHouse instances share a host, `document.cookie` holds multiple CSRF cookies and guessing picks a dead one (`CSRF token mismatch`).
- Use `GET /tables/{table}/rows` for reads and filtering so searches need no CSRF header.

```js
const BASE = `/api/v1/workspaces/${WS}/apps/${APP}`

function readCookie(name) {
  const pair = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`))
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : ''
}

function csrfToken() {
  // Set the exact configured prefix when several instances share this host.
  const prefix = ''
  const scoped = readCookie(`${prefix}atomhouse_csrf__${APP}`)
  const token = scoped || readCookie(`${prefix}atomhouse_csrf`)
  if (!token) throw new Error('Missing CSRF cookie. Check the session and instance prefix.')
  return token
}

const rowsToObjects = ({ columns, rows }) =>
  rows.map((r) => Object.fromEntries(columns.map((c, i) => [typeof c === 'string' ? c : c.name, r[i]])))

// JSON endpoints only. Read downloads with response.blob() or response.text().
async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const isWrite = method !== 'GET' && method !== 'HEAD'
  const init = { method, credentials: 'include', headers: { ...headers } }
  if (isWrite) init.headers['x-csrf-token'] = csrfToken()
  if (body !== undefined && !(body instanceof FormData)) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  } else if (body instanceof FormData) {
    init.body = body
  }
  const res = await fetch(`${BASE}${path}`, init)
  if (!res.ok) {
    const detail = await res.json().catch(() => null)
    const error = new Error(detail?.error?.message || `HTTP ${res.status}`)
    error.status = res.status
    throw error
  }
  if (res.status === 204) return null
  return res.json()
}
```

### Identity, Hosted Cloud SSO & Logout

- **Current user**: `fetch('/api/v1/auth/me', { credentials: 'include' })`
- **Role-aware UI**: for signed-in users fetch `GET ${BASE}/access` with session credentials. Use `role.name` for the app role ID, not `workspace_role`, a translated label or an editable profile field. Handle a denied request, missing role, expired grant or null capability without showing protected data. Refresh after a role change. Enforce access on the server even when a button is hidden. See [role bindings](access.md#verify-role-bindings).
- **Hosted AtomHouse Cloud**:
  - Normal sites sign visitors in through the platform gate automatically. **Do not** build a password login/registration form in the page, and do not call `/auth/login` or `/auth/register`.
  - **Public-access sites** needing user identity:
    - On subdomain or custom-domain sites use the relative site sign-in URL with an encoded return URL: `/api/v1/site-auth?return=${encodeURIComponent(location.href)}` (never hardcode a platform domain).
    - On self-hosted path-based sites (`/site/{ws}/{site}/` sharing the console origin): `/api/v1/site-auth` looks up sites by host and will return "site not found"; redirect unauthenticated users to `/app/#/login` (or `${location.origin}/app/#/login`) instead. Note: sharing the console origin can cause multi-instance cookie collisions; configure `site_origin` on self-hosted deployments for isolated site domains and `/api/v1/site-auth` support.
- **Logout**: `fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': csrfToken() } })`, then `location.reload()` (never leave app UI on screen after logout).

### Anonymous Guest Access (Public Sites Without Login)

When an app defines a role named `guest` (`node "$CLI" app role set guest -w WS -a <app> ...`), unauthenticated visitors on public sites can call `GET /tables/{table}/rows` and `POST /tables/{table}/rows` (insert-only, enforced by table permissions, `read_filter`, and `read_columns`), plus `POST /fn/{name}` (if `guest_functions: true`) and `POST /ai` (if `guest_ai: true`), **without** signing in, sending session cookies, or passing `x-csrf-token`. `PATCH` and `DELETE` are always refused for anonymous visitors, and anonymous calls are rate-limited per IP. HTTP service functions have [separate authorization requirements](access.md#public-site-guest-role--in-app-sign-in).

Run this example only for signed-out visitors. For guest preview, open a signed preview link in an isolated signed-out browser, verify the preview banner and a draft-only marker before submitting. `credentials: 'omit'` drops the preview cookie and can target live data. Never retry without the cookie. Use an explicit CLI release ID for draft table checks if guest preview cannot be verified.

```js
// Signed-out session only. Keep the preview cookie. For signed-in actions use api() with CSRF.
const list = await fetch(`${BASE}/tables/posts/rows?limit=20`, { credentials: 'same-origin' })
if (!list.ok) throw new Error(`Guest read failed (${list.status})`)
const posts = rowsToObjects(await list.json())
const submitted = await fetch(`${BASE}/tables/leads/rows`, {
  method: 'POST',
  credentials: 'same-origin',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ values: { name: 'Ada', message: 'Hello' } }),
})
if (!submitted.ok) throw new Error(`Submission failed (${submitted.status})`)
```

### App Endpoints (Relative to `BASE`)

| Method | Path | Body / Query | Returns |
|---|---|---|---|
| `GET` | `/access` | — | current account’s app `role`, `capability`, `role_expired` and `role_expires_at` |
| `GET` | `/tables` | — | tables and views in this app |
| `GET` | `/tables/{table}` | — | columns, types, nullability, primary key |
| `GET` | `/tables/{table}/rows` | `?limit=50&offset=0&order=col:desc&count=true&filter=col:op:val` | `{columns, rows, row_count}` |
| `POST` | `/tables/{table}/rows` | `{"values": {...}}` or `{"rows": [...]}` | inserted row(s) |
| `PATCH` | `/tables/{table}/rows` | `{"pk": {...}, "values": {...}}` | updated row |
| `DELETE` | `/tables/{table}/rows` | `{"pk": {...}}` | `{deleted: n}` |
| `POST` | `/query` | `{"sql": "..."}` | `{columns, rows, row_count}` |
| `GET` | `/tables/{table}/export?format=csv` | — | CSV download |
| `POST` | `/import?table={table}` | multipart `FormData` (`file`) | `{rows_imported}` |
| `POST` | `/fn/{name}` | JSON payload for your function | function response |
| `GET` | `/objects/{key}` | — | stored file (ACL-checked: `app`/`private`/`users`/`roles`) |
| `POST` | `/objects?key={key}&visibility={app\|private\|users\|roles}` | multipart `FormData` (`file`), optional `&allowed_users=u1,u2&allowed_roles=r1` | `{key, size, owner_id, visibility, allowed_users, allowed_roles, url}` |
| `PATCH` | `/objects/{key}` | `{"visibility":"users","allowed_users":[...],"allowed_roles":[...]}` | updated object metadata & ACL |
| `POST` | `/ai` | AI chat payload | JSON completion with `text` and `usage` (see [AI](ai.md)) |

- `row_count` counts returned rows. Use `count=true` and read `total` for the matching total on a paged table read.
- **Filter operators** (`?filter=col:op:val`, comma-separated conditions in a single filter parameter): `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `contains`, `starts_with`, `in` (`a|b`), `not_in` (`a|b`), `is_null`, `is_not_null`.
- **IMPORTANT — `rows` is a 2D positional array and `columns` is `[{name, type_name}]`**: `GET /tables/{table}/rows` and `POST /query` return `{ columns: [{name:"id", type_name:"BIGINT"}, ...], rows: [[1, "Hello"]] }`. Convert with `typeof c === 'string' ? c : c.name` before reading `row.title`:
  ```js
  const rowsToObjects = ({ columns, rows }) =>
    rows.map((r) => Object.fromEntries(columns.map((c, i) => [typeof c === 'string' ? c : c.name, r[i]])))
  ```

### Live Updates over WebSocket

See [table subscriptions and reconnects](realtime.md#live-updates-over-websocket). Keep row and column policies intact when subscriptions are unavailable.

### High-Frequency Realtime Rooms (Games / Collaboration)

See [room messages and shared state](realtime.md#high-frequency-realtime-rooms-games--collaboration).

### Browser CSP & Asset Bundling Rules

- **Relative asset paths (avoid white-screen 404s)**: always reference JS/CSS/images with relative paths (`./assets/...`), and set `base: './'` in Vite/bundlers so built apps work under both subdomains and `/site/{ws}/{site}/` path-based hosts.
- **No external CDNs**: CSP blocks `unpkg.com`, `cdn.jsdelivr.net`, `fonts.googleapis.com`, and external `<img>` URLs. Bundle scripts/styles/fonts locally and upload via `site upload` (use inline SVG or `data:` for icons).
- **File size, cache & incremental uploads**: max **8 MiB** per uploaded file (base64 expands by ~33%). `site upload --dir` overwrites matching paths incrementally and does **not** delete old hashed files from previous builds. Respect the returned Cache-Control and ETag headers. Responses may be private or uncached.
- **External `fetch()` from the browser**: blocked by default unless allowlisted via `site origins set` (for public APIs) or proxied via a JS function (`site connection set` + `atomhouse.http.request`).

## 2. External Server-to-Server Runtime Calls

When an external backend or cron script outside the browser calls your app at runtime:

- Mint an **app-scoped runtime credential** (`atomhouse_app_...`) bound to a specific app role (`POST /api/v1/workspaces/{ws}/apps/{app}/credentials`, or pass `machine_credential` in `app create --json`).
- Send `Authorization: Bearer atomhouse_app_...` to `/api/v1/workspaces/{ws}/apps/{app}/...` (no cookie or CSRF header needed).
- Runtime credentials are strictly scoped to that single app and its role policies.

### WeChat Mini Program (`wx.login()` -> App-Scoped Bearer Token)

Use the [Mini Program helper](wechat-miniprogram.md#5-standard-client-helper-utilsatomhousejs). Its PREFIX already contains the origin and app path. It handles the login code exchange, session storage and one retry after HTTP 401. Verify approval before using protected resources.

```js
const { api, rowsToObjects } = require('../../utils/atomhouse')
async function loadItems() {
  const status = await api('GET', '/requests/status')
  if (!status.has_access) return { status, items: [] }
  return { status, items: rowsToObjects(await api('GET', '/tables/items/rows?limit=50')) }
}
```
