# High-cost mistakes

These mistakes do not usually produce a failed request. They produce a result that looks
successful and is wrong for the person using it. Check this list before saying an app is done.

## Anyone approved can read every row

Every new app's `member` role starts with read and write access to **every table**. Approving an
access request puts the visitor into that role. Narrow `member` in the same session that creates
the app, before anyone is approved:

```json
{"app": "library", "name": "member", "tables": [
  {"table": "books", "can_read": true, "can_write": false},
  {"table": "loans", "can_read": true, "can_write": true, "read_filter": "owner_id = {user_id}"}
]}
```

## A user column contains NULL

The frontend read `me.id`; `/auth/me` puts the account under `user`, so the inserted owner column
is `undefined`. Read `me.user.id`, and keep the filter placeholder as `{user_id}` — never a
resolved id.

## The page contains the app credential

A `machine_credential` in HTML is a permanent key that bypasses row filters. Browser pages use
the visitor's cookie and REST. A credential belongs on a server or in a task, never in a page.

## The page asks for an absolute API URL

A request to `https://…/api/v1/…` is cross-origin and the session cookie does not travel. Use a
relative `/api/v1/…` with `credentials: 'include'`; send `x-csrf-token` on every non-GET request.

## A signed-in visitor gets a blank page

`GET …/apps/{app}/access` answers `200` with `capability: null` when the person has no app role.
Render the ask-for-access state; do not use `if (!r.ok)` as the only branch.

## The page is unstyled

External CSS/JS and fonts are blocked by the site CSP. Upload the files with `upload_site_file`
and reference them relatively.

## You act on somebody else's account

A live token is not proof that it belongs to the person you are helping. Read `user.email` and say
it out loud before `bootstrap`. If it is not theirs, stop.

## The sign-in link is run, not shown

On a server or headless session `open_command` opens nothing; the person never sees the link and
the poll ends at `expired`. Print `verification_uri_complete` as a bare line first, with the code
and the ten-minute deadline.

## The model is treated as configured when it is not

If `workspace.ai_configured` is false, `/ai` answers `503`. Tell the person to open any app's
**Workspace settings → AI** → **Add a model**. That connection is human-only; app configuration may be changed with `set_app_ai_config` over MCP. The app AI usage card is app-scoped, not the account total. Do not swallow the `503` into an empty result.

## The model is called outside a task

`atomhouse.ai` runs only in a function task. A normal function request has a 2-second default and
a 5-second maximum; a page waiting for an answer should call `POST …/ai`.

## A reasoning model is given one token

`max_tokens: 1` is spent on reasoning and returns no text. Give it a real budget.

## Two apps are joined from an app-scoped query

`query` and `create_model` see one schema, `app_<slug>`. `FROM app_other.table` fails with `there
is no schema`. Query each app separately and merge in code. A workspace owner/admin can use the
read-only `query_workspace` MCP tool for a cross-app statement.
