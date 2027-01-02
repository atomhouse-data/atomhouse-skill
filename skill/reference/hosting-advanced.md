# Site connections and custom domains

## 1. Preview Releases & Rollback

See [the release workflow](releases.md) for live edits, draft isolation, approval, promotion and rollback. Site configuration below applies immediately.

## 2. External HTTP APIs from a Site

Changes here are live. Confirm changes, preserve existing origins and select the intended site with `-s SITE`. Clearing the allowlist is a separate operation.

1. **Public browser `fetch()` allowlist** (no secrets):
   ```bash
   node "$CLI" site origins set https://api.example.com,https://cdn.example.com -w WS -a myapp
   node "$CLI" site origins clear -w WS -a myapp
   ```
   Wildcards (`*`), `http://`, and private/loopback IPs are rejected.

2. **Authenticated external APIs** (keep API keys off the browser):
   - Seal the secret on the server via a site-scoped connection (prefer `--auth-secret-env`):
     ```bash
     node "$CLI" site connection list -w WS -a myapp
     node "$CLI" site connection set stripe -w WS -a myapp \
       --url https://api.stripe.com --auth-type bearer --auth-secret-env STRIPE_KEY \
       --methods GET,POST --timeout-ms 5000 --enable
     ```
   - Call it from a JS function via `atomhouse.http.request(...)` (see [functions.md](functions.md)), and have the frontend call `POST /fn/{name}`.

To remove a connection after confirming dependent functions no longer need it, use `node "$CLI" site connection delete stripe -w WS -a myapp` with the intended workspace and connection name.

## 3. Custom domains

Check the current plan and available per-site and total quota before adding a domain. Use the actual site URL from `site status` as fallback. Replace the example domain and site. Adding and deleting are independent operations.

```bash
# Add --icp with the actual filing number when required.
node "$CLI" site domain add app.example.com -w WS -a myapp -s portal
# Configure the returned DNS TXT + CNAME records, then verify:
node "$CLI" site domain verify app.example.com -w WS -a myapp -s portal
node "$CLI" site domain list -w WS -a myapp -s portal
# Only to remove an existing mapping after confirmation:
node "$CLI" site domain delete app.example.com -w WS -a myapp -s portal
```

## 4. Custom site entry appearance (login, register, consent)

Customize how the published site's sign-in, registration, access-request and authorization consent screens look to match the app. Changes apply immediately per app.

```bash
# Inspect current entry theme
node "$CLI" site entry get -w WS -a myapp

# Set theme, layout, colors, copy and highlights
node "$CLI" site entry set -w WS -a myapp --json '{"mode":"dark","layout":"split","radius":"soft","accent":"#10b981","eyebrow":"Member Portal","headline":"Welcome back","subtitle":"Sign in to continue.","highlights":["Realtime sync","Fine-grained roles"]}'

# Attach a raster logo (PNG/JPEG/WebP, encoded data URI <= 64 KiB) and static backdrop HTML
node "$CLI" site entry set -w WS -a myapp --logo-file ./logo.png --backdrop-file ./backdrop.html --json '{"mode":"dark","layout":"split","accent":"#10b981"}'

# Reset to the default AtomHouse entry style
node "$CLI" site entry reset -w WS -a myapp
```

Supported JSON fields: `mode` (`light` | `dark`), `layout` (`center` | `split`), `radius` (`sharp` | `rounded` | `soft`), `accent`, `background`, `background_secondary`, `card_bg`, `border_color` (strict `#RRGGBB`), `eyebrow` (<= 40 chars), `headline` (<= 80 chars, login/register/request only), `subtitle` (<= 240 chars), `highlights` (up to 4 items, <= 80 chars each), `logo_emoji` (<= 8 chars), `logo_data_uri` (PNG/JPEG/WebP base64 <= 64 KiB; SVG is rejected), and `backdrop_html` (static decorative HTML/CSS <= 64 KiB).

Security & performance notes:
- Plan requirement: when plan enforcement is enabled, site entry customization requires Personal Pro (`pro`) or above (`enterprise`), or an active/trial Team/Enterprise organization workspace. Basic (`free`) and Standard (`basic`) workspaces can still reset to `{}`.
- All text fields are HTML-escaped. The authorization consent screen's main heading cannot be replaced.
- `backdrop_html` forbids `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, `<meta>`, `<base>`, `javascript:`, and remote URLs (`http://`, `https://`, `//`). It renders inside an isolated `sandbox=""` `data:` iframe with `default-src 'none'; style-src 'unsafe-inline'; img-src data:;`.
- Performance: avoid large `filter: blur(...)`, `mix-blend-mode`, and dozens of layered CSS `radial-gradient()` tiles (they stall first paint and spike CPU on Retina screens). Prefer soft multi-stop CSS gradients and tiled `data:image/svg+xml;base64,...` textures.
