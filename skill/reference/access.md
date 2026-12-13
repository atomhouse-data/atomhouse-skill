# atomhouse — identity, access and errors

## The app's own identity

**`machine_credential` gives the app an identity of its own** — for calls the app makes as
itself: from a server you host, or a job that talks to REST or MCP. The name is the point: it is
for a machine, and it is not how a person's request is evaluated.

It is **not** how a signed-in user's requests are evaluated. Those run as that user's cookie, and
that is what makes an `{user_id}` row filter mean anything. A static page cannot keep this secret,
and a function cannot read it, so **if there is no server-side consumer, do not mint one.**

Inside `create_app`'s arguments:

```json
"machine_credential": { "name": "runtime", "role": "member" }
```

`role` is `member` — the only role a credential may hold; `ttl_secs` is optional. The response carries
`machine_credential.secret`, an `atomhouse_app_…` value **shown once and never again**. It is scoped to this one app: another app's
data is refused rather than redirected, and it can never create apps.

**Roles do not narrow it.** Measured on this build: a table whose role filtered one person's rows
returned that person's row and **both rows to the app credential**. The credential *is* the app, so
it is exempt by design — and that is why an app-credential read never proves a filter works.

**What it can do, measured:** it reads and writes rows (`insert_rows`, `update_rows` both
succeed). It cannot change the schema — `create_table` answers `role member cannot perform ddl`.
So a credential is bounded by *not owning the shape of the data*, not by being read-only.

That combination — writes, and no row filter it can fail — is why it belongs on a server and
nowhere a page or a browser can reach.

## Permissions

Accounts are global. Your role comes from `bootstrap`, not from this document.

| Workspace role | Use apps | Write rows | Change an app's schema | Grant access | Audit |
|---|---|---|---|---|---|
| member | only with an app role | **yes** | no | no | no |
| admin | only with an app role | yes | **yes** | yes | yes |
| owner | only with an app role | yes | **yes** | yes | yes |
| disabled | no | no | no | no | no |

Four roles, and that is the whole list. An unknown name is treated as `member`.

**Nobody reaches an app without an app role — administrators included.** Creating an app puts you
in its `admin` role, which is how the creator can open it. If an app is misconfigured, the way back
is to change somebody's *workspace* role, not to rely on an override that no longer exists.

`disabled` is a switch, not a deletion: the person stays in the workspace, keeps their history, and
every call answers `403`. They cannot ask for access again until an admin re-enables them.

### Roles inside one app

Being in a role is the **only** way into an app. There is no separate grant: two answers to "may
this person use this app" meant one could say yes and the other no. Every app starts with two
roles:

- **`admin`** — reads and writes every table. It cannot be deleted or narrowed: it is the one role
  that must keep working, or an app's shape becomes unchangeable. Every table you create is added
  to it, so it stays complete. You can add and remove people freely.
- **`member`** — starts able to read and write everything, and is meant to be **narrowed**. Each
  table you create is added to it automatically, so the default keeps working as the app grows.

**No role grants a table it does not list** — not even `admin`. One rule, and "not listed" always
means "not allowed", which is easier to reason about than an implicit "everything" that a role's
list silently overrides.

An app role governs **tables and data only**. To express something finer, create a role:

```
set_app_role     { app, name: "borrower", tables: [
                     { table: "books", can_read: true,  can_write: false },
                     { table: "loans", can_read: true,  can_write: true,
                       write_filter: "borrower_id = {user_id}" } ] }
assign_app_role  { app, atom_id: "alice01", role: "borrower" }
list_app_roles   { app }
```

`assign_app_role` names the person with `user_id` or `atom_id` — the two handles every member
listing returns — or with `email` if you already know it. It answers with the id and the atom ID,
never the address.

- **A table not listed is a table the role cannot touch.** A custom role therefore does not
  silently gain tables created later — unlike `member`, whose list is maintained for you.
- **Read and write filters are separate** (`read_filter`, `write_filter`), and `{user_id}`,
  `{email}`, `{role}`, `{workspace}` are substituted per caller. A write filter applies to newly
  created rows too, not only edits.

  | Placeholder | Resolves to |
  |---|---|
  | `{user_id}` | the caller's account id — **key rows on this** |
  | `{email}` | the caller's address — for display, not for ownership |
  | `{role}` | the caller's role **identifier** in this app (the slug, not the human-readable label) |
  | `{workspace}` | the workspace slug |

  `{role}` is the identifier, never the label: a filter compares stored data, and a translated
  label would change with the reader's language — two readers of the same row would disagree about
  what it says. Use it to make a row visible to one role only: `audience = {role}`.
