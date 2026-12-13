# atomhouse — publishing the app

## Publishing what you build

The page itself is REST — its contract is `apps/{app}/rest.md`, and everything it needs (endpoints, sign-in, CORS, why not to generate a backend) is there. From this document you only need the publishing step:

```
publish_site      { "workspace": "acme", "app": "shop", "slug": "store", "title": "Customer store" }
upload_site_file  { "workspace": "acme", "app": "shop", "site": "store", "path": "index.html", "content": "…" }
upload_site_file  { "workspace": "acme", "app": "shop", "site": "store", "path": "assets/app.js", "content": "…" }
site_status       { "workspace": "acme", "app": "shop" }
```


- **Script runs, but nothing else loads from elsewhere.** The page is served with a
  Content-Security-Policy that allows only what you uploaded. This is the failure that looks like a
  broken page rather than a blocked request, so read the list before you write markup:

  | Resource | Allowed | What fails silently |
  |---|---|---|
  | Script | `'self'` and inline `<script>` | every CDN: `unpkg.com`, `cdn.jsdelivr.net`, `code.jquery.com` |
  | Style | `'self'` and inline `<style>` / `style="…"` | `fonts.googleapis.com`, any external stylesheet |
  | Font | `'self'` and `data:` | Google Fonts, any hosted webfont |
  | Image | `'self'`, `data:`, `blob:` | an `<img src="https://…">` from anywhere else |
  | `fetch` / XHR / WebSocket | this API only | any third-party endpoint |
  | same-origin WebSocket | `/api/v1/workspaces/{ws}/apps/{app}/realtime` | the workspace-level `/realtime` path from a site session |

  **Bundle what you need.** Your own `<script>` tags in the page are fine — inline or a file you
  uploaded. External `src` is not: upload the library beside your page (`upload_site_file`) and
  reference it with a relative path; an icon should be an inline SVG or a `data:` URI; a font should
  be uploaded or skipped. A page that pulls Bootstrap from a CDN renders unstyled, with no error in
  the console you would notice — the request is blocked before it is made.
- **One exception, and it is not the default.** Script is blocked (`script-src 'none'`) only when the operator set `ATOMHOUSE_SITE_ORIGIN` **and** the site is reached at `/site/...` on the API host. If you did not set that variable, it does not apply to you. `site_status` reports the URL your site actually has.
- **One app can have several sites.** A customer view and an admin view of the same tables are two sites, each with its own `slug` and `title`. Do not make a second app for a second URL.
- **Files are typed by extension.** Binary (images, fonts, wasm) needs `"encoding": "base64"`.
- **Uploading a new version is live immediately.** A site is served with
  `cache-control: public, no-cache, must-revalidate` and an `ETag`, so a normal reload picks up the
  file you just uploaded — there is no CDN and no stale copy to wait out. `no-cache` means "revalidate
  before reuse", not "do not store": the browser keeps the old bytes and asks whether they changed.
  Do not add a `?v=` cache-buster; it changes nothing and makes the URL in `site_status` disagree
  with the one in your markup.
- **A file is at most 8 MiB, and base64 makes the payload bigger than the file.** A 6 MiB image
  arrives as ~8 MiB of text in one JSON string. Over that, the server refuses the whole request
  with `limit_exceeded`. Send text as `utf8` where you can — the encoding is only for bytes that
  are not valid UTF-8 — and split anything larger into several files rather than one upload.
- **An oversized upload is refused, and retrying it changes nothing.** It comes back as
  `limit_exceeded` with the reason, before anything is written. If a call returns an empty body
  or a bare `413` instead, the request never reached the handler — that is still a size problem.
  Halving the content is the fix; retrying the same payload is not. One retry is worth making
  only for a connection that dropped mid-request, which looks the same from the client and is
  the one case where the second attempt succeeds.
- **Use a complete literal API path.** `site_status` validates literal `fetch('/api/v1/...')` paths. It cannot resolve a URL assembled at runtime, such as `fetch('/api/v1' + path)`; the scanner ignores that concatenated base prefix rather than reporting it as a missing route, but the actual path is not validated. Prefer a complete literal for each endpoint, or define a helper whose base is not itself passed to `fetch`.
- **Client-side routes work.** A path with no matching file serves the `index_file`, so `/site/{ws}/{site}/orders/42` renders the page and the page handles routing.
- **Site arguments are consistent.** `publish_site` accepts `site` (and `slug` as an alias); if both are present they must name the same site. `upload_site_file`, `site_status`, `unpublish_site` and `delete_site_file` use `site`. When an app has several sites and `site` is omitted, the error includes `details.sites` with each `{slug, title, is_default}`, so you do not need another `site_status` call to choose. The first site is the default, and `site_status` marks it (`is_default`) and returns `default_site`.
- **Publishing needs consent, not a ritual.** "Publish it", "go live", or "give me the link" is
  consent. If the person only asked you to build the app, ask before `publish_site`, even though
  `unpublish_site` reverses it.

