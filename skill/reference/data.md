# Working with Data, DuckDB SQL, Models & CSV

Read this only when writing complex DuckDB SQL, date math, column defaults, saved models, or CSV bulk import/export.

## 1. Dates & DuckDB SQL Rules

DuckDB in AtomHouse disables external extensions (`icu` is absent). Four exact idioms are rewritten automatically: `current_date`, `today()`, `CAST(now() AS DATE)`, `date_trunc('day', now())`. Any other expression on `now()` (which is `TIMESTAMP WITH TIME ZONE`) fails unless cast to `TIMESTAMP` first:

```sql
SELECT CAST(now() AS TIMESTAMP) - INTERVAL 1 DAY
SELECT date_diff('day', CAST('2026-10-01' AS DATE), CAST(now() AS TIMESTAMP))
SELECT strftime(created_at, '%Y-%m-%d') AS day FROM t   -- substr() does NOT accept TIMESTAMP
```

- Store dates as `DATE` or `YYYY-MM-DD` text, not raw `now()`.
- **`SUM` returns string `Hugeint`**: `SUM(int_col)` serializes as text (`"21"`), while `COUNT` is a number. Cast in SQL (`CAST(SUM(x) AS BIGINT)`) or convert with `Number(...)` in JS.
- **`GROUP BY` is strict**: every non-aggregated selected column must appear in `GROUP BY`. Always run `table describe <table> -a <app>` before writing SQL.

## 2. Column Defaults & Unique Constraints

- **`default` is raw SQL**, not a JSON literal: string defaults must include single quotes inside JSON (`"default": "'idea'"`, `"default": "CAST(strftime(now(), '%Y-%m-%d') AS DATE)"`). Bare `"idea"` fails with `Binder Error`.
- **Unique constraints**: set `"unique": true` on a column, `"unique_keys": [["org_id", "slug"]]` on the table, or run `CREATE UNIQUE INDEX ...` via `sql`.

## 3. Saved Models (`table model create | list`)

Save a reusable read-only `SELECT` as a view (`SELECT * FROM in_stock`):

```bash
node scripts/atomhouse.mjs table model create in_stock -a shop \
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

Use `table insert` for small batches; use REST multipart (`field: file`) for CSV files:
- Preview: `POST /api/v1/workspaces/{ws}/apps/{app}/import/preview?table=entries`
- Import into existing table: `POST /api/v1/workspaces/{ws}/apps/{app}/import?table=entries` (appends; no dedupe)
- Create table from CSV header: `POST /api/v1/workspaces/{ws}/apps/{app}/import?table=entries&create=true`
- Export CSV (row-policy scoped): `GET /api/v1/workspaces/{ws}/apps/{app}/tables/{table}/export?format=csv`

## 6. Limits

- `read_rows` max page: `500` (use `offset`).
- `query` / export: no row cap, capped by `ATOMHOUSE_MAX_RESPONSE_BYTES` (check `truncated` flag).
- Upload (`/objects`, `/import`): `64 MiB` (`limit_exceeded`).
- SQL statement timeout: `15 s`.
