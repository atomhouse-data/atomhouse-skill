# JS Functions, Triggers, `atomhouse.http` & Object Storage

Read this when writing server-side JS functions, scheduled/row triggers, external API proxies, or private object storage. (For AI inside functions, see [ai.md](ai.md).)

## 1. JS Functions (`fn deploy | test | call`)

```js
// draft: node "$CLI" fn deploy top-customers --file ./top.js -w WS -a shop --preview --release "$RELEASE_ID"
// test:   node "$CLI" fn test top-customers --file ./top.js -w WS -a shop --preview --release "$RELEASE_ID" --query '{"limit":"5"}'
// Note: prefer `function handler(req) { ... }` (works with leading comments/helpers).
// `export default` also works ONLY if it is the very first token in the file.
function handler(req) {
  const limit = Number(req.query?.limit ?? 5)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return { error: "Invalid limit" }
  const { columns, rows } = atomhouse.query(
    `SELECT customer, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC LIMIT ${limit}`,
  )
  // Rows are positional. Match each value with its column name.
  const customers = rows.map((r) =>
    Object.fromEntries(columns.map((c, i) => [typeof c === 'string' ? c : c.name, r[i]])),
  )
  return { customers }
}
```

- **Available globals**: `atomhouse.query(sql)`, `atomhouse.insert(table, obj)`, `atomhouse.insertMany(table, rows)` (single transaction), `atomhouse.update(table, pk, values)`, `atomhouse.delete(table, pk)`, `atomhouse.caller()` (`{id, email, display_name}`), `atomhouse.log(msg)`, `atomhouse.http`, `atomhouse.config.get`, `atomhouse.notify.send`, `atomhouse.pay` (`createOrder`, `queryOrder`), `atomhouse.ai` (AI-enabled tasks or triggers), `req` (`{method, path, query, body, user}`).
- **Unavailable**: `fetch`, filesystem, timers, `require`, env vars.
- **Safe permissions & dry-run testing**: HTTP functions default to caller permissions. With app service identity the function can read and write all rows and columns of this app while `req.user` identifies the HTTP caller. Authorize the operation explicitly and limit output fields. `fn test` runs real reads and simulates writes under `suppressed_writes` without persisting. It also simulates HTTP and AI calls. A dry run cannot verify an actual external response. `fn call` executes the function for real.
- **Limits**: `timeout_ms` 100–5000 ms (default 2000; use `POST .../fn/{name}/tasks` + `GET /api/v1/workspaces/{ws}/tasks/{id}` or CLI `fn task start` / `fn task status` for up to 5m async tasks), 32 MiB memory, 256 KiB source, 100 log lines.

### Function updates

Inspect `fn list -w WS -a APP` with the same release ID used for deployment. Check `method`, `timeout_ms`, `enabled`, `description`, `run_as` and AI tool settings. Obtain the current source from the project or console before editing. Source-only deployments preserve omitted settings in the target version on current servers. Verify again after deployment. Older servers may reset settings. If `run_as` or `enabled` is missing, verify in the console first and avoid overwriting an unknown or disabled handler.

Use `--run-as caller` or `--run-as service` only for an intended identity choice. New functions default to caller. Service identity requires explicit authorization checks in the handler, especially when `guest_functions` is enabled. CLI tests run under the agent account. Check actual HTTP role behavior separately.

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

External servers or ERP scripts that call AtomHouse can use a server credential configured by a human under 访问授权 → API 令牌 → 应用身份. It grants app-wide data access. Never request it in chat or put it in client code. For AI assistant access use normal skill authorization. For outbound robots use app configuration.

## 3. Triggers (`fn trigger create | list | delete`)

Run a function automatically without an external scheduler:
- `schedule`: `--kind schedule --interval-secs N` (use the workspace plan minimum, never below 30 seconds)
- `calendar`: `--kind calendar --at HH:MM [--weekday 0..6 | --month-day 1..31]`
- `table_change`: `--kind table_change --table T --events insert|update|delete|any`

> Scheduled and table-change triggers always use app service identity. They require no credential, inherit no writer permissions and have `req.user === null`. They can read and write all rows and columns within this app regardless of user policies. They cannot change schema or manage the workspace. For table changes, `req.body` contains `kind`, `table`, `event`, `row`, `before` and `after`. Use `req.body.row` (the previous row for a deletion) and validate the key and owner before acting. Restrict every write explicitly. A scheduled trigger has no changed row. Verify the actual trigger separately from a direct function call.

## 4. Private Object Storage vs Site Files