A request is evaluated as **whoever is signed in** — their grants, their row filters — so a shared
link shows a signed-in visitor nothing they could not already see.

## Writing from a published page

A published site reads with the visitor's cookie, but every **write** also needs a CSRF header.
The CSRF cookie is readable by the site's own JavaScript; send it as `x-csrf-token`:

```js
const csrf =
  document.cookie
    .split('; ')
    .find((part) => part.split('=')[0].includes('atomhouse_csrf'))
    ?.split('=').slice(1).join('=') || ''

await fetch('/api/v1/workspaces/<ws>/apps/<app>/tables/<t>/rows', {
  method: 'POST',
  credentials: 'include',
  headers: { 'content-type': 'application/json', 'x-csrf-token': decodeURIComponent(csrf) },
  body: JSON.stringify({ values }),
})
```

### Sign-in

On hosted AtomHouse Cloud, opening a non-public site normally signs the visitor in through the
platform gate. Do not add a password form to the page and do not call `/auth/login` from it.

A site approved for **public anonymous access** is the exception. If the app needs an identity
for reads or writes, use AtomHouse SSO instead of collecting a password:

```js
// Top-level navigation, not fetch.
location.href = 'https://atomhouse.cn/api/v1/site-auth?return=' + encodeURIComponent(location.href)
```

After the redirect, `GET /auth/me` answers for the site's app-scoped session. It can reach only
this site's app, never other workspaces, account settings or administrative APIs.

### Logout

Logout is implemented by each site. The platform does not draw the page's logout button:

```js
await fetch('/api/v1/auth/logout', {
  method: 'POST',
  credentials: 'include',
  headers: { 'x-csrf-token': decodeURIComponent(csrf) },
})
location.reload()
```

### Reviewing access requests from a site

A site access session can read and write this app's tables, query, objects and invoke its
functions. It cannot change schema or manage the app, its roles, members, credentials or sites.

If the page is for workspace owners/admins, a site access session may review requests from the
app itself:

```text
GET   /api/v1/workspaces/{ws}/apps/{app}/requests?status=pending
PATCH /api/v1/workspaces/{ws}/apps/{app}/requests/{id}
      {"status": "approved" | "rejected", "note": "optional",
       "role": "optional existing app role"}
```

Only an owner/admin's **access** session may list everyone's requests or decide one. A
request-only session can see only its own request and cannot approve anything.

## Live updates over WebSocket

A page that must react without polling — chat, a game, a live dashboard — can open a
WebSocket at `https://atomhouse.cn/api/v1/workspaces/{ws}/apps/{app}/realtime`. Use the **app-scoped**
path from a published site: a site session is limited to its app, and the workspace-level
`/workspaces/{ws}/realtime` is for the console and is refused to a site session. The page
subscribes to a table and may pass a structured `filter` (for example `{"room_id": 7}`). It
receives a `snapshot` followed by `change` messages containing `event_id`, `before`, and
`after`. Keep the socket on the site's own origin; the site CSP allows that socket with
`connect-src 'self'`, while an arbitrary third-party WebSocket host is blocked.

This is not a substitute for functions: functions run server-side work; WebSocket pushes
changes to a browser. Delivery is best effort, with no replay after reconnect. Re-fetch
the snapshot after reconnecting and deduplicate with `event_id`. Do not use it for
tables with row/column policies; those subscriptions are refused in this version.

## What an anonymous visitor gets

A published page is public; the API behind it is not. With no session cookie:

- `GET …/tables/{t}/rows` and `…/query` answer `401 unauthenticated`.
- The page itself is served, so it renders — which is why "the site is up" proves nothing about
  the data.
- Anything a visitor should be able to see has to be **published as static files** or written into
  the page itself. There is no "public function": `deploy_function` has no such flag, and a
  function runs as its caller, so a visitor with no session has no identity to run it as.