- **Key rows on `{user_id}` and nothing else.** The account id is the only identity that is both
  permanent and unique: an address can be changed or handed to somebody else, a phone number is
  reassigned by the carrier, and the atom id is a display handle rather than a key. Store the
  caller's `user_id` in an id column — `owner_id`, `borrower_id` — and filter on that column.
  `{email}` is substituted too, but an owning column of addresses makes the row follow the
  address, which is how somebody ends up reading another person's data after a rename.
- **Write needs read.** A role that may change a table must be able to see it.
- **One role serves everybody with their own rows.** The placeholders are per caller, so a single
  role using `owner_id = {user_id}` gives each holder their own slice. Do not create a role per
  person — that is what the filter is for.
- **Assigning a role admits to the app, not to the workspace.** The account must already be a
  member; `assign_app_role` refuses one that is not.

### Asking for a role

An access request may name an app role the asker wants:

```json
POST /api/v1/workspaces/{ws}/apps/{app}/requests
{"capability": "read", "reason": "parent of a pupil", "role": "parent"}
```

The role must already exist; otherwise the request is refused. The name is stored on the request
and the approval screen preselects it. Leaving it out leaves the choice to the reviewer, whose
defaults are `reader` for `read` and `member` for `write`. Repeating a pending request updates its
reason and requested role.

### Approving an access request

An approval can name an existing app role:

```json
PATCH /api/v1/workspaces/{ws}/apps/{app}/requests/{id}
{"status": "approved", "note": "optional", "role": "reader"}
```

- `role` is optional; it must already exist in this app.
- Omitted: a `read` request gets `reader`, a `write` request gets `member`.
- The default `read` path creates `reader` only when it was not deliberately deleted. If an operator
  deleted `reader`, a default `read` approval fails; pass another existing role or recreate it.
- Approval never creates an app role when `role` is explicit.
- The workspace membership added by `join_workspace` is always `member`; an approval cannot grant
  workspace `owner` or `admin`.
- The app permission page reviews its own app only. The workspace access page reviews every app.

### Who may grant access

Creating a role and assigning people to it needs **manage access** — workspace `owner` or `admin`.
A plain `member` gets `403 role member cannot perform manage_access`.

That is the wall a page runs into: a page served to an ordinary member cannot create roles or
assign them, no matter which endpoints it calls. Two ways through, and the first is the one to
build:

### Deciding what to draw: `GET …/apps/{app}/access`

The failure this prevents is a white screen. A page that loads data first and handles `403` after
has nothing to draw when the answer is "you are signed in and you are not allowed here" — and that
is the common case, not the rare one: every new member of a workspace has no app role until an
administrator assigns one.

Call this first, before loading anything else:

```
GET /api/v1/workspaces/{ws}/apps/{app}/access      (session cookie or bearer)
```

```json
{ "workspace_role": "member",
  "app": "shop",
  "capability": null,                       ← null means: no access to this app
  "error": "this account has no role in this app; an admin assigns one",
  "role": null,
  "tables": [] }
```

It answers **200 even when the caller has no access** — the refusal is the body, not the status.
Three states, three screens:

| `capability` | What it means | What to draw |
|---|---|---|
| `null` | signed in, no role in this app | ask-for-access, with the `error` text shown |
| `"read"` | may read | the app, without write controls |
| `"write"` / `"ddl"` | may write / manage | the full app |

The same call distinguishes the anonymous case: with no session at all it answers
`401 unauthenticated`, which is the sign-in prompt. So one request covers all four outcomes —
anonymous, no access, read-only, full — and the page never has to guess from a failed query.

`tables` carries the per-table limits (read/write, row filter, column allowlist), which is what a
page needs to hide a column it would otherwise render empty.

1. **The visitor asks, an administrator approves.** The page posts to `…/access-requests`; an
   administrator reviews it with `review_access_request` (MCP) or the console. The page can offer
   this button to anybody, because asking needs no privilege.
2. **The page is used by an administrator.** Then `POST …/roles` and
   `POST …/roles/{id}/members` work from the page — same origin, same cookie.

Do not build a "manage users" screen for members and assume the calls will work; they answer `403`
and the failure is in the middle of onboarding, which is the worst place for it.

### Finding somebody's user id

A filter or a role assignment takes a `user_id`, and there is no way to look one up by guessing. The
two calls that return ids:

