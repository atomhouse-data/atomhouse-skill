# Change a deployed app

A preview request always takes priority, including cosmetic edits. Skip directly to [prepare an isolated draft](#prepare-an-isolated-draft). Use a local prototype if isolation is unavailable. Never write to live to complete a preview.

## Small live edits

Use only for authorized live cosmetic edits with no preview restriction. Check the actual site and current draft first. Replace WS, myapp and portal with the selected slugs. For a single CSS change with no conflict, start with a fresh local directory and download the current file. Keep it as the recovery copy.

```bash
node "$CLI" site status -w WS -a myapp
node "$CLI" release list -w WS -a myapp
node "$CLI" site download styles.css -w WS -a myapp -s portal --out ./before.css
```

Edit a separate copy named `styles.css`. Check that the live file has not changed since download, then run `node "$CLI" site upload styles.css --file ./styles.css -w WS -a myapp -s portal`. Verify the page on the affected screen sizes. A compiled app may need a matching HTML entry and new hashed assets. Treat coordinated changes as a draft.

## Prepare an isolated draft

Existing apps can have **zero sites**. Skip all site steps for backend-only, native and device apps. If the task requires a new site, creating it is a live operation requiring authorization before the snapshot. Adding or removing a site after `release create` causes a `site_set` blocker. For preview-only work without authorization to add a site, prototype the new client locally.

1. Run `node "$CLI" release current -w WS -a myapp` to see draft and live IDs, or use `release list` for history. If the current draft belongs to this task, use its ID. If another draft exists, stop and resolve the conflict. Never discard someone else's draft.
2. With no existing draft, run `node "$CLI" release create -w WS -a myapp --note "Validate stock reservation"`. Record the ID across turns. Replace `"$RELEASE_ID"` in each new shell with the returned `release.id`, not the version number. For a repair, use `--from-release "$HISTORICAL_ID"` at creation. This overlays historical files and functions on a fresh snapshot and keeps newer resources and current AI settings.
3. Run `node "$CLI" release review "$RELEASE_ID" -w WS -a myapp`. Verify the response contains `draft_schema` and no `legacy_draft` blocker. Apps with views or unsupported definitions cannot create isolated drafts. Never remove live views to work around this.

## Change and verify only the intended resources

Replace WS, myapp and portal with the selected workspace, app and site. Use `--preview --release ID` on draft resources. The CLI rejects a missing ID or unsupported target. Never retry without the flag to bypass a rejection. The bulk download manifest is live only. For a draft, download the affected files individually. The following are independent examples. Omission of `--release` targets live.

```bash
node "$CLI" site download index.html -w WS -a myapp -s portal --preview --release "$RELEASE_ID" --out ./preview.html
node "$CLI" table list -w WS -a myapp --preview --release "$RELEASE_ID"
node "$CLI" site upload index.html --file ./dist/index.html -w WS -a myapp -s portal --preview --release "$RELEASE_ID"
node "$CLI" fn list -w WS -a myapp --preview --release "$RELEASE_ID"
node "$CLI" fn deploy reserve --file ./reserve.js -w WS -a myapp --preview --release "$RELEASE_ID"
node "$CLI" fn test reserve -w WS -a myapp --preview --release "$RELEASE_ID"
node "$CLI" app ai get -w WS -a myapp --preview --release "$RELEASE_ID"
node "$CLI" app ai set -w WS -a myapp --preview --release "$RELEASE_ID" --max-steps 6
```

Pass the ID to every supported site file, function, table, app SQL and app AI operation. Use unqualified table names. Draft tables start empty with independent sequences. Use synthetic test rows. Verify normal and failure cases, roles and external side effects. Workspace SQL, models, integrations, triggers, site settings, permissions, objects, credentials and external calls remain live. Test rows, including copied samples, are deleted on publish or discard.

For existing functions verify the selected version’s settings before and after deployment. See [function updates](functions.md#function-updates). For [anonymous tests](rest-api.md#anonymous-guest-access-public-sites-without-login), verify the signed preview and keep its cookie. Never use cookie-less fetch for preview. Check a known synthetic marker before writing. If unverified, use CLI table commands with the exact release ID and report the guest flow untested.

Use `fn test` to simulate payments and notifications. Current servers reject actual payment and robot calls in preview. Older servers can create live orders. External HTTP requests can still have real effects.

## Hand off for review

Run `node "$CLI" release diff "$RELEASE_ID" -w WS -a myapp` for the current draft. It validates the draft ID and returns the review with the version. Inspect `changes`, `drift`, `draft_schema` and `blockers`. Check dynamic SQL and role access manually. Reconcile edits made directly on live since draft creation. Stop on blockers. If schemas differ, adapt the draft or propose a separately approved migration. Promotion never applies DDL or merges rows.

Show the version, changes, tests and unresolved risks in chat. For a site run `node "$CLI" release preview "$RELEASE_ID" -w WS -a myapp -s portal`. Give the signed-in owner or admin the returned `preview_url`. Never replace a missing preview link with the live site. If sign-in is on another host, direct them to Console → Sites → Preview site for the signed link. For non-site changes, show concrete test results. Wait for approval for that version.

After approval, review the same ID again. If the scope or risks changed, show the updated review and wait. Otherwise run `node "$CLI" release promote "$RELEASE_ID" -w WS -a myapp` and verify live behavior. Rollback requires the same review and approval for the historical ID. Legacy versions without dependency snapshots retain live AI settings and require manual compatibility checks.

## Roll back or discard

- **Restore a historical version** only after reviewing the historical ID against today's tables, permissions and integrations. Run `node "$CLI" release review "$HISTORICAL_ID" -w WS -a myapp`. Show what will change and obtain approval. Recheck the same ID, then use `node "$CLI" release promote "$HISTORICAL_ID" -w WS -a myapp` and verify live. This does not restore historical rows or undo migrations.
- **Repair an incompatible version** by creating a draft with `--from-release` as above. Make it work with today's schema, test and review again.
- **Discard** only on an explicit request for that draft. Confirm its ID and explain that its test rows will be lost before running `node "$CLI" release discard "$RELEASE_ID" -w WS -a myapp`.
