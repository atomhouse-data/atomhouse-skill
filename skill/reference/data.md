# Working with Data, DuckDB SQL, Models & CSV

## Read-only analysis

Use `sql -w WS -a APP` for one app. For multiple apps in the **same workspace**, owner/admin can use read-only `workspace query` against `app_<slug>.<table>`. For cross-app comparisons verify join keys, units and permissions in each app. Never change roles to make a report work. Cross-workspace queries must stay separate. Never expose raw customer data when totals suffice.

For a known table, a simple read such as `node "$CLI" sql "SELECT count(*) FROM orders" -w retail -a sales` needs no preliminary call. For joins, typed filters and aggregations, reuse a current schema from the same app and release or run `table describe` only for the tables in question. Recheck on a schema mismatch. Before altering an existing table, importing or writing rows, use `table describe` on the target in the correct live or draft context to verify the current schema and keys. Confirm the affected scope. Use supported table commands for row changes.

Example: compare each store's paid orders with refunds. Replace names after inspecting the actual schemas. Aggregate each side before joining to avoid multiplying rows. This measures events in the period, including refunds for earlier orders. Example assumes UTC timestamps and amounts in the same currency and unit.

```bash
node "$CLI" table describe orders -w retail -a sales
node "$CLI" table describe refunds -w retail -a returns
node "$CLI" workspace query "WITH paid AS (
 SELECT store_id, sum(amount) AS sales FROM app_sales.orders
 WHERE paid_at >= TIMESTAMP '2026-03-31 16:00:00' AND paid_at < TIMESTAMP '2026-04-30 16:00:00' GROUP BY store_id
), refunded AS (
 SELECT store_id, sum(amount) AS refunds FROM app_returns.refunds
 WHERE refunded_at >= TIMESTAMP '2026-03-31 16:00:00' AND refunded_at < TIMESTAMP '2026-04-30 16:00:00' GROUP BY store_id
) SELECT store_id, coalesce(sales,0) AS sales, coalesce(refunds,0) AS refunds
 FROM paid FULL OUTER JOIN refunded USING (store_id)" -w retail
```

### Reporting dates

- Use the requested timezone and fiscal calendar, then the business settings. If unknown, state the assumed timezone (Asia/Shanghai for a mainland China business, otherwise UTC). Clarify before reporting if the choice materially changes a decision. Inspect the timestamp type, storage timezone, business event and data freshness.
- “本月” and “今年” for actuals run from the calendar period start to the observation time. “全年” means the entire named calendar year unless fiscal reporting is requested. Label incomplete actuals through the cutoff, with plans and forecasts separate. “近 7 天” defaults to today and six preceding local dates, distinct from a rolling 168 hours.
- Compute local boundaries outside SQL with timezone-aware tools, convert each boundary separately to the stored time basis, and use `>= start AND < end`. April 2026 in Asia/Shanghai is the UTC range shown above. State timezone, interval, filters and units with the result. Check totals and unmatched keys before drawing conclusions.

## 1. Dates & DuckDB SQL Rules

For the default configuration, avoid SQL that needs optional extensions (`icu` is absent). Four exact idioms are rewritten automatically: `current_date`, `today()`, `CAST(now() AS DATE)`, `date_trunc('day', now())`. Any other expression on `now()` (which is `TIMESTAMP WITH TIME ZONE`) fails unless cast to `TIMESTAMP` first:

```sql
SELECT CAST(now() AS TIMESTAMP) - INTERVAL 1 DAY
SELECT date_diff('day', CAST('2026-10-01' AS DATE), CAST(now() AS TIMESTAMP))
SELECT strftime(created_at, '%Y-%m-%d') AS day FROM t   -- substr() does NOT accept TIMESTAMP
```