- Do not put a token in the page to work around this. It is readable by everyone who loads it,
  and it is your token.

Design for this deliberately: a landing page that shows anonymous content and asks for sign-in on
the data routes is the shape that works. A page that assumes a cookie will be silently empty for
every visitor who has not signed in.

## External APIs & `fetch` from a site

A published page inherits a Content-Security-Policy whose `connect-src` names `'self'` and
the API origin. That is why an external CDN script fails, and why `fetch('https://api.…')`
fails even when the endpoint sends CORS headers: the browser refuses before the request
leaves.

Two ways out, and the choice is about the credential, not the protocol:

- **A public, no-auth endpoint** (map tiles, a JSON feed): allowlist the exact origin with
  `set_site_connect_origins { "app": "shop", "site": "storefront", "origins":
  ["https://api.example.com"] }`. Wildcards, `http://`, and private addresses are rejected,
  so every origin has to be named.
- **Anything with a key:** do not put the key in page JavaScript. Configure a site
  connection with `set_site_connection`, call it from a function through
  `atomhouse.http.request`, and have the page call
  `POST /api/v1/workspaces/{ws}/apps/{app}/fn/{name}`. The secret stays on the server and
  the page never sees it. See [functions.md](functions.md#calling-the-customers-api-atomhousehttp).

## Custom domains

A site answers on the platform's generated host without any setup. Pointing a customer's
own domain at it is a one-time sequence, and **an added domain is not a live one**:

1. `add_site_domain { "workspace": "…", "app": "shop", "site": "storefront", "domain":
   "shop.example.com" }` — returns the TXT record to create.
2. Create `_atomhouse-verify.shop.example.com` with the value it returned
   (`atomhouse-verify=<token>`). This proves the domain is theirs; nothing else does.
3. `verify_site_domain` — reads the TXT record. A missing or wrong record is reported as
   such, and is the normal first answer while DNS propagates.
4. **On a node with review on** (mainland deployments, where an unfiled domain cannot be
   served at all) the domain stops at `pending_review` until an operator approves it in the
   console. Ask the person to approve it; do not retry the verification.
5. Only `active` is served. The certificate is issued on the first request after that.

The allowance is per account, not per site: Basic 1, Pro 5, Enterprise 20, none on Free.
`list_site_domains` shows the status and the primary flag; `delete_site_domain` removes one.

A domain **under the platform's own domain** (`customer.atomhouse.cn`) is allowed — the TXT
record needs the zone's owner, so it proves nothing less — except the names the platform
already answers on: the console host, and the generated
`<workspace>-<site>.<site_origin>` subtree.

## Preview releases & rollback

By default, `upload_site_file` and `deploy_function` update **live** immediately. When an app is already in production and you want to iterate on its site pages and JS functions together without affecting live visitors:

1. **Create a draft release** from current live:
   - MCP: `create_release { "app": "shop", "note": "checkout v2" }`
   - REST: `POST /api/v1/workspaces/{ws}/apps/{app}/releases`
   - On first use, the server automatically snapshots current live as `v1` so you can always roll back.
2. **Stage changes into the draft** by passing `"release": "draft"` (or the release ID):
   - MCP: `upload_site_file { ..., "release": "draft" }`, `deploy_function { ..., "release": "draft" }`, `list_functions { "app": "shop", "release": "draft" }`
   - REST: append `?release=draft` to site file upload/list/delete and function put/get/list/delete.
3. **Preview with live data** (Owner/Admin only):
   - Open `{site_url}?__preview={release_id}` (or `?__preview=draft`) in a browser. The server sets an `ah_preview_{app_id}` cookie, serves the draft site with a floating preview banner, and routes `/fn/{name}` calls with that cookie (or `X-AtomHouse-Release: {release_id}` header) to the draft functions. Tables, AI config, and permissions are shared with live; scheduled/table triggers always run `live` only.
   - Regular visitors and non-admin callers ignore `?__preview` and always see `live`. Exit preview with `{site_url}?__preview=exit`.
4. **Publish or discard**:
   - Promote draft to live: `promote_release { "app": "shop", "release": "draft" }` (`POST …/releases/{id}/promote`).
   - Discard draft without touching live: `discard_release { "app": "shop", "release": "draft" }` (`DELETE …/releases/{id}`).
   - Roll back to any recent archived version (up to 10 kept): `promote_release { "app": "shop", "release": "<archived_id>" }`.
