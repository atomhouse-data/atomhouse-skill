# Troubleshooting

For connection problems check the intended deployment and account. For a validation error, inspect the command arguments first.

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
| `401` on a public (no-login) site | Site is public but has no `guest` role or in-app sign-in entry | Check whether sign-in is intended. Only configure a minimal `guest` role with authorization; see [access.md](access.md) and [rest-api.md](rest-api.md). |
| `stored token ... is bound to X, not Y` | Switching between `.cn`, `.cloud`, or self-hosted | Verify the intended deployment. Use a separate `--account NAME` for a second origin. Switching an existing account can clear its previous token. |
| `403` on an app or table | Missing app role (new apps have no default `member` role) or disabled member | Check `app role list -a <app>` and request access from the owner. Only assign a role with authorization; see [access.md](access.md). |
| `403` / CSRF mismatch on browser `POST`/`PATCH`/`DELETE` | Missing or stale `x-csrf-token` header | Read the `*_csrf` cookie and send it as `x-csrf-token` with `credentials: 'include'`; see [rest-api.md](rest-api.md). |
| `claim` returns `pending` | User hasn't clicked Approve yet, or brief click-to-claim race | `claim` waits 3s once by default. If still pending, resend the **same** link and stop; do not call `login` again. |
| `claim` returns `expired` | Device code (~10 min TTL) expired | Run `node "$CLI" connect --base-url <BASE_URL>` for a new link and send it visibly. |
| `claim` returns `consumed` | Code was already claimed | Run `node "$CLI" whoami` first to check if you are already signed in. |
| `claim` returns IP mismatch (`403`) | `connect`/`login` and `claim` came from different egress IPs | Restore the original egress, then retry the original code after approval. Request a new code only after confirmed expiry or an explicit request. |
| `unknown tool "..."` | Older self-hosted server lacks that optional capability | Run `node "$CLI" capabilities` to see what this server supports. |
| Windows `curl.exe` `CRYPT_E_REVOCATION_OFFLINE` | Schannel revocation check blocked | Use `Invoke-WebRequest` with certificate checks enabled. |
| `upgrade` leaves stale version in host UI | Host runtime keeps a separate skill registry | Refresh the host registry copy (e.g. Antigravity `save_skill`) or check `_meta.json` / `_skillhub_meta.json`. |

## Browser works but Node times out

Check the configured instance and run the installed CLI's `doctor`. A failed health check may indicate DNS, TLS, firewall or proxy problems. Fix connectivity before asking for another code. If health succeeds and authentication fails, check the account and origin first.

When a trusted proxy is required, make sure the Agent process inherits HTTP_PROXY, HTTPS_PROXY and any NO_PROXY exclusions. On a [Node version supporting environment proxies](https://nodejs.org/api/cli.html#node_use_env_proxy1), opt in **before** starting Node. For POSIX shells:

```bash
NODE_USE_ENV_PROXY=1 node "$CLI" doctor --base-url https://atomhouse.cn
```

For PowerShell use `$env:NODE_USE_ENV_PROXY = "1"` before `node $CLI doctor`. Use the same environment for subsequent calls. Older Node releases may ignore the setting. Keep TLS checks enabled. Never paste proxy credentials into chat. The doctor fields `proxy_configured` and `node_use_env_proxy` report environment settings only, not whether traffic passed through a proxy.

## Which copy is running?

Inspect `skill_dir`, `skill_version` and `other_installations` from the installed script's `doctor`. It checks common user and project locations. Multiple agents can legitimately have separate copies. Compare versions, use the intended script's absolute path, and update only that copy. Refresh the host registry after an update. Don't delete other agents' installations.

Authenticated bootstrap via connect, whoami or workspace info can download and replace files when the server reports a newer version. The built-in development checkout guard normally skips auto-updates. Set ATOMHOUSE_NO_AUTO_UPGRADE=1 or pass --no-upgrade to suppress the download. This still sends the installed version. Run `upgrade --check` for a read-only version check. Run `upgrade` only for an intended update on the chosen origin. Re-read updated instructions before continuing.
