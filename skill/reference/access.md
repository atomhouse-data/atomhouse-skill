# Access Control, App Roles, Invitations & Errors

Read this when an app has multiple users, needs row/column scoping, or returns permission errors.

## 1. Workspace Roles vs App Roles

- Workspace owners and admins manage membership, schema, apps, releases and deployment. These management rights do not automatically grant access to every app's rows. Check the caller's app role too.
- An active workspace member needs an app role to use that app. An app's built-in `admin` covers all its tables, but cannot turn a workspace member into a workspace administrator. Do not grant it just to resolve a 403.
- New apps have no built-in `member`. Before inviting ordinary users or enabling automatic joining, create or reuse a least-privilege role. An owner-only app need not have a placeholder role. Role updates replace permissions, so inspect the current grants first.

## 2. Defining & Assigning Scoped App Roles

Examples below are independent. Reuse the same explicit workspace on every command. Use `owner_id` / `{user_id}` in tables rather than email (emails can be reassigned; `user_id` cannot). Any table not listed in a custom role is hidden from its holders.

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# Define a scoped role (row filter + column allowlist; pass --label for localized display names, e.g. Chinese)
node "$CLI" app role set reader -a myapp --label '{"zh":"只读成员","en":"Reader"}' --description "Read own notes only" \
  --json '{"tables":[{"table":"notes","can_read":true,"can_write":false,"read_filter":"owner_id = {user_id}","read_columns":["id","title","created_at"]}]}'

# List roles, assign, revoke, or delete (create roles first; `admin` cannot be deleted)
node "$CLI" app role list -a myapp
node "$CLI" app role assign reader -a myapp --email alice@example.com
node "$CLI" app role revoke -a myapp --email alice@example.com
node "$CLI" app role delete reader -a myapp
```

> **Pitfalls:**
> - **Create the role before using it.** `app role assign` only accepts a role that already exists. New apps have only `admin`; there is no default `member`. Leaving an app with only `admin` leaves no non-admin role for invitations or site auto-approve — create at least one (e.g. `user`, `member`, `reader`, `editor`) before sharing with ordinary users. Skip placeholder roles for owner-only or backend-only apps.
> - `app role assign` **only grants or replaces** a role — it **never revokes** access. Never run `assign admin` to clean up; use `app role revoke` (and `workspace member remove` to remove workspace membership).
> - If a column referenced by `read_filter` (`owner_id = {user_id}`) is `NULL`, the row matches nobody. Ensure inserts/triggers populate `owner_id` (`NOT NULL`).

### Public site, Guest role & In-app sign-in

Keep internal/personal sites **private (login-required)** by default. When an app genuinely needs to be public (such as a public portal, catalog, showcase, or public submission form), you may request public (no-login) site access. Once a site is public, **explicitly configure how visitors access data** so pages don't hit unhandled `401` errors:

1. **Private site (default)** — only signed-in, authorized users can open the site; do **not** create `guest`.
2. **Public site + in-app sign-in (`site-auth`, no `guest`)** — anyone can open the landing/public UI, and signed-in actions redirect via `https://<instance>/api/v1/site-auth?return=${encodeURIComponent(location.href)}` (check `/api/v1/auth/me` on load).
3. **Public site + `guest` role (optionally with in-app sign-in)** — create a `guest` role with minimal table permissions for anonymous browsing (`can_read: true`) or public form submission (`can_read: false, can_write: true`), and add an in-app `site-auth` sign-in button if visitors also need personal/member features.

Public site access, automatic joining after sign-in, and anonymous data access are separate decisions. Public access exposes the page. Automatic joining grants a selected role to signed-in users. Neither requires granting anonymous data access. Keep approval or invitations for restricted audiences. Confirm before changing any of these settings.

A role named **`guest`** is the only role for unauthenticated visitors. Only the tables you grant are reachable, under the same row filters and column lists; `can_write: true` with `can_read: false` is allowed for public submission forms (insert only, never update or delete). The guest role cannot be assigned to a member.

`guest_ai` and `guest_functions` are separate, opt-in switches — keep both `false` unless the user explicitly asks to expose `/ai` or `/fn` to anonymous visitors:

```bash
# Minimal anonymous read/submit example (guest_ai & guest_functions stay off by default):
node "$CLI" app role set guest -a myapp \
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
node "$CLI" object put receipts/u1.pdf --file ./u1.pdf -a myapp --visibility private
node "$CLI" object acl receipts/u1.pdf -a myapp --visibility users --users alice01,bob@example.com
```

## 3. Access Requests & Invitations

```bash
# Review pending access requests (as workspace owner/admin)
node "$CLI" app access list -a myapp --status pending
node "$CLI" app access review "$REQUEST_ID" -a myapp --approve --note "Welcome"
# Request access (as a member without access)
node "$CLI" app access request -a myapp --capability read --reason "Need dashboard access"
```

To add an existing user to the workspace via CLI: `node "$CLI" workspace member add --atom-id <id> --role member` (or `--email`). For invitation codes use Workspace → Members → Manage invitation codes. For authorized console integrations the REST contract is `POST /api/v1/workspaces/{ws}/invitations` with `{"email":"...","role":"member"}` (or `{"role":"member"}` for an invitation code), optionally with `"app":{"app":"myapp","role":"reader"}`.

## 4. Verifying Permissions with a Test Account

Only borrow when a second identity is necessary. The lease returns **email, password, user_id, expires_at and lease_minutes**, not a bearer token. Handle the one-time password privately. Do not paste it into chat, pass it to `token set`, or put it in a command argument. Use an isolated browser profile and a supported test login. If you cannot sign in, mark that check unverified.

Use the original admin session for setup and cleanup. Replace `WS` and `TEST_ID` with the selected workspace and returned user_id. Grant only the required existing role for an authorized test. Track the grants you added.

```bash
node "$CLI" workspace test-account borrow -w WS
# Only if a temporary membership and role are required:
node "$CLI" workspace member add -w WS --user-id TEST_ID --role member
node "$CLI" app role assign reader -w WS -a myapp --user-id TEST_ID
```

Verify allowed and denied reads without writing production data. Always clean up, including on failure. Remove only the test grants you created, close the isolated session, clear any dedicated test credentials and return the lease using the original account.

```bash
node "$CLI" app role revoke -w WS -a myapp --user-id TEST_ID
node "$CLI" workspace member remove -w WS --user-id TEST_ID
node "$CLI" workspace test-account return -w WS
```

## 5. Common HTTP / MCP Errors

| Code | Meaning | Typical Fix |
|---|---|---|
| `401` | Missing/expired token or session | For the Agent follow [connection steps](../INSTALL.md). In the app check the user session and cookie or bearer flow. |
| `403` | Insufficient workspace/app role, or `x-csrf-token` missing on browser write | Assign narrower/appropriate role, or include `x-csrf-token` |
| `404` | Unknown app, table, site, or release | Check `workspace info` and `table list -a <app>` |
| `409` | Slug/key conflict or duplicate primary key | Use a distinct slug or `table update` instead of `insert` |
| `422` | Validation error (schema, SQL syntax, missing required arg) | Run `table describe` and check types/constraints |
| `429` | Rate limit or quota exceeded | Back off on temporary throttling. Check usage before retrying a quota failure. |
