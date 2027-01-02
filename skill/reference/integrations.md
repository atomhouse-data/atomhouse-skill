# External Data Integrations ("集成")

> **Load strictly on demand:** Read this document ONLY when the user asks to sync data from an
> external database, REST API, message queue, SaaS/ERP app (e.g. Feishu Bitable, Jushuitan ERP),
> inbound webhook, or on-premises Edge Agent into AtomHouse tables.

## 1. Prerequisites & Plan Gate

- Requires workspace management permission for apps (`ManageApps`). Use the selected workspace with `-w WS`. Integration changes and runs are live even when the app has a draft.
- Plan gating on hosted SaaS: **Personal Pro+** or **active Team / Enterprise organization** (self-hosted has no plan gate). Check `integration presets -a <app>` (`allowed: true|false`).
- Use `--secrets-file` with a restricted file outside the project. Never echo credentials, one-time tokens or secrets in chat.
- Create or verify the destination DuckDB table first (or design its columns from `integration conn discover`).

## 2. Supported Connector Categories

Run `node "$CLI" integration presets -w WS -a <app>` to inspect exact `config_schema`, `secret_schema`, and `source_schema` for the instance:

| Category | Built-in Connectors (`--kind`) |
|---|---|
| **Database (`database`)** | `postgres`, `mysql`, `sqlserver`, `oracle`, `clickhouse` (read-only table picker or read-only `SELECT`/`WITH` `custom_sql`) |
| **API (`api`)** | `http` (generic REST API with auth, pagination, `SinceParam` / `TimeWindow` incremental), plus inbound **Webhook** (`--webhook`) |
| **App / SaaS (`app`)** | `preset:feishu-bitable`, `preset:jushuitan-orders`, and any declarative presets registered on the server |
| **Message Queue (`mq`)** | Reserved for streaming/MQ connectors when enabled on the server |

## 3. Pull workflow

Use the connector kind returned by presets for both the connection and the task. Replace the sample workspace and app, and set CONN_ID and TASK_ID from each create response. Use only the steps needed. Review the destination key, field types, mapping and schedule with the user before enabling writes. AI mapping can send sample values to the configured provider. Use approved or de-identified samples.

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# 1. Inspect available connectors & JSON schemas
node "$CLI" integration presets -w WS -a myapp

# 2. PG_SECRETS_FILE points to a private JSON file with a password field.
# This example assumes an existing orders table with id, updated_at, phone and amount.

node "$CLI" integration conn create -w WS -a myapp \
  --kind postgres --name "ERP Prod ReadOnly" \
  --config '{"host":"db.example.com","port":5432,"database":"erp","user":"readonly","ssl_mode":"require"}' \
  --secrets-file "$PG_SECRETS_FILE"

# 3. Verify connectivity & discover tables/resources (returns PKs & column types)
node "$CLI" integration conn test "$CONN_ID" -w WS -a myapp
node "$CLI" integration conn discover "$CONN_ID" -w WS -a myapp

# 4. (Optional) Reuse workspace AI config to generate field mapping or QuickJS script
#    Automatically pulls sample rows, inspects target table, validates JS in QuickJS, and returns dry-run preview.
node "$CLI" integration ai-mapping -w WS -a myapp \
  --mode config \
  --connection "$CONN_ID" \
  --source '{"schema":"public","table":"orders","pk_column":"id","cursor_column":"updated_at","sync_strategy":"incremental","lookback_secs":60}' \
  --target orders --pk id \
  --instruction "按语义映射字段、手机号脱敏、金额转数值"

# Or generate a QuickJS batch transform script (`function transform(batch)`)
node "$CLI" integration ai-mapping -w WS -a myapp \
  --mode script \
  --connection "$CONN_ID" \
  --source '{"schema":"public","table":"orders","pk_column":"id"}' \
  --target orders --pk id \
  --instruction "过滤已取消订单、金额分转元、手机号脱敏"

# 5. Save the reviewed mapping object as mapping.json. Preview reads the source without writing target rows.
node "$CLI" integration preview -w WS -a myapp \
  --connection "$CONN_ID" \
  --source '{"schema":"public","table":"orders","pk_column":"id","sync_strategy":"full"}' \
  --mapping-file ./mapping.json --pk id --limit 10

# 6. Create the sync task (starts in draft so you can verify safely)
node "$CLI" integration task create -w WS -a myapp \
  --kind postgres --name "Sync ERP Orders" \
  --connection "$CONN_ID" \
  --target orders \
  --write-mode upsert --pk id --version-col updated_at \
  --source '{"schema":"public","table":"orders","pk_column":"id","cursor_column":"updated_at","sync_strategy":"incremental","lookback_secs":60}' \
  --schedule '{"mode":"cron","cron":"*/15 * * * *","tz":"Asia/Shanghai"}' \
  --mapping-file ./mapping.json

