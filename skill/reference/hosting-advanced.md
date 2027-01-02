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
