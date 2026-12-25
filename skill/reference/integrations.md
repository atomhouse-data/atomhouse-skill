# External Data Integrations ("集成")

> **Load strictly on demand:** Read this document ONLY when the user asks to sync data from an
> external database, REST API, message queue, SaaS/ERP app (e.g. Feishu Bitable, Jushuitan ERP),
> inbound webhook, or on-premises Edge Agent into AtomHouse tables.

## 1. Prerequisites & Plan Gate

- Requires **App Admin** (`ManageApps`) permission in the target app.
- Plan gating on hosted SaaS: **Personal Pro+** or **active Team / Enterprise organization** (self-hosted has no plan gate). Check `integration presets -a <app>` (`allowed: true|false`).
- Always prefer `--secrets-file <path>` (or `--data-file`) over inline `--secrets` so credentials do not leak into shell history or process lists.
- Create or verify the destination DuckDB table first (or design its columns from `integration conn discover`).

## 2. Supported Connector Categories

Run `node "$CLI" integration presets -a <app>` to inspect exact `config_schema`, `secret_schema`, and `source_schema` for the instance:

| Category | Built-in Connectors (`--kind`) |
|---|---|
| **Database (`database`)** | `postgres`, `mysql`, `sqlserver`, `oracle`, `clickhouse` (read-only table picker or read-only `SELECT`/`WITH` `custom_sql`) |
| **API (`api`)** | `http` (generic REST API with auth, pagination, `SinceParam` / `TimeWindow` incremental), plus inbound **Webhook** (`--webhook`) |
| **App / SaaS (`app`)** | `preset:feishu-bitable`, `preset:jushuitan-orders`, and any declarative presets registered on the server |
| **Message Queue (`mq`)** | Reserved for streaming/MQ connectors when enabled on the server |

## 3. Recommended End-to-End CLI Workflow

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# 1. Inspect available connectors & JSON schemas
node "$CLI" integration presets -a myapp

# 2. Create a data connection (put passwords/keys in a chmod-600 secrets file)
cat > /tmp/pg-secrets.json <<'EOF'
{"password":"<db-password>"}
EOF
node "$CLI" integration conn create -a myapp \
  --kind postgres --name "ERP Prod ReadOnly" \
  --config '{"host":"db.example.com","port":5432,"database":"erp","user":"readonly","ssl_mode":"require"}' \
  --secrets-file /tmp/pg-secrets.json

# 3. Verify connectivity & discover tables/resources (returns PKs & column types)
node "$CLI" integration conn test <conn-id> -a myapp
node "$CLI" integration conn discover <conn-id> -a myapp

# 4. (Optional) Reuse workspace AI config to generate field mapping or QuickJS script
#    Automatically pulls sample rows, inspects target table, validates JS in QuickJS, and returns dry-run preview.
node "$CLI" integration ai-mapping -a myapp \
  --mode config \
  --connection <conn-id> \
  --source '{"schema":"public","table":"orders","pk_column":"id","cursor_column":"updated_at","sync_strategy":"incremental","lookback_secs":60}' \
  --target orders --pk id \
  --instruction "按语义映射字段、手机号脱敏、金额转数值"

# Or generate a QuickJS batch transform script (`function transform(batch)`)
node "$CLI" integration ai-mapping -a myapp \
  --mode script \
  --connection <conn-id> \
  --source '{"schema":"public","table":"orders","pk_column":"id"}' \
  --target orders --pk id \
  --instruction "过滤已取消订单、金额分转元、手机号脱敏"

# 5. Dry-run preview before creating/updating a task (zero writes to DuckDB)
node "$CLI" integration preview -a myapp \
  --connection <conn-id> \
  --source '{"schema":"public","table":"orders","pk_column":"id","sync_strategy":"full"}' \
  --mapping-file ./mapping.json --pk id --limit 10

# 6. Create the sync task (starts paused/draft so you can verify safely)
node "$CLI" integration task create -a myapp \
  --name "Sync ERP Orders" \
  --connection <conn-id> \
  --target orders \
  --write-mode upsert --pk id --version-col updated_at \
  --source '{"schema":"public","table":"orders","pk_column":"id","cursor_column":"updated_at","sync_strategy":"incremental","lookback_secs":60}' \
  --schedule '{"mode":"cron","cron":"*/15 * * * *","tz":"Asia/Shanghai"}' \
  --mapping-file ./mapping.json

# 7. Enable, run immediately, and monitor runs / dead letters
node "$CLI" integration task enable <task-id> -a myapp
node "$CLI" integration task run <task-id> -a myapp
node "$CLI" integration task runs <task-id> -a myapp --limit 10
node "$CLI" integration task dlq <task-id> -a myapp --limit 20
node "$CLI" integration task replay <task-id> -a myapp --all
```

## 4. Full vs Incremental Sync & Idempotency

- **Full sync (`"sync_strategy": "full"`)**: reads the full source table/window on each run; combine with `--write-mode upsert --pk <pk>` for idempotent overwrites.
- **Incremental sync (`"sync_strategy": "incremental"`)**: tracks a monotonic cursor (`cursor_column` for DBs, `SinceParam`/`TimeWindow` for APIs/ERPs) and rewinds by `lookback_secs` (default `60`) to absorb clock skew and late commits; pair with `--write-mode upsert --pk <pk> --version-col <cursor_col>` so older out-of-order rows never overwrite newer rows.
- **Re-sync from scratch**: run `integration task refull <task-id> -a <app>` (resets cursor and re-syncs all rows idempotently; add `--truncate` only if you intentionally want to clear the target table first).
- **Schedules (`--schedule`)**:
  - Manual only: `{"mode":"manual"}`
  - Fixed interval (≥ 30s): `{"interval_secs":300}`
  - 5-field Cron (`Asia/Shanghai`): `{"mode":"cron","cron":"*/5 * * * *","tz":"Asia/Shanghai"}`

## 5. Data Mapping & Sandboxed QuickJS Scripts

`--mapping-file` accepts either a JSON `MappingConfig` (`*.json`) or a raw JS script (`*.js`, auto-wrapped as `mode: "script"`):

- **Declarative config (`mode: "config"`)**:
  ```json
  {
    "mode": "config",
    "fields": [
      { "source": "order_id", "target": "id", "transform": "to_string", "required": true },
      { "source": "$.buyer.phone", "target": "phone", "transform": "mask_phone" },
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
node "$CLI" integration task create -a myapp --webhook \
  --name "Order Webhook" --target orders --pk id \
  --webhook-auth hmac_sha256 --mapping-file ./mapping.json
node "$CLI" integration task enable <task-id> -a myapp
node "$CLI" integration task rotate-secret <task-id> -a myapp   # 24h dual-key grace period

# On-prem Edge Agent (for private/intranet DBs & APIs behind a firewall)
node "$CLI" integration agent create "Factory Intranet" -a myapp   # prints one-time ahe_... token
# Start the agent inside the private network (never exposes inbound ports):
#   atomhouse integrator --mode edge --api-url https://atomhouse.cn --token <ahe_...>
# Then bind a connection to it via `--agent <agent-id>`:
node "$CLI" integration conn create -a myapp --kind mysql --name "Intranet MySQL" \
  --agent <agent-id> --config '{"host":"10.0.1.15","port":3306,"database":"mes","user":"ro"}' \
  --secrets-file /tmp/mysql-secrets.json
node "$CLI" integration agent revoke <agent-id> -a myapp
```
