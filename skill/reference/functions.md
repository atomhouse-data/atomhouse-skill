# JS Functions, Triggers, `atomhouse.http` & Object Storage

Read this when writing server-side JS functions, scheduled/row triggers, external API proxies, or private object storage. (For AI inside functions, see [ai.md](ai.md).)

## 1. JS Functions (`fn deploy | test | call`)

```js
// deploy: node scripts/atomhouse.mjs fn deploy top-customers --file ./top.js -a shop
// test:   node scripts/atomhouse.mjs fn test top-customers --file ./top.js -a shop --query '{"limit":"5"}'
// Note: prefer `function handler(req) { ... }` (works with leading comments/helpers).
// `export default` also works ONLY if it is the very first token in the file.
function handler(req) {
  const limit = Number(req.query.limit ?? 5)
  const { columns, rows } = atomhouse.query(
    `SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC LIMIT ${limit}`,
  )
  // IMPORTANT: `rows` is a 2D positional array and `columns` is `[{name, type}]` (NOT strings)!
  const customers = rows.map((r) =>
    Object.fromEntries(columns.map((c, i) => [typeof c === 'string' ? c : c.name, r[i]])),
  )
  return { customers }
}
```

- **Available globals**: `atomhouse.query(sql)`, `atomhouse.insert(table, obj)`, `atomhouse.insertMany(table, rows)` (single transaction), `atomhouse.update(table, pk, values)`, `atomhouse.delete(table, pk)`, `atomhouse.caller()` (`{id, email, display_name}`), `atomhouse.log(msg)`, `atomhouse.http`, `atomhouse.ai` (tasks only), `req` (`{method, path, query, body, user}`).
- **Unavailable**: `fetch`, filesystem, timers, `require`, env vars.
- **Safe permissions & dry-run testing**: functions run **as the caller** (enforcing row/column policies). `fn test` runs real reads and simulates writes under `suppressed_writes` without persisting.
- **Limits**: `timeout_ms` 100–5000 ms (default 2000; use `POST .../fn/{name}/tasks` + `GET /api/v1/workspaces/{ws}/tasks/{id}` or CLI `fn task start` / `fn task status` for up to 5m async tasks), 32 MiB memory, 256 KiB source, 100 log lines.

## 2. External APIs (`atomhouse.http`)

Never put API keys in browser JS. Bind a named connection on a site (`site connection set ... --auth-secret-env VAR`) and call it from a JS function:

```js
function handler(req) {
  const res = atomhouse.http.request('weather', {
    method: 'GET',
    path: '/v1/forecast',
    query: { city: req.query.city || 'beijing' },
  })
  return res.ok ? res.json : { error: 'upstream failed', status: res.status }
}
```

- Shorthands: `atomhouse.http.get(conn, path, opts)` / `atomhouse.http.post(conn, path, body, opts)`.
- Supported auth: `bearer`, `header`, `basic`, `query`. Secrets never reach the page or logs.
- Relative `path` only (starting with `/`); max 5 calls/sync request (20/task), 2 MiB response, public `https` hosts only (private/loopback IPs blocked, no redirects).

## 3. Triggers (`fn trigger create | list | delete`)

Run a function automatically without an external scheduler:
- `schedule`: `--kind schedule --interval-secs N` (floor 300s below Pro, 30s on Pro+)
- `calendar`: `--kind calendar --at HH:MM [--weekday 0..6 | --month-day 1..31]`
- `table_change`: `--kind table_change --table T --events insert|update|delete|any`

> **Security pitfall:** Triggers have **no caller** (`atomhouse.caller()` is empty), so `{user_id}` row filters do **not** apply and `atomhouse.query` / `update` / `delete` see **every user's rows**. Always filter explicitly using the row payload in `req.body` (e.g. `req.body.id` and `req.body.owner_id`).

## 4. Private Object Storage vs Site Files

| | Object storage (`object put/get/list/delete`) | Site files (`site upload`) |
|---|---|---|
| Access | Per-object ACL (`app`, `private`, `users`, `roles`) + app permissions (see [access.md](access.md)) | **Anyone with the site URL** |
| Use for | User uploads, receipts, avatars, private reports | HTML, JS, CSS, public assets |

Text uses UTF-8; binary uses base64 (`atomhouse.mjs object put` detects automatically, `--out` decodes on download).

Put user files in objects, not as base64/BLOB columns in the table: keep the object key and its metadata in the row. See [data.md](data.md) → "Binary files".
