# Change a deployed app

For a low-risk live edit, check for conflicting drafts, keep the original file locally, upload only the changed file to the correct site and verify it. Do not create a release for a cosmetic change. If the user requested preview, or the change affects core behavior, follow these steps.

## Small live edits

Check the actual site and current draft first. Replace WS, myapp and portal with the selected slugs. For a single CSS change with no conflict, start with a fresh local directory and download the current file. Keep it as the recovery copy.

```bash
node "$CLI" site status -w WS -a myapp
node "$CLI" release list -w WS -a myapp
node "$CLI" site download styles.css -w WS -a myapp -s portal --out ./before.css
```

Edit a separate copy named `styles.css`. Check that the live file has not changed since download, then run `node "$CLI" site upload styles.css --file ./styles.css -w WS -a myapp -s portal`. Verify the page on the affected screen sizes. A compiled app may need a matching HTML entry and new hashed assets. Treat coordinated changes as a draft.

## Prepare an isolated draft

1. Run `node "$CLI" release list -w WS -a myapp`. If the current draft belongs to this task, use its ID. If another draft exists, stop and resolve the conflict. Never discard someone else's draft.
2. With no existing draft, run `node "$CLI" release create -w WS -a myapp --note "Validate stock reservation"`. Set `RELEASE_ID` to the returned `release.id`, not the version number. For a repair, use `--from-release "$HISTORICAL_ID"` at creation. This overlays historical files and functions on a fresh snapshot and keeps newer resources and current AI settings.
3. Run `node "$CLI" release review "$RELEASE_ID" -w WS -a myapp`. Verify the response contains `draft_schema` and no `legacy_draft` blocker. Apps with views or unsupported definitions cannot create isolated drafts. Never remove live views to work around this.

## Change and verify only the intended resources

Replace WS, myapp and portal with the selected workspace, app and site. The CLI rejects unsupported --release targets. Never retry without the flag to bypass a rejection. The bulk download manifest is live only. For a draft, download the affected files individually. The following are independent examples. Omission of `--release` targets live.

```bash
node "$CLI" site download index.html -w WS -a myapp -s portal --release "$RELEASE_ID" --out ./preview.html
node "$CLI" table list -w WS -a myapp --release "$RELEASE_ID"
node "$CLI" site upload index.html --file ./dist/index.html -w WS -a myapp -s portal --release "$RELEASE_ID"
node "$CLI" fn deploy reserve --file ./reserve.js -w WS -a myapp --release "$RELEASE_ID"
node "$CLI" fn test reserve -w WS -a myapp --release "$RELEASE_ID"
node "$CLI" app ai get -w WS -a myapp --release "$RELEASE_ID"
node "$CLI" app ai set -w WS -a myapp --release "$RELEASE_ID" --max-steps 6
```

Pass the ID to every supported site file, function, table, app SQL and app AI operation. Use unqualified table names. Draft tables start empty with independent sequences. Use synthetic test rows. Verify normal and failure cases, roles and external side effects. Workspace SQL, models, integrations, triggers, site settings, permissions, objects, credentials and external calls remain live. Test rows, including copied samples, are deleted on publish or discard.

## Hand off for review

Run `node "$CLI" release review "$RELEASE_ID" -w WS -a myapp` again. Inspect `changes`, `drift`, `draft_schema` and `blockers`. Check dynamic SQL and role access manually. Reconcile edits made directly on live since draft creation. Stop on blockers. If schemas differ, adapt the draft or propose a separately approved migration. Promotion never applies DDL or merges rows.

Show the version, changes, tests and unresolved risks in chat. For a site, give the owner or admin a clickable preview using the site's URL from `node "$CLI" site status -w WS -a myapp` with the `__preview` query parameter set to the exact release ID. If sign-in is on another host, direct them to Console → Sites → Preview site for the signed link. For non-site changes, show concrete test results. Wait for approval for that version.

After approval, review the same ID again. If the scope or risks changed, show the updated review and wait. Otherwise run `node "$CLI" release promote "$RELEASE_ID" -w WS -a myapp` and verify live behavior. Rollback requires the same review and approval for the historical ID. Legacy versions without dependency snapshots retain live AI settings and require manual compatibility checks.

## Roll back or discard

- **Restore a historical version** only after reviewing the historical ID against today's tables, permissions and integrations. Run `node "$CLI" release review "$HISTORICAL_ID" -w WS -a myapp`. Show what will change and obtain approval. Recheck the same ID, then use `node "$CLI" release promote "$HISTORICAL_ID" -w WS -a myapp` and verify live. This does not restore historical rows or undo migrations.
- **Repair an incompatible version** by creating a draft with `--from-release` as above. Make it work with today's schema, test and review again.
- **Discard** only on an explicit request for that draft. Confirm its ID and explain that its test rows will be lost before running `node "$CLI" release discard "$RELEASE_ID" -w WS -a myapp`.