| Call | Returns |
|---|---|
| `GET /auth/me` | your own account — the only id you get for free |
| `GET /workspaces/{ws}/members` | every member: `user_id`, `atom_id`, `display_name`, `role` |
| `GET …/apps/{app}/roles/{role_id}/members` | the holders of one role, with `user_id` and `atom_id` |

**You cannot read the users table**, and you do not need to: `/workspaces/{ws}/members` is the
directory. It names people by `atom_id` and `display_name` — the handles the person chose to be
known by — and carries no address. Use the `atom_id` or `display_name` to recognise somebody and
the `user_id` to write, and search the directory the same way: an address is not a search key.

### Adding somebody to the workspace

Three ways to name one person, and one way to name nobody in particular.

| You have | Send |
|---|---|
| an email address | `{"email": "…", "role": "member"}` |
| a `user_id` from the directory | `{"user_id": "…", "role": "member"}` |
| a phone number | `{"phone": "…", "role": "member"}` |
| nothing — you want to hand out a link | `{"role": "member"}` |

All four are `POST /workspaces/{ws}/invitations`. `email` is the only handle that may refer to
somebody who has not signed up yet: the invitation waits, and they redeem it after registering. A
`user_id` or `phone` that matches no account is a `404`, not a pending invitation — an address has
a sign-up path behind it and a stray id does not.

The response carries `token`. For an email that already has an account there is no token and the
person is already a member; `email` in the response tells you which happened (`null` means a code).

**A request with none of the three is a code.** Eight characters, upper case, without the five
characters that get confused for one another — `0`/`O`, `1`, `I`, `L` — read aloud and retyped
without a lookup table. It is **single use**: the first
caller to redeem it joins, everybody after that gets `409`. That is what makes an eight-character
secret safe; it is not a password.

```bash
# make one
POST /workspaces/quiet-bridge/invitations   {"role": "member"}
# -> {"token": "A3KF9M2P", "email": null, "expires_at": "...", ...}

# redeem it — no workspace in the path, the code knows which one
POST /invitations/accept                    {"token": "a3kf9m2p"}
# -> {"ok": true, "workspace_id": "...", "role": "member"}
```

The token is accepted in either case. `POST /workspaces/{ws}/invitations/accept` does the same
thing when you already have the slug.

**Nothing sends email here.** `token` in that response is the only copy: if an agent creates a
code and does not return it to the person, the code is lost. Put it in your reply.

#### Granting an app role at the same time

`app: {"app": "notes", "role": "reader"}` on the invitation applies that app role when it is
redeemed, in the same transaction as the membership. Use it when the point of inviting somebody is
that they should read one app — otherwise they arrive as a workspace member with no data access
and an admin has to remember the second step.

The role name must already exist — see `GET /workspaces/{ws}/apps/{app}/roles`. A name that does
not is a validation error at creation, not a silent no-op at redemption.

#### An app can refuse to be asked

An app with `requests_open: false` (the console's own switch, `PATCH /workspaces/{ws}/apps/{app}`
with `{"requests_open": false}`) does not appear in the request list and refuses
`POST …/apps/{app}/requests` with `403`. It is still reachable: an admin grants it directly, by the
calls in this document or by an invitation carrying an app role. So "closed" means "no new people
by asking", not "nobody new".

### Automatic access (`auto_join`)

An app can also be open without review. When `auto_join` is on, a person who signs in becomes a
workspace **member** and receives one chosen app role immediately — no request, no approval, no
second reload. The site login gate does this before it renders the page.

Configure it with REST, because app settings have no MCP tool:

```text
PATCH https://atomhouse.cn/api/v1/workspaces/{ws}/apps/{app}
{"requests_open": true, "auto_join": true, "auto_join_role": "member"}
```

`auto_join_role` must name a role that already exists. `GET …/apps/{app}` reports
`auto_join`, `auto_join_role` and `requests_open`. Turning auto-join on also keeps
`requests_open` on; the two settings cannot disagree.

Use it only when **every account that can sign in should hold that role**. The built-in
`member` role can write every table, so auto-joining into it is equivalent to opening the
database to anyone who signs in. If you want automatic access with narrower scope, create a
role first and name it here. Existing roles are not overwritten.

### Sign-in methods on this instance

`GET /api/v1/auth/config` takes no credentials and answers what this deployment has switched on:

```json
{ "email_enabled": true, "google_enabled": true, "allow_registration": true, "captcha_required": true }
```