```

### Activate only after reviewing the preview

Enabling starts the schedule. A manual run also writes to the target. Skip the manual run if a scheduled run has already started.

```bash
node "$CLI" integration task enable "$TASK_ID" -w WS -a myapp
node "$CLI" integration task run "$TASK_ID" -w WS -a myapp
node "$CLI" integration task runs "$TASK_ID" -w WS -a myapp --limit 10
node "$CLI" integration task dlq "$TASK_ID" -w WS -a myapp --limit 20
# Separately, only after fixing the cause, replay selected failed rows:
# node "$CLI" integration task replay "$TASK_ID" -w WS -a myapp --ids ID1,ID2
```

## 4. Full vs Incremental Sync & Idempotency

- **Full sync (`"sync_strategy": "full"`)**: reads the full source table/window on each run; combine with `--write-mode upsert --pk <pk>` for idempotent overwrites.
- **Incremental sync (`"sync_strategy": "incremental"`)**: tracks a monotonic cursor (`cursor_column` for DBs, `SinceParam`/`TimeWindow` for APIs/ERPs) and rewinds by `lookback_secs` (default `60`) to absorb clock skew and late commits; pair with `--write-mode upsert --pk <pk> --version-col <cursor_col>` so older out-of-order rows never overwrite newer rows.
- **Re-sync from scratch**: run `integration task refull "$TASK_ID" -a <app>` (resets the cursor. Append mode can duplicate rows. Use `--truncate` only with explicit approval to clear the target table first).
- **Schedules (`--schedule`)**:
  - Manual only: `{"mode":"manual"}`
  - Fixed interval (≥ 30s): `{"interval_secs":300}`
  - 5-field cron (`Asia/Shanghai`): `{"mode":"cron","cron":"*/5 * * * *","tz":"Asia/Shanghai"}`

## 5. Data Mapping & Sandboxed QuickJS Scripts

`--mapping-file` accepts either a JSON `MappingConfig` (`*.json`) or a raw JS script (`*.js`, auto-wrapped as `mode: "script"`):

- **Declarative config (`mode: "config"`)**:
  ```json
  {
    "mode": "config",
    "fields": [
      { "source": "id", "target": "id", "transform": "none", "required": true },
      { "source": "updated_at", "target": "updated_at", "transform": "none" },
      { "source": "buyer.phone", "target": "phone", "transform": "mask_phone" },
      { "source": "amount", "target": "amount", "transform": "to_number", "default_value": 0 }
    ]
  }
  ```
  Supported built-in transforms: `none`, `trim`, `to_number`, `to_int`, `to_bool`, `to_string`, `to_json`, `parse_time` (arg: chrono format), `epoch_ms_to_ts`, `join_field` (arg: `key:sep`), `mask_phone`, `mask_id_card`, `sha256`.

- **QuickJS script (`mode: "script"`)**:
  Pure in-memory sandbox (16 MiB RAM, no network/fs/DB). Must define `function transform(batch)` returning `{ schema, records }`.
  Built-in `ah` helpers: `rename`, `filter`, `mapRecords`, `pick`, `omit`, `get`, `toNumber`, `toInt`, `toBoolean`, `toDate`, `coerce`, `concat`, `lookup`, `index`, `joinField`, `maskPhone`, `maskIdCard`, plus `host.log(...)`.
  ```js
  function transform(batch) {
    var b = ah.filter(batch, function (r) { return r.fields.status !== "cancelled"; });
    b = ah.mapRecords(b, function (r) {
      r.fields.amount = ah.toNumber(r.fields.cents) / 100;
      r.fields.phone = ah.maskPhone(r.fields.phone);
      return r;
    });
    return b;
  }
  ```

## 6. Inbound Webhooks & On-Prem Edge Agents

```bash
# Inbound Webhook task (returns one-time webhook_secret & webhook_path)
node "$CLI" integration task create -w WS -a myapp --webhook \
  --name "Order Webhook" --target orders --pk id \
  --webhook-auth hmac_sha256 --mapping-file ./mapping.json
node "$CLI" integration task enable "$TASK_ID" -w WS -a myapp
# Optional maintenance operation, not part of setup:
# node "$CLI" integration task rotate-secret "$TASK_ID" -w WS -a myapp

# On-prem Edge Agent (for private/intranet DBs & APIs behind a firewall)
node "$CLI" integration agent create "Factory Intranet" -w WS -a myapp   # prints one-time ahe_... token
# Start the agent inside the private network (never exposes inbound ports):
# Supply ATOMHOUSE_INTEGRATOR_TOKEN via a protected service environment.
atomhouse-integrator --mode edge --api-url https://atomhouse.cn
# Then bind a connection to it via `--agent "$AGENT_ID"`:
node "$CLI" integration conn create -w WS -a myapp --kind mysql --name "Intranet MySQL" \
  --agent "$AGENT_ID" --config '{"host":"10.0.1.15","port":3306,"database":"mes","user":"ro"}' \
  --secrets-file "$MYSQL_SECRETS_FILE"
# Only when retiring an agent, after migrating its connections:
# node "$CLI" integration agent revoke "$AGENT_ID" -w WS -a myapp
```
