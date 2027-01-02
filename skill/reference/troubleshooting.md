# Troubleshooting

For connection problems check the intended deployment and account. For a validation error, inspect the command arguments first.

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"
node "$CLI" doctor --base-url https://atomhouse.cn
```

`doctor` reports `node_version`, `skill_version`, `base_url`, `origin_match`, `health_ok`, and `auth_ok` as JSON (never prints your token).

Read `profile` as the local account alias and `user` as the signed-in identity. For compatibility `account` can be either a name or a user object. An unsuccessful `doctor` still exits with code 1. Use `status` and `next_action` before retrying.

- `login_required` or `session_expired` means connect once or refresh a headless environment token. `approval_pending` means wait for the existing confirmation.
- Installer `doctor` can also report `installation_missing` or `duplicate_installation`. Inspect the selected scope and real paths before making changes.
- `profile_mismatch` means verify the deployment and profile. Check `context show` before switching.
- `network_error` or `auth_check_failed` means investigate connectivity before logging in again. `access_denied` requires checking permissions.

## Common Issues

| Error / Symptom | Likely Cause | Fix |
|---|---|---|
| `node: command not found` or `Node.js 14+ is required` | Node missing or too old | Use [mcp-fallback.md](mcp-fallback.md) (Remote MCP or `curl`). |
| `401 Unauthorized` / `expired session` | Token revoked or expired | Run `node "$CLI" connect --base-url <BASE_URL>` to re-authorize (or refresh `ATOMHOUSE_TOKEN`). |
| `401` on a public (no-login) site | Site is public but has no `guest` role or in-app sign-in entry | Check whether sign-in is intended. Only configure a minimal `guest` role with authorization; see [access.md](access.md) and [rest-api.md](rest-api.md). |
| `stored token ... is bound to X, not Y` | Switching between `.cn`, `.cloud`, or self-hosted | Verify the intended deployment. Use a separate `--account NAME` for a second origin. Switching an existing account can clear its previous token. |
| `403` on an app or table | Missing app role (new apps have no default `member` role) or disabled member | Check `app role list -a <app>` and request access from the owner. Only assign a role with authorization; see [access.md](access.md). |
| `403` / CSRF mismatch on browser `POST`/`PATCH`/`DELETE` (including `POST /fn/*` reads) | Missing, unprefixed, or stale `x-csrf-token` header | Prefer `/_atomhouse/sdk.js`. If using raw `fetch`, read `__Host-atomhouse_csrf` first (falling back to `atomhouse_csrf`), send `x-csrf-token` with `credentials: 'include'`, and refresh `/api/v1/auth/me` once when `error.details.reason === "csrf"`. See [rest-api.md](rest-api.md). |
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

Since 0.17.1, authenticated `connect`, `whoami` and `workspace info` send the installed version and only report available updates. They never download or replace skill files. On older clients that support it, pass `--no-upgrade` to prevent an automatic update.

## Version check failed

If an operation returns `SKILL_UPGRADE_REQUIRED`, stop that operation and tell the user which version is required if known. Keep the current account and deployment. Only upgrade with explicit user authorization. Do not start another login or switch tools to bypass the restriction.

If `upgrade` reports `Skill version mismatch`, the instance advertises a different version from the downloaded ZIP. No files were installed. Retry after the instance has synchronized its release files.

`upgrade --check` is read-only. If it fails with `Cannot verify the server skill version`, or an older CLI reports `latest: null` alongside `update_available: false`, the update status is **unknown**. Report that verification failed. Check the selected origin, network and proxy settings with `doctor`, then retry the check. Only report that no newer version is available when both versions are known and the successful check returns `update_available: false`.
Run `upgrade` only for an intended update on the chosen origin. Re-read updated instructions before continuing.