| Sign-in | What it is | Can an agent use it? |
|---|---|---|
| **device** | a code the person approves in their own browser | **Yes — always, and it is the default** |
| **password** | `POST /auth/login` with an address and password | **Yes**, when `email_enabled` — it returns an `access_token` |
| **google** | an OAuth redirect that ends with a cookie and `/app/` | **No.** It never returns a token, and the callback lands in a browser |

`allow_registration: false` means nobody can make a new account: the person needs one that already
exists, and the device flow still works for it. `captcha_required: true` means sign-up asks for
characters from an image — a step you cannot complete, which is the other reason to let the person
do the signing in.

### Testing with a borrowed account (`test_account`)

You cannot test a sign-in form without an account to sign in with. `test_account` borrows one for 30 minutes:

```
test_account { "workspace": "<slug>" }
→ { "email": "test-<workspace-id>@test.invalid", "password": "...",
    "expires_at": "...", "lease_minutes": 30, "reused": true, "cleanup": "..." }
```

- **The password changes every time it is borrowed.** Calling `test_account` again inside your lease returns the same account with a fresh password.
- **Do not put real data in it.** The account is deleted automatically after three days, but rows written to shared tables and workspace/app memberships stay until you remove them.
- **Clean up before returning:**
  1. Undo any membership or role grants you gave the test account (`remove_member { "workspace": "<slug>", "user": "test-...@test.invalid" }`), and delete any test rows it inserted. Because the account is reused across sessions, leftover grants pollute the next test.
  2. Release the lease immediately so the next caller does not get `409`:
     ```
     return_test_account { "workspace": "<slug>" }
     → { "released": true }
     ```

### Moving a column from email to id

An app built before this rule stores addresses where it should store ids. There is no automatic
migration — the server does not know which column means "owner" — so pick one of two approaches:

**Add a column and write both.** Least disruptive, and works while people are using the app:

1. `ALTER TABLE … ADD COLUMN owner_id VARCHAR` (or create the table with both columns).
2. Write `owner_id` on every new row, from the caller's `{user_id}`.
3. Change the role's filter to `owner_id = {user_id}`. Rows written before step 2 have a null
   `owner_id` and become invisible to their owner — check the count first.
4. Backfill. The member directory no longer exposes addresses, so the mapping has to come from
   somewhere you already have the address in: the invitation history keeps `email` next to the
   `user_id` it admitted, and anyone who has not been invited is a person you ask.

```sql
-- One row per accepted invitation, from `GET /workspaces/{ws}/invitations`.
UPDATE loans SET owner_id = '<user_id for old@example.com>' WHERE member_email = 'old@example.com'
```

One statement per person, or a `CASE` over the values you collected. Do this only for the rows you
must keep.

**Start over.** If the rows are seed data or an import, `DROP` and re-create with the id column and
re-import through the API — a row inserted by the API is stamped with the caller's id for you.

### Taking access away

There is no revoke call **for app access**: access *is* the role assignment, so removing somebody
from their role is the same act as closing the app to them.

That is not the same operation as ending a session token. That one does have a call —
`POST /auth/logout` — and it is documented under *Ending a token* in `SKILL.md`. Confusing the two
is how a token you meant to retire stays live: a role change does nothing to a bearer token already
on disk.

```
DELETE /api/v1/workspaces/{ws}/apps/{app}/role-members/{user_id}
```

That removes them from the app. It does **not** remove them from the workspace, and does not
touch any other app — which is the distinction that matters when the reason for removing them is
"this person should not be here". Ending workspace membership is a separate act with its own
consequences for anything else they own.

`list_app_roles` shows who holds what, which is how you find the account first.

## Cleaning up

Some things can only be removed over REST — there is no MCP tool for them, and guessing at tool
names wastes calls. All of these need the same `Authorization` header.

| To remove | Call |
|---|---|
| A table | `drop_table` (MCP) |
| Rows | `delete_rows` (MCP, by primary key) |
| An object | `delete_object` (MCP) |
| A trigger | `delete_trigger` (MCP) |
| **An app** | `DELETE …/apps/{app}` with a confirmation token |
| **A model** | `DELETE …/apps/{app}/models/{name}` |
| **A site** | `unpublish_site` (MCP) keeps the files; `DELETE …/apps/{app}/sites/{site}` removes it |
| **A role** | `DELETE …/apps/{app}/roles/{id}` — **read the note below first** |
| **Your own session** | `POST …/auth/logout` — ends it server-side; see below |

**A session token ends with `POST …/auth/logout`**, and that call works for a bearer token as well
as a cookie. It deletes the session row, so the token stops answering immediately — a revoked token
returns `401` on the next call, not at its expiry.

