# Advanced Site Hosting: Releases, External APIs & Custom Domains

Read this only when the app needs staged preview releases, external HTTP API calls, or custom domains.

## 1. Preview Releases & Rollback

For a low-risk live edit, check for conflicting drafts, keep the original file locally, upload only the changed file to the correct site and verify it. Do not create a release for a cosmetic change. If the user requested preview, or the change affects core behavior, follow these steps.

### Prepare an isolated draft

1. Run `node "$CLI" release list -a myapp`. If the current draft belongs to this task, use its ID. If another draft exists, stop and resolve the conflict. Never discard someone else's draft.
2. With no existing draft, run `node "$CLI" release create -a myapp --note "Validate stock reservation"`. Set `RELEASE_ID` to the returned `release.id`, not the version number. For a repair, use `--from-release "$HISTORICAL_ID"` at creation. This overlays historical files and functions on a fresh snapshot and keeps newer resources and current AI settings.
3. Run `node "$CLI" release review "$RELEASE_ID" -a myapp`. Verify the response contains `draft_schema` and no `legacy_draft` blocker. Apps with views or unsupported definitions cannot create isolated drafts. Never remove live views to work around this.

### Change and verify only the intended resources

Use the selected workspace consistently. The following are independent examples. Omission of `--release` targets live.

```bash
node "$CLI" table list -a myapp --release "$RELEASE_ID"
node "$CLI" site upload index.html --file ./dist/index.html -a myapp -s portal --release "$RELEASE_ID"
node "$CLI" fn deploy reserve --file ./reserve.js -a myapp --release "$RELEASE_ID"
node "$CLI" fn test reserve -a myapp --release "$RELEASE_ID"
node "$CLI" app ai get -a myapp --release "$RELEASE_ID"
node "$CLI" app ai set -a myapp --release "$RELEASE_ID" --max-steps 6
```

Pass the ID to every supported site file, function, table, app SQL and app AI operation. Use unqualified table names. Draft tables start empty with independent sequences. Use synthetic test rows. Verify normal and failure cases, roles and external side effects. Workspace SQL, models, integrations, triggers, site settings, permissions, objects, credentials and external calls remain live. Test rows, including copied samples, are deleted on publish or discard.

### Hand off for review

Run `release review` again. Inspect `changes`, `drift`, `draft_schema` and `blockers`. Check dynamic SQL and role access manually. Reconcile edits made directly on live since draft creation. Stop on blockers. If schemas differ, adapt the draft or propose a separately approved migration. Promotion never applies DDL or merges rows.

Show the version, changes, tests and unresolved risks in chat. For a site, give the owner or admin a clickable preview using the site's URL from `site status` with the `__preview` query parameter set to the exact release ID. If sign-in is on another host, direct them to Console → Sites → Preview site for the signed link. For non-site changes, show concrete test results. Wait for approval for that version.

After approval, review the same ID again. If the scope or risks changed, show the updated review and wait. Otherwise run `node "$CLI" release promote "$RELEASE_ID" -a myapp` and verify live behavior. Rollback requires the same review and approval for the historical ID. Legacy versions without dependency snapshots retain live AI settings and require manual compatibility checks.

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
