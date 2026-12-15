# MCP Fallback (When Node 14+ Is Unavailable)

Use this document **only** if `node` is missing or older than Node 14. Otherwise, use `node <skill-dir>/scripts/atomhouse.mjs` as described in [SKILL.md](../SKILL.md).

## 1. Credential & Device Flow (`curl`)

> **Windows note:** if `curl.exe` fails with `CRYPT_E_REVOCATION_OFFLINE`, retry with `curl --ssl-no-revoke` (Windows Schannel only; never pass `-k`).

Every call needs `Authorization: Bearer <token>`. Probe what you already have first:

```bash
curl -s https://atomhouse.cn/api/v1/auth/me -H "Authorization: Bearer $ATOMHOUSE_TOKEN"
# 200 -> confirm user.email with the person
# 401 -> run the device flow below
```

Storage: prefer the OS keychain or agent vault; otherwise store in `~/.atomhouse_cfg/credentials/<account>.token` (`chmod 600`), never inside the skill directory or repo.

```bash
# 1. Request a device code (never run open_command silently)
curl -s -X POST https://atomhouse.cn/api/v1/auth/device \
  -H 'content-type: application/json' \
  -d '{"client_name":"atomhouse-agent"}'

# 2. Show verification_uri_complete on its own line as a bare link, plus user_code.

# 3. Poll until approved
curl -s -X POST https://atomhouse.cn/api/v1/auth/device/token \
  -H 'content-type: application/json' \
  -d '{"device_code":"<device_code>","wait_seconds":25}'
```

To end a session, call `POST /api/v1/auth/logout` with the bearer token and delete the token file.

## 2. Calling `/api/v1/mcp` Directly

```bash
# List tools & schemas
curl -s -X POST https://atomhouse.cn/api/v1/mcp \
  -H "Authorization: Bearer $ATOMHOUSE_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'

# Invoke a tool (example: bootstrap)
curl -s -X POST https://atomhouse.cn/api/v1/mcp \
  -H "Authorization: Bearer $ATOMHOUSE_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"bootstrap","arguments":{"skill_version":"0.7.3"}}}'
```

If an MCP client is natively connected to `https://atomhouse.cn/api/v1/mcp` with `Authorization: Bearer <token>`, call the same tool names directly.

## 3. MCP Tool Index

- **Account & Workspace**: `bootstrap`, `query_workspace`, `test_account`, `return_test_account`
- **Apps & Roles**: `create_app`, `update_app`, `request_app_access`, `list_access_requests`, `review_access_request`, `set_app_role`, `assign_app_role`, `list_app_roles`
- **Data & Models**: `list_tables`, `describe_table`, `create_table`, `drop_table`, `read_rows`, `insert_rows`, `update_rows`, `delete_rows`, `query`, `create_model`, `list_models`
- **Objects**: `put_object`, `get_object`, `list_objects`, `delete_object`
- **Sites & Domains**: `publish_site`, `upload_site_file`, `site_status`, `unpublish_site`, `set_site_connect_origins`, `list_site_connections`, `set_site_connection`, `delete_site_connection`, `list_site_domains`, `add_site_domain`, `verify_site_domain`, `delete_site_domain`
- **Showcases**: `list_showcases`, `get_showcase`, `upsert_showcase`, `delete_showcase`, `upload_showcase_media`, `delete_showcase_media`
- **Functions & Releases**: `deploy_function`, `test_function`, `call_function`, `list_functions`, `set_function_tool`, `create_trigger`, `list_triggers`, `delete_trigger`, `list_releases`, `create_release`, `promote_release`, `discard_release`
- **AI Config**: `get_app_ai_config`, `set_app_ai_config`