Two things it is not. It ends *this* session and no other: signing out one machine does not sign out
the account elsewhere. And it does not touch the file the token came from — that is still a live
value in a plain text file until somebody deletes it. When a token is the wrong one, do both:

```bash
curl -s -X POST https://your-instance/api/v1/auth/logout -H "Authorization: Bearer $OLD"
rm -f ~/.config/atomhouse/credentials/<account>.token
```

There is no refresh token, so nothing re-issues a credential after this; the device flow is how a new
one is obtained. Losing a token — as opposed to ending one — is not something this platform can help
with: until the account's password changes, a copy that left the machine remains valid.

**Deleting a role takes its holders with it**, so it is not a way to tidy up without consequences.
Anyone who was in that role is moved to the app's `member` role and keeps their access — but `member`
may see more than the role you deleted did. Check what `member` grants before removing a narrow role,
and move the holders to the role you actually want them in:

```
assign_app_role { app, email, role: "the-role-they-should-have" }
```

Assign first, delete second. A role with holders is never deleted silently into nothing: if the app
has no `member` role to fall back to, the delete is refused rather than locking people out.

Deleting an app is guarded, because it takes its schema and data with it. Ask for a challenge, then
send it back:

```bash
# 1. what to confirm
curl -s -X POST "https://atomhouse.cn/api/v1/workspaces/{ws}/apps/{app}/delete-challenge" \
  -H "Authorization: Bearer <token>"
# -> { "confirmation": "delete-app:<ws>:<app>:<nonce>", ... }

# 2. send it back verbatim
curl -s -X DELETE "https://atomhouse.cn/api/v1/workspaces/{ws}/apps/{app}" \
  -H "Authorization: Bearer <token>" -H 'content-type: application/json' \
  -d '{"confirmation": "delete-app:<ws>:<app>:<nonce>"}'
```

A confirmation that does not start with `delete-app:<ws>:<app>:` is refused with the expected
prefix, so a wrong guess tells you the shape. **Confirm with the user before deleting an app** —
unlike publishing, this does not reverse.

## Errors

A workspace has one database connection, so queries run in order. If a long query is ahead of yours, the request fails with `504 timeout` and the message says the workspace is busy — retry shortly rather than treating it as a broken query. Once a statement starts, it is interrupted at the configured timeout.

| Code | HTTP | What to do |
|---|---|---|
| `unauthenticated` | 401 | sign in again |
| `forbidden` | 403 | report the limit; do not retry |
| `not_found` | 404 | list first |
| `validation` | 422 | fix the request |
| `conflict` | 409 | a name is taken, or a request is already pending — pick another, or wait for the answer |
| `timeout` | 504 | the workspace was busy; retry shortly rather than reworking the query |
| `limit_exceeded` | 413 | narrow the query |

**A `403` about `x-csrf-token` has two causes, and the message now says which.** "no such header
at all" means the request never carried it — a code path that forgot to set it. "its value is
empty" means the header was there but the token variable was empty: `undefined` from a response
field that is not named what you thought (`csrf_token`, not `csrf`), or a `sessionStorage` read
that ran before the write. Print the value before the request rather than adding the header
twice.

## Verifying the work

"Finished" is a claim to check, not a feeling. Five calls, all cheap, and each catches the class of
mistake that produces something that looks complete and is not:

| Check | Catches |
|---|---|
| `describe_table` on each table you created | a column that was silently not created |
| `read_rows` after your last write | a write that returned 200 and stored a different value |
| `site_status` → open the URL | a page that shipped a 404 or an error page |
| `list_app_roles` | a role you meant to save and did not, or a table you forgot to add |
| `GET …/auth/me` with the app credential | a credential scoped to the wrong app: `actor_kind` is `app` and the email names the app |

Then open the published URL in a browser with **no session** — that is what a visitor sees. An app
whose page renders and whose data does not load is the most common way this looks done and is not.

**What none of these can check is a row filter from the user's side.** A filter containing
`{user_id}` is only meaningful for the person it resolves to, and the two credentials you hold are
yours and the app's — an app credential carries no user, so `{user_id}` matches nothing and it reads
the whole table. An app credential is also exempt from roles entirely, so it sees every row no
matter what the role says.

To see what a restricted user sees, that user has to sign in: read the role back with
`list_app_roles` and confirm it says what you meant, then ask the person to glance at the app. Do
not conclude from an app-credential read that a filter works.
