# atomhouse — working with data

## Dates

This build refuses to load DuckDB extensions — loading one is network access plus code execution —
so the functions that ship inside `icu` are absent. Before a query reaches the engine, four exact
idioms are rewritten:

| Written | Becomes |
|---|---|
| `current_date` | `CAST(strftime(now(), '%Y-%m-%d') AS DATE)` |
| `today()` | same |
| `CAST(now() AS DATE)` | `CAST(CAST(now() AS TIMESTAMP) AS DATE)` |
| `date_trunc('day', now())` | `date_trunc('day', CAST(now() AS TIMESTAMP))` |

**It matches those four spellings, not expressions.** `CAST(now() - INTERVAL 30 DAY AS DATE)` is
not rewritten and fails. The rewrite is also skipped inside string literals and comments, so a
column named `today` is left alone.

The underlying problem the rewrite works around is a type: `now()` is `TIMESTAMP WITH TIME ZONE`,
which supports neither arithmetic nor a cast to DATE. Cast it to `TIMESTAMP` first:

```sql
SELECT CAST(now() AS TIMESTAMP) - INTERVAL 1 DAY      -- yesterday, same time
SELECT date_diff('day', CAST('2026-10-01' AS DATE), CAST(now() AS TIMESTAMP))  -- days since
SELECT strftime(now(), '%Y-%m-%d')                    -- today as text
```

Passing a zoned timestamp straight to `date_diff` gives **`500 internal error`**, not a wrong
number — it reaches for the missing `icu` overload. The `CAST(... AS TIMESTAMP)` above is what
avoids it.

If you store a date, store it as `DATE` or as text `YYYY-MM-DD`, not as `now()`. A zoned timestamp
in a column cannot be compared with a literal date, and that failure appears at read time, far from
the insert that caused it.

## SQL

`POST /query` runs in DuckDB, which does not coerce types for you. Two mistakes it will not
forgive:

**Types.** Formatting a timestamp as if it were text is the usual form:

```sql
-- no: substr() has no TIMESTAMP overload
SELECT substr(created_at, 1, 10) FROM t;

-- yes
SELECT CAST(created_at AS DATE) AS day FROM t;
SELECT strftime(created_at, '%Y-%m-%d') AS day FROM t;
```

**An aggregate can come back as a string.** DuckDB's `SUM` over an integer column is a `HUGEINT`,
wider than JSON's number type, so it is serialised as text — while `COUNT` is a plain integer:

```json
{ "columns": [{"name":"total","type_name":"Hugeint"},{"name":"n","type_name":"Bigint"}],
  "rows": [["21", 2]] }
```

`total + 1` in JavaScript is `"211"`, not `22`. The page does not error and the number is wrong on
screen, which is the worst combination. Either cast in SQL (`CAST(SUM(x) AS BIGINT)`) or convert on
arrival (`Number(row.total)`); do not add two aggregate values without one of them.

Read the column list before writing aggregates, and join only through columns that exist — `GET /tables/{table}` (or `describe_table`) names every column and its type. The live schema is not inlined in these documents, so fetch it before writing SQL.

**Grouping.** Every column you select must either be aggregated or named in `GROUP BY` — DuckDB refuses the query rather than picking a value for you:

```sql
-- no: `name` is neither grouped nor aggregated
SELECT w.name, COUNT(*) c FROM bottles b
JOIN wines w ON w.id = b.wine_id GROUP BY b.wine_id;

-- yes: group by what you select
SELECT w.name, COUNT(*) c FROM bottles b
JOIN wines w ON w.id = b.wine_id GROUP BY w.name;

-- also fine: `c` is an alias for an aggregate
SELECT w.name, COUNT(*) AS c FROM bottles b
JOIN wines w ON w.id = b.wine_id GROUP BY w.name HAVING COUNT(*) <= 2;
```

Two things that catch people here:

- Grouping by an id is not the same as grouping by the columns you selected. `GROUP BY b.wine_id` with `SELECT w.name` fails even though the id is unique.
- A `HAVING` clause filters groups, so it may use an aggregate or a grouped column — not an ungrouped one.

## Models: a saved view over one or more tables

When a shape is used more than once — a filtered subset, a join with a computed column — save it as a model instead of repeating the SQL. A model is a read-only view, queried exactly like a table.

```http
POST /api/v1/workspaces/{ws}/apps/{app}/models
{"name": "in_stock", "title": "In-stock bottles",
"definition": "SELECT id, wine_id FROM bottles WHERE status = 'in_stock'"}
```

Then `SELECT * FROM in_stock` works in `/query`, and `GET /tables/in_stock` describes it.

- The `definition` must be **one SELECT** over this app's tables. Anything else is refused; a model is not a place to run DDL.
- The **tables it reads are recorded** when it is created. That is what lets row and column policies still apply: a caller whose access is restricted on a base table is refused the model, rather than shown rows the policy hid. A view is opaque to the SQL rewriter, so this refusal is the protection.
- Models are read-only. Writes go to the table, never to the model.

## Column defaults in `create_app` / `create_table`

The `default` field is a **SQL expression inserted into the DDL**, not a JSON value that the
platform quotes for you. This distinction is the source of the `Binder Error: DEFAULT value cannot
contain column names` error: a bare `idea` is parsed as a column name.

