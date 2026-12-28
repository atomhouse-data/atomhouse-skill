# Troubleshooting

Run the built-in self-check first whenever a command or auth flow fails:

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"
node "$CLI" doctor --base-url https://atomhouse.cn
```

`doctor` reports `node_version`, `skill_version`, `base_url`, `origin_match`, `health_ok`, and `auth_ok` as JSON (never prints your token).

## Common Issues

| Error / Symptom | Likely Cause | Fix |
|---|---|---|
| `node: command not found` or `Node.js 14+ is required` | Node missing or too old | Use [mcp-fallback.md](mcp-fallback.md) (Remote MCP or `curl`). |
| `401 Unauthorized` / `expired session` | Token revoked or expired | Run `node "$CLI" connect --base-url <BASE_URL>` to re-authorize (or refresh `ATOMHOUSE_TOKEN`). |
| `401` on a public (no-login) site | Site is public but has no `guest` role or in-app sign-in entry | Define a minimal `guest` role for anonymous read/submit and/or add an in-app sign-in button redirecting to `/api/v1/site-auth`; see [access.md](access.md) and [rest-api.md](rest-api.md). |
| `stored token ... is bound to X, not Y` | Switching between `.cn`, `.cloud`, or self-hosted | Run `node "$CLI" connect --base-url <Y>` (automatically clears the old token for that account). |
| `403` on an app or table | Missing app role (new apps have no default `member` role) or disabled member | Check `app role list -a <app>` and assign an explicit role via `app role set` / `app role assign`; see [access.md](access.md). |
| `403` / CSRF mismatch on browser `POST`/`PATCH`/`DELETE` | Missing or stale `x-csrf-token` header | Read the `*_csrf` cookie and send it as `x-csrf-token` with `credentials: 'include'`; see [rest-api.md](rest-api.md). |
| `claim` returns `pending` | User hasn't clicked Approve yet, or brief click-to-claim race | `claim` waits 3s once by default. If still pending, resend the **same** link and stop; do not call `login` again. |
| `claim` returns `expired` | Device code (~10 min TTL) expired | Run `node "$CLI" connect --base-url <BASE_URL>` for a new link and send it visibly. |
| `claim` returns `consumed` | Code was already claimed | Run `node "$CLI" whoami` first to check if you are already signed in. |
| `claim` returns IP mismatch (`403`) | `connect`/`login` and `claim` came from different egress IPs | Re-run `connect` and `claim` from the same network/IP. |
| `unknown tool "..."` | Older self-hosted server lacks that optional capability | Run `node "$CLI" capabilities` to see what this server supports. |
| Windows `curl.exe` `CRYPT_E_REVOCATION_OFFLINE` | Schannel revocation check blocked | Use `Invoke-WebRequest` or `curl --ssl-no-revoke` (never `-k`). |
| `upgrade` leaves stale version in host UI | Host runtime keeps a separate skill registry | Refresh the host registry copy (e.g. Antigravity `save_skill`) or check `_meta.json` / `_skillhub_meta.json`. |
