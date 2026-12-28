# Access Control, App Roles, Invitations & Errors

Read this when an app has multiple users, needs row/column scoping, or returns permission errors.

## 1. Workspace Roles vs App Roles

- **Workspace `owner` / `admin`**: can create/update apps, manage members, define/assign/revoke app roles, deploy functions, publish/upload sites, and review access requests.
- **Workspace `member`**: can only use apps where granted an app role; cannot create apps, deploy functions, publish sites, run DDL, or manage roles (`403`).
- **Built-in app role**: only `admin`. It covers every table and cannot be deleted or redefined. A new app has **no default `member` role** — when building an app, **proactively create at least one non-admin user-facing role** (e.g. `user`, `member`, `editor`, `reader`, `staff`) with least-privilege table/row/column rules and a localized `--label`, so invitations, member assignments, and site auto-approve have a non-admin role ready. Define the rows and columns each role needs; a role that is not listed gets no tables by default. Note: `fn deploy`, `site publish/upload`, and DDL require workspace `owner`/`admin` (or app `admin` role); custom narrow roles return `403`.

## 2. Defining & Assigning Scoped App Roles

Use `owner_id` / `{user_id}` in tables rather than email (emails can be reassigned; `user_id` cannot). Any table not listed in a custom role is hidden from its holders.

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# Define a scoped role (row filter + column allowlist; pass --label for localized display names, e.g. Chinese)
node "$CLI" app role set reader -a my-app --label '{"zh":"只读成员","en":"Reader"}' --description "Read own notes only" \
  --json '{"tables":[{"table":"notes","can_read":true,"can_write":false,"read_filter":"owner_id = {user_id}","read_columns":["id","title","created_at"]}]}'

# List roles, assign, revoke, or delete (create roles first; `admin` cannot be deleted)
node "$CLI" app role list -a my-app
node "$CLI" app role assign reader -a my-app --email alice@example.com
node "$CLI" app role revoke -a my-app --email alice@example.com
node "$CLI" app role delete reader -a my-app
```

> **Pitfalls:**
> - **Create the role before using it.** `app role assign` only accepts a role that already exists. New apps have only `admin`; there is no default `member`. Leaving an app with only `admin` leaves no non-admin role for invitations or site auto-approve — create at least one (e.g. `user`, `member`, `reader`, `editor`) right after creating the app.
> - `app role assign` **only grants or replaces** a role — it **never revokes** access. Never run `assign admin` to clean up; use `app role revoke` (and `workspace member remove` to remove workspace membership).
> - If a column referenced by `read_filter` (`owner_id = {user_id}`) is `NULL`, the row matches nobody. Ensure inserts/triggers populate `owner_id` (`NOT NULL`).

### Public site, Guest role & In-app sign-in

Keep internal/personal sites **private (login-required)** by default. When an app genuinely needs to be public (such as a public portal, catalog, showcase, or public submission form), you may request public (no-login) site access. Once a site is public, **explicitly configure how visitors access data** so pages don't hit unhandled `401` errors:

1. **Private site (default)** — only signed-in, authorized users can open the site; do **not** create `guest`.
2. **Public site + in-app sign-in (`site-auth`, no `guest`)** — anyone can open the landing/public UI, and signed-in actions redirect via `https://<instance>/api/v1/site-auth?return=${encodeURIComponent(location.href)}` (check `/api/v1/auth/me` on load).
3. **Public site + `guest` role (optionally with in-app sign-in)** — create a `guest` role with minimal table permissions for anonymous browsing (`can_read: true`) or public form submission (`can_read: false, can_write: true`), and add an in-app `site-auth` sign-in button if visitors also need personal/member features.

A role named **`guest`** is the only role for unauthenticated visitors. Only the tables you grant are reachable, under the same row filters and column lists; `can_write: true` with `can_read: false` is allowed for public submission forms (insert only, never update or delete). The guest role cannot be assigned to a member.

`guest_ai` and `guest_functions` are separate, opt-in switches — keep both `false` unless the user explicitly asks to expose `/ai` or `/fn` to anonymous visitors:

```bash
# Minimal anonymous read/submit example (guest_ai & guest_functions stay off by default):
node "$CLI" app role set guest -a my-app \
  --json '{"tables":[
    {"table":"posts","can_read":true,"can_write":false,"read_filter":"published = true"},
    {"table":"leads","can_read":false,"can_write":true}
  ]}'
```

- `guest_ai: true` → anonymous `POST .../ai` is accepted, using the workspace-configured model (visitors cannot choose a model).
- `guest_functions: true` → anonymous `POST .../fn/{name}` is accepted.
- Both default to `false`; omit a flag when updating the role to leave it unchanged. They apply only to the role named `guest`.
- The guest's table permissions still apply inside AI tools and functions: row filters and readable columns hold, inserts are allowed where `can_write`, but updates and deletes are refused.
- Anonymous API calls need **no** `Authorization` header or cookie. They are rate-limited per visitor IP. Without the guest role (or the relevant switch) the endpoint answers `401 authentication required`.

### Object Storage ACL (`owner_id` + `visibility`)

Every stored object carries `owner_id`, `visibility` (`app` | `private` | `users` | `roles`), `allowed_users`, and `allowed_roles`:
- **`app`** (default): all app members with read access can list and download.
- **`private`**: only `owner_id` and workspace/app `admin` can read, overwrite, delete, or change ACL.
- **`users`**: `owner_id`, admins, and listed `allowed_users` (`user_id`, `atom_id`, or `email` resolved to `user_id`) can read; only owner/admin can overwrite/delete/update ACL.
- **`roles`**: `owner_id`, admins, and members holding any role in `allowed_roles` can read.

```bash
node "$CLI" object put receipts/u1.pdf --file ./u1.pdf -a my-app --visibility private
node "$CLI" object acl receipts/u1.pdf -a my-app --visibility users --users alice01,bob@example.com
```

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

Borrow the workspace's throwaway test account (30m lease) to verify sign-in and role scoping, then clean up **in order** (`app role revoke` → `workspace member remove` → `token clear` → `workspace test-account return`):

> **Mandatory cleanup:** The test account is shared and reused by subsequent sessions. After finishing debugging/verification, you **must** revoke every app role you granted it, remove it from workspace membership, clear any temporary CLI token, and return the test account — never leave leftover roles or memberships behind.

```bash
node "$CLI" workspace test-account borrow [-w <ws>]
# Run commands as a separate account without touching the primary token:
printf '%s' "$TEST_TOKEN" | node "$CLI" token set --account test
node "$CLI" whoami --account test   # prints account.id, atom_id, email
# Clean up before returning (required):
node "$CLI" app role revoke -a my-app --atom-id <test-atom-id>
node "$CLI" workspace member remove --atom-id <test-atom-id> [-w <ws>]
node "$CLI" token clear --account test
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