| | Object storage (`object put/get/list/delete`) | Site files (`site upload`) |
|---|---|---|
| Access | Per-object ACL (`app`, `private`, `users`, `roles`) + app permissions (see [access.md](access.md)) | Follows site access settings. Public sites expose assets to anyone with the URL. |
| Use for | User uploads, receipts, avatars, private reports | HTML, JS, CSS, public assets |

Text uses UTF-8; binary uses base64 (`atomhouse.mjs object put` detects automatically, `--out` decodes on download).

Put user files in objects, not as base64/BLOB columns in the table: keep the object key and its metadata in the row. See [data.md](data.md) → "Binary files".


## Application configuration and group robots (应用配置、企业微信、飞书、钉钉)

Use `node "$CLI" fn config -w WS -a shop` (MCP `list_app_config_keys`) to find existing keys and types. All versions of one app share configuration. Changes apply immediately and are independent of function releases. If the required key is missing, ask the user to create it under 应用 → 函数 → 应用配置 in the live console. Never request a webhook, signing secret or API key in chat or place one in JS.

- `atomhouse.config.get("SHOP_NAME")` returns a text string. Missing, secret and robot keys return `null`. Text is readable by all app functions. Use it only for non-sensitive data.
- `secret` entries support encrypted storage and replacement only. No raw secret getter exists.
- For a `wecom`, `feishu` or `dingtalk` key use `atomhouse.notify.send("ORDER_GROUP", "New order")`. The server handles credentials and signatures. Send only data authorized for this audience.

For an order insert trigger, save this as `alert.js` and replace the keys and fields with verified names.

```js
export default function (req) {
  const row = req.body?.row
  if (row?.id == null) throw new Error("Missing order id")
  const shop = atomhouse.config.get("SHOP_NAME") || "Store"
  return atomhouse.notify.send("ORDER_GROUP", shop + " received order " + row.id)
}
```

```sh
# Draft only. Substitute the verified draft ID in each command.
node "$CLI" fn list -w WS -a shop --preview --release "$RELEASE_ID"
node "$CLI" fn test send-sales -w WS -a shop --preview --release "$RELEASE_ID" --file alert.js --body '{"row":{"id":"A01"}}'
node "$CLI" fn deploy send-sales -w WS -a shop --preview --release "$RELEASE_ID" --file alert.js --method post --timeout-ms 5000
```

[Review and publish](releases.md#hand-off-for-review) only on approval. **Live only** — after the function is live and automatic delivery has been authorized, check for an existing trigger before creating one.

```sh
node "$CLI" fn trigger list send-sales -w WS -a shop
# Skip if already attached
node "$CLI" fn trigger create send-sales -w WS -a shop --kind table_change --table orders --events insert
```

Check function names before deployment to avoid replacing existing code. For preview, pass the same release to list/test/deploy. Create triggers only on live. A dry run reports message text in `suppressed_writes` without contacting the group. Live triggers and app managers can deliver. Preview and AI-tool runs cannot. Real sends require user authorization. Text is limited to 2048 UTF-8 bytes. Each robot allows a burst of 20 messages and replenishes one send every three seconds without automatic retry.

## In-app payments

Apps can accept payments using the workspace owner's own Alipay or WeChat Pay V3 merchant credentials (Phase 1 BYO Pay; private keys stay encrypted on the server). Configure merchant credentials under **Workspace → Payment Providers**, then enable payment for the target app under **App → Settings → Payment** before live calls.

- `atomhouse.pay.createOrder({ out_trade_no, amount_fen, subject, scene, openid?, return_url?, provider?, metadata? })` — creates a payment order (`amount_fen` in CNY cents).
- `atomhouse.pay.queryOrder(out_trade_no)` — queries order status from the platform record/provider.
- Derive the amount from trusted server-side prices and verify ownership before querying or fulfilling an order. Verify the payment status server-side and make fulfillment idempotent.
- Alipay supports `page`, `wap`, `native`. WeChat supports `native` and `jsapi` (requires `openid`). The optional `provider` is the configured provider name.
- Real order creation and status queries are blocked in preview on current servers. Queries can settle orders. Older servers may still call live providers, so never rely on `--release` alone for payment tests.
- Under `fn test`, calls to `atomhouse.pay` are simulated and recorded in `suppressed_writes` without hitting Alipay or WeChat Pay. The simulated response contains `out_trade_no`, `status: "pending"` and `simulated: true`. It provides no JSAPI `payment` parameters and cannot verify `wx.requestPayment`, merchant setup, callbacks or settlement.
- Never request merchant private keys, APIv3 keys or certificates in chat or embed them in JS code.