```json
{"name": "status", "type": "VARCHAR", "default": "'idea'"}
```

- **String literal:** put SQL single quotes *inside* the JSON string: `"default": "'idea'"`.
  Writing `"default": "idea"` produces `DEFAULT idea`, which DuckDB treats as a column.
- **Current date:** use a complete expression, e.g.
  `"default": "CAST(strftime(now(), '%Y-%m-%d') AS DATE)"`.
  `now()` alone is an expression too; it is valid only when the column type accepts its
  timestamp result. Prefer the explicit cast for a `DATE`.
- **No default:** omit `default` and include the value in the table's seed `rows`, or send it on
  insert. This avoids depending on SQL-expression syntax in the tool call.

`default` is not a place for a JSON object, a JSON boolean, or an unquoted string. It is raw SQL,
so keep it to the documented expressions above.

## Unique constraints & indexes

To prevent duplicate rows on non-primary-key columns when creating a table with `create_table` or `create_app`:

- **Single column:** set `"unique": true` on that column object.
- **Composite (multi-column):** pass `"unique_keys": [["org_id", "slug"]]` at the table level.
- **Existing table:** run `CREATE UNIQUE INDEX idx_name ON {schema}.{table} (col1, col2)` via `query`.

## Reading rows: sorting and filtering

The two interfaces name these differently, and both have been guessed wrong:

| | MCP `read_rows` | REST `GET .../rows` |
|---|---|---|
| sort | `sort`, an array of objects | `order`, a string |
| filter | `filters`, an array of objects | `filter`, a string |

**MCP** — structured, one object per condition:

```json
{"app": "shop", "table": "orders",
 "sort":    [{"column": "created_at", "desc": true}],
 "filters": [{"column": "status", "op": "eq", "value": "open"},
             {"column": "total",  "op": "gte", "value": 100}],
 "limit": 50}
```

`op` is one of `eq ne gt gte lt lte contains starts_with in is_null is_not_null`.
There is no `order` argument and no `filter` (singular) argument; passing either is silently
ignored, which is why a wrong sort looks like a wrong result set rather than an error.

**REST** — one string each:

```
GET /api/v1/workspaces/{ws}/apps/{app}/tables/{table}/rows
      ?order=created_at:desc,name:asc
      &filter=status:eq:open,total:gte:100
      &limit=50&offset=0
```

`order` is `column:asc|desc`, comma-separated for several. `filter` is `column:op:value`,
comma-separated for several; a value containing a comma is fine when it is inside brackets —
`id:in:(1,2,3)` is one condition, not two.

`count=true` returns the total alongside the page, which is what a pager needs.

## CSV: bulk load, and what it will not do

For a few hundred rows use `insert_rows`. For a file a person hands you, use CSV import — it is one multipart request instead of a thousand JSON ones.

```
# Preview first: it parses and reports without writing anything.
POST /apps/{app}/import/preview?table=entries   (multipart, field `file`)
-> { "columns": ["mood","note"], "rows": [["happy","…"]], "total_lines": 2 }

# Then import into an existing table.
POST /apps/{app}/import?table=entries            (multipart, field `file`)
-> { "table": "entries", "rows_imported": 1, "created": false }

# Or create the table from the header row.
POST /apps/{app}/import?table=students&create=true
-> { "table": "students", "rows_imported": 2, "created": true }
```


1. **Both endpoints are multipart**, with the table in the query string and the file in a field named `file`. Sending JSON gets you "missing field table".
2. **A missing table is refused**, not created. The error says so — `pass create=true to create it` — and `create=true` infers column types from the values.
3. **It appends.** Importing the same file twice inserts it twice; there is no dedupe. If a re-run is possible, delete the rows first or import into a temp table and merge.
4. **Column names come from the header row** and must match the table's columns. A typo is a validation error naming the column, not a silent null.

Export is the mirror: `GET /apps/{app}/tables/{table}/export?format=csv` streams the table back. It obeys row policies, so a restricted caller exports only what they can see, and it refuses rather than truncating when the result would exceed the response limit.

## Sizes and limits

These are refused with a clear code, not silently truncated:

| Operation | Limit | Code |
|---|---|---|
| Rows one table may **hold** | the plan's `max_rows_per_table` (10k free → 1M flagship), checked when a write would cross it | `limit_exceeded` |
| `read_rows` page size | `ATOMHOUSE_MAX_PAGE_SIZE` (500); page with `offset` for the rest. With no `order`, rows are ordered by primary key, so pages neither repeat nor skip | — |
| `query` / export rows returned | **no row cap** — only `ATOMHOUSE_MAX_RESPONSE_BYTES`, and an over-large response is cut and reports `truncated` | — |
| Upload (`/objects`, `/import`) | `ATOMHOUSE_MAX_UPLOAD_BYTES` (64 MiB) | `limit_exceeded` |
| Function source | 256 KiB | `validation` |
| Statement runtime | `ATOMHOUSE_SQL_TIMEOUT_MS` (15 s) | `limit_exceeded` or `timeout` |

**A query is not a page.** It returns what the table holds, and the row ceiling is capacity,
enforced on writes — so reading a 500k-row table is a large response, not a refused one. Watch
`truncated`; when it is set, the answer was cut by bytes, and the fix is to aggregate or page
rather than to re-run the same statement.
