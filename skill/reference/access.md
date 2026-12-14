# Access Control, App Roles, Invitations & Errors

Read this when an app has multiple users, needs row/column scoping, or returns permission errors.

## 1. Workspace Roles vs App Roles

- **Workspace `owner` / `admin`**: can create/update apps, manage members, define/assign/revoke app roles, deploy functions, publish/upload sites, and review access requests.
- **Workspace `member`**: can only use apps where granted an app role; cannot create apps, deploy functions, publish sites, run DDL, or manage roles (`403`).
- **Built-in app roles**: `admin` and `member`. Both read and write **every** table by default — if members should only see their own rows or a subset of columns, define a narrower custom role *before* approving access requests. Note: `fn deploy`, `site publish/upload`, and DDL require workspace `owner`/`admin` (or app `admin` role); custom narrow roles return `403`.

## 2. Defining & Assigning Scoped App Roles

Use `owner_id` / `{user_id}` in tables rather than email (emails can be reassigned; `user_id` cannot). Any table not listed in a custom role is hidden from its holders.

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# Define a scoped role (row filter + column allowlist)
node "$CLI" app role set reader -a my-app --description "Read own notes only" \
  --json '{"tables":[{"table":"notes","can_read":true,"can_write":false,"read_filter":"owner_id = {user_id}","read_columns":["id","title","created_at"]}]}'

# List roles, assign, or revoke (by --email, --atom-id, or --user-id)
node "$CLI" app role list -a my-app
node "$CLI" app role assign reader -a my-app --email alice@example.com
node "$CLI" app role revoke -a my-app --email alice@example.com
```

> **Pitfalls:**
> - `app role assign` **only grants or replaces** a role — it **never revokes** access. Never run `assign admin` to clean up; use `app role revoke` (and `workspace member remove` to remove workspace membership).
> - If a column referenced by `read_filter` (`owner_id = {user_id}`) is `NULL`, the row matches nobody. Ensure inserts/triggers populate `owner_id` (`NOT NULL`).

### Object Storage Security (App-Level, Not Row-Level)

> **Warning:** `GET /objects/{key}` checks **app-level** access only — it has **no** row-level filter. Any signed-in app member who knows or guesses another user's `key` can download it.
> - **Safe pattern 1 (unguessable keys):** store objects under random UUID keys (e.g. `uploads/${crypto.randomUUID()}-${ext}`) rather than predictable `uploads/${row_id}.pdf`.
> - **Safe pattern 2 (owner-checked proxy):** return objects through a JS function (`fn call` / `POST /fn/{name}`) that verifies `owner_id === atomhouse.caller().user_id` before calling `atomhouse.objects.get(key)`.

## 3. Access Requests & Invitations

```bash
# Review pending access requests (as workspace owner/admin)
node "$CLI" app access list -a my-app --status pending
node "$CLI" app access review <request-id> -a my-app --approve --note "Welcome"
# Request access (as a member without access)
node "$CLI" app access request -a my-app --capability read --reason "Need dashboard access"
```

To add an existing user to the workspace via CLI: `node "$CLI" workspace member add --atom-id <id> --role member` (or `--email`). To invite a new user (REST endpoint): `POST /api/v1/workspaces/{ws}/invitations` with `{"email":"...","role":"member"}` (or `{"role":"member"}` for a single-use 8-character invite code), optionally with `"app":{"app":"my-app","role":"reader"}`.

## 4. Verifying Permissions with a Test Account

Borrow the workspace's throwaway test account (30m lease) to verify sign-in and role scoping, then clean up **in order** (`app role revoke` → `workspace member remove` → `workspace test-account return`):

```bash
node "$CLI" workspace test-account borrow [-w <ws>]
# Run commands as a separate account without touching the primary token:
printf '%s' "$TEST_TOKEN" | node "$CLI" token set --account test
node "$CLI" whoami --account test   # prints account.id, atom_id, email
# Clean up before returning:
node "$CLI" app role revoke -a my-app --atom-id <test-atom-id>
node "$CLI" workspace member remove --atom-id <test-atom-id> [-w <ws>]
node "$CLI" workspace test-account return [-w <ws>]
```

## 5. Common HTTP / MCP Errors

| Code | Meaning | Typical Fix |
|---|---|---|
| `401` | Missing/expired token or session | Run `login` + `claim`, or check `credentials: 'include'` |
| `403` | Insufficient workspace/app role, or `x-csrf-token` missing on browser write | Assign narrower/appropriate role, or include `x-csrf-token` |
| `404` | Unknown app, table, site, or release | Check `workspace info` and `table list -a <app>` |
| `409` | Slug/key conflict or duplicate primary key | Use a distinct slug or `table update` instead of `insert` |
| `422` | Validation error (schema, SQL syntax, missing required arg) | Run `table describe` and check types/constraints |
| `429` | Rate limit or quota exceeded | Back off and retry |
