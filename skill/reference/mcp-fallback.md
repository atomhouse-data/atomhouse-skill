# MCP fallback

Use an existing authorized AtomHouse MCP connection if CLI execution is unavailable (no terminal, script access or Node 14+). Verify the selected account and deployment first. Use `tools/list` and inspect the target tool schema. Carry workspace, app, site and release explicitly. If draft targeting is unavailable, stop before writing. Never fall back to live. If neither tool is available, explain the missing connection. Shell examples below require terminal access.

## 1. Preferred: Native Remote MCP

If your agent client supports Remote MCP over HTTP, connect directly to:

- **Endpoint**: `https://atomhouse.cn/api/v1/mcp`
- **Header**: `Authorization: Bearer <ATOMHOUSE_TOKEN>`

```json
{
  "mcpServers": {
    "atomhouse": {
      "url": "https://atomhouse.cn/api/v1/mcp",
      "headers": {
        "Authorization": "Bearer ${ATOMHOUSE_TOKEN}"
      }
    }
  }
}
```

Obtain `<ATOMHOUSE_TOKEN>` using the device flow below (or copy an existing session/PAT token into the client's secret store). Call `tools/list` to discover the exact tools supported by the server instance.

## 2. Credential & Device Flow (`curl`)

> **Windows note:** if `curl.exe` fails with `CRYPT_E_REVOCATION_OFFLINE`, use `Invoke-WebRequest` with TLS verification enabled.

Use the trusted deployment origin throughout. These shell examples require a private local execution channel. If raw responses or headers would be exposed in the chat, use a secure client instead. Never send tokens, passwords or device codes to the person. Check an existing token first:

```bash
curl -s https://atomhouse.cn/api/v1/auth/me -H "Authorization: Bearer $ATOMHOUSE_TOKEN"
# 200 -> returns user + workspaces summary; confirm user.email with the person
# 401 -> run the device flow below
```

Storage: prefer the OS keychain or agent vault; otherwise store in `~/.atomhouse_cfg/credentials/<account>.token` (`chmod 600`), never inside the skill directory or repo.

```bash
# 1. Request an authorization link (single call, never open silently)
device_response=$(curl -sS -X POST https://atomhouse.cn/api/v1/auth/device \
  -H 'content-type: application/json' \
  -d '{"client_name":"atomhouse-agent"}')
# With jq, extract only the public approval fields:
printf '%s' "$device_response" | jq '{user_code, verification_uri_complete, show_this_to_the_person}'
unset device_response
```

2. Send `show_this_to_the_person` in the user's language as the final visible chat
reply. On older servers use `[点击这里打开 AtomHouse 授权](VERIFICATION_URI_COMPLETE)`
with the complete URL and public `user_code`. Ask for “已授权” / “Approved”.
Do **not** echo or log `device_code`. End this turn without polling or opening the link.
3. Only after the user replies, exchange once using the **public `user_code`** (from the same IP). If pending, reshow the same link and stop. Save the token privately without displaying it.

```bash
claim_response=$(curl -sS -X POST https://atomhouse.cn/api/v1/auth/device/token \
  -H 'content-type: application/json' \
  -d '{"user_code":"<USER-CODE>","wait_seconds":0}')
# jq displays only status. Keep the approved token in the private process environment.
printf '%s' "$claim_response" | jq '{status, error}'
if token=$(printf '%s' "$claim_response" | jq -er '.access_token | select(type == "string" and length > 0)'); then
  export ATOMHOUSE_TOKEN="$token"
fi
unset token claim_response
```

The approved response returns `access_token`, `user` (including `atom_id`), and `workspaces` summary (`slug`, `name`, `role`, `app_count`).

To end a session, call `POST /api/v1/auth/logout` with the bearer token and delete the token file.

## 3. Calling `/api/v1/mcp` via `curl` (Fallback)

Select the same workspace and app throughout. Inspect each tool schema for release support. If drafting, stop when a required tool lacks `release` support. Never silently retry on live. Use `tools/list` dynamically instead of relying on a hardcoded tool list (servers may enable different optional capabilities):

```bash
# Discover available tools & schemas
curl -s -X POST https://atomhouse.cn/api/v1/mcp \
  -H "Authorization: Bearer $ATOMHOUSE_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'

# Invoke a tool (discovery only: bootstrap summary. Prefer a scoped resource tool for a known app)
curl -s -X POST https://atomhouse.cn/api/v1/mcp \
  -H "Authorization: Bearer $ATOMHOUSE_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"bootstrap","arguments":{"detail":"summary"}}}'
```
