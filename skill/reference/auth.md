# Authentication and sign-in

## Find the credential you already have

Check `$ATOMHOUSE_TOKEN`, then the OS keychain / agent credential store, then the fallback under
the instance's config directory. A `200` from `GET /auth/me` proves the token is live, not that it
is the person's; read `user.email` and confirm it before `bootstrap`.

If the probe hangs or returns non-JSON, check `GET /healthz` first. Do not conclude that the token
is wrong until you have read the response body.

## Device flow

When there is no usable token, ask for a device authorization:

```http
POST /api/v1/auth/device
{"client_name": "<your name>"}
```

The response contains `device_code`, `user_code`, `verification_uri_complete`, `open_command` and
`expires_in: 600`. **Print `verification_uri_complete` on its own line first**, plus the short
code and the ten-minute deadline. Then, if a browser exists, try `open_command`. Never rely on it:
on a server it does nothing.

Poll `POST /api/v1/auth/device/token` with the device code and a chosen `wait_seconds`:

| Status | What it means | What to do |
|---|---|---|
| `pending` | Not approved yet | Keep polling |
| `approved` | `access_token` is in the response | Store it; it is not shown again |
| `denied` | The person said no | Stop; do not re-ask unless told to |
| `expired` | Ten minutes passed | Start a new device request |
| `consumed` | The code was used already | Start a new device request |

After approval, call `GET /auth/me` and state the account's email out loud before doing real work.

## Other sign-in methods

`GET /api/v1/auth/config` (no credential) reports what the instance allows:

```json
{"email_enabled": true, "google_enabled": false, "allow_registration": true, "captcha_required": false}
```

- **Password:** `POST /auth/login` returns an `access_token` when `email_enabled` is true.
- **Google:** ends in a browser cookie, not an agent token. Do not try to drive it.
- **Registration:** with `allow_registration: false`, the person needs an existing account; the
  device flow still works for it. A captcha is another reason to let the person sign in.

## Published-site sign-in

On hosted AtomHouse, opening a published site normally signs the visitor in through the platform
gate. Do not build a password or registration form in the page and do not call `/auth/login`.

For a site approved for public anonymous access that needs an identity for data or writes, use
SSO: redirect the whole page to:

```js
location.href = '<base>/api/v1/site-auth?return=' + encodeURIComponent(location.href)
```

After the redirect returns, `GET /auth/me` answers for the site's app-scoped session. Logout is
the page's job: `POST /auth/logout` with the CSRF header, then `location.reload()`. Never leave
the app's data on screen after logout.

A site session is limited to that app: it can read/write this app's data and call its functions,
but cannot change schema or manage the app, roles, members, credentials or sites.
