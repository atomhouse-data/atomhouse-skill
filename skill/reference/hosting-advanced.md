# Advanced Site Hosting: Releases, External APIs & Custom Domains

Read this only when the app needs staged preview releases, external HTTP API calls, or custom domains.

## 1. Preview Releases & Rollback

Stage site files and JS functions together in a `draft` release without affecting live visitors:

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# 1. Create a draft release from current live
node "$CLI" release create -a my-app --note "v2 redesign"

# 2. Upload draft site files & deploy draft functions
node "$CLI" site upload index.html --file ./dist/index.html -a my-app --release draft
node "$CLI" fn deploy summary --file ./summary.js -a my-app --release draft

# 3. Preview draft with header `X-AtomHouse-Release: <release-id>` (or `?release=draft` in APIs)
# 4. Promote to live (or discard without touching live):
node "$CLI" release promote <release-id> -a my-app
# node "$CLI" release discard <release-id> -a my-app
```

## 2. External HTTP APIs from a Site

1. **Public browser `fetch()` allowlist** (no secrets):
   ```bash
   node "$CLI" site origins set https://api.example.com,https://cdn.example.com -a my-app
   node "$CLI" site origins clear -a my-app
   ```
   Wildcards (`*`), `http://`, and private/loopback IPs are rejected.

2. **Authenticated external APIs** (keep API keys off the browser):
   - Seal the secret on the server via a site-scoped connection (prefer `--auth-secret-env`):
     ```bash
     node "$CLI" site connection set stripe -a my-app \
       --url https://api.stripe.com --auth-type bearer --auth-secret-env STRIPE_KEY \
       --methods GET,POST --timeout-ms 5000 --enable
     ```
   - Call it from a JS function via `atomhouse.http.request(...)` (see [functions.md](functions.md)), and have the frontend call `POST /fn/{name}`.

## 3. Custom Domains (Pro+ Plans)

Pro allows 1 domain/site (5 total); Enterprise allows 2/site (30 total). Default `*.web.atomhouse.*` subdomains keep working as fallback.

```bash
node "$CLI" site domain add app.example.com -a my-app [--icp "ICP note"]
# Configure the returned DNS TXT + CNAME records, then verify:
node "$CLI" site domain verify app.example.com -a my-app
node "$CLI" site domain list -a my-app
node "$CLI" site domain delete app.example.com -a my-app
```