- Store dates as `DATE` or `YYYY-MM-DD` text, not raw `now()`.
- **`SUM` returns string `Hugeint`**: `SUM(int_col)` serializes as text (`"21"`), while `COUNT` is a number. Cast in SQL (`CAST(SUM(x) AS BIGINT)`) or convert with `Number(...)` in JS.
- **`GROUP BY` is strict**: every non-aggregated selected column must appear in `GROUP BY`.

## 2. Column Defaults & Unique Constraints

- **`default` is raw SQL**, not a JSON literal: string defaults must include single quotes inside JSON (`"default": "'idea'"`, `"default": "CAST(strftime(now(), '%Y-%m-%d') AS DATE)"`). Bare `"idea"` fails with `Binder Error`.
- **Unique constraints**: set `"unique": true` on a column, `"unique_keys": [["org_id", "slug"]]` on the table, or run `CREATE UNIQUE INDEX ...` via `sql`.

## 3. Saved Models (`table model create | list`)

Save a reusable read-only `SELECT` as a view (`SELECT * FROM in_stock`). Check draft compatibility before adding a view. Apps with unsupported definitions may not allow isolated drafts.

```bash
node "$CLI" table model create in_stock -w WS -a shop \
  --sql "SELECT id, wine_id FROM bottles WHERE status = 'in_stock'" --sources bottles
```

Models record their source tables so row/column policies still apply (restricted callers are refused rather than bypassing policies).

## 4. Sorting & Filtering (`table read` vs REST `GET .../rows`)

| | CLI `table read` / MCP `read_rows` | Browser REST `GET .../rows` |
|---|---|---|
| Sort | `--sort '[{"column":"created_at","desc":true}]'` | `?order=created_at:desc,name:asc` |
| Filter | `--filters '[{"column":"status","op":"eq","value":"open"}]'` | `?filter=status:eq:open,total:gte:100` |
| Count | `--count` | `?count=true` |

CLI filter ops: `eq ne gt gte lt lte contains starts_with in is_null is_not_null`.

## 5. CSV Bulk Import / Export (REST Multipart)

Use `table insert` for small Agent-managed batches. The following multipart endpoints (field `file`) are for authorized app or console code. Preview columns and types first. Retrying an append can duplicate rows.
- Preview: `POST /api/v1/workspaces/{ws}/apps/{app}/import/preview?table=entries`
- Import into existing table: `POST /api/v1/workspaces/{ws}/apps/{app}/import?table=entries` (appends; no dedupe)
- Create table from CSV header: `POST /api/v1/workspaces/{ws}/apps/{app}/import?table=entries&create=true`
- Export CSV (row-policy scoped): `GET /api/v1/workspaces/{ws}/apps/{app}/tables/{table}/export?format=csv`

## 6. Binary files: object storage, not table columns

Store images, audio, video, PDFs and other binary attachments with `object put ... --file` and
keep a reference in the row: an object `key` plus the metadata you need to query (content
type, size, sha256, owner, created_at). Do **not** put the bytes in DuckDB as a base64
`VARCHAR`, a `BLOB`, or a table of `data_b64` chunks.

- Base64 adds roughly one third to the original size. Avoid moving file contents through SQL results.
- The object store is built for files and keeps their per-object ACL (`app`, `private`,
  `users`, `roles` — see [access.md](access.md)); the row only needs to say which key.
- A browser upload uses multipart `POST /objects?key=...`; save the returned key in the row.
  If you need to process the bytes, read the object (CLI `object get --out`, or the app API)
  and stream/parse it outside the query.

```bash
node "$CLI" object put photos/photo-123.jpg -w WS --file ./photo.jpg \
  -a myapp --content-type image/jpeg
# INSERT INTO photos (owner_id, key, content_type, size) VALUES (...)
node "$CLI" object get photos/photo-123.jpg -w WS -a myapp --out ./photo.jpg
```

## 7. Limits

Page size, response size, upload limits and query timeout depend on the deployment. Page through rows with a stable sort and offset. Check the actual number returned and any truncation flag. Use server-side aggregates for reports and verify counts before calling an export complete.
