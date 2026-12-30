# Public Showcases Gallery ("分享作品")

Read this only when sharing a published site to `/showcases` and `/showcases/{slug}`, or browsing the public showcase gallery.

## Before sharing

Use `showcase get -w WS -a myapp -s portal` to inspect an existing listing. Confirm the intended site, audience and publication status. Gallery visibility and access to the actual application are separate. Never open the site, change automatic joining or enable cloning merely to list a work. Redact private content from screenshots and media.

## Limits & Options

- **Categories**: `ai`, `business` (CRM, helpdesk, inventory, supply chain and other business operations), `productivity`, `life`, `games`, `tools` (default `tools`). Tags are free-form search keywords: 3–5 short, reusable domain/use-case terms, consistent spelling.
- **Access modes**: `open` (default), `approval`, `invite`.
- **Statuses**: `published` (default) or `draft`.
- **Media limits**: up to 10 items per showcase (`image/png`, `image/jpeg`, `image/webp`, `image/gif` <= 5 MiB; `video/mp4`, `video/webm` <= 30 MiB).

## Clone templates

For cloneable listings, use the console editor to review and preserve the cloning mode, price and data selection. Check `capabilities --json` before using any optional fields. The current `upsert_showcase` tool schema does not advertise clone controls. A partial CLI update can reset them. For a new template start with copying rows disabled. Include only approved, sanitized sample data.

Enabling cloning stores a template snapshot at that moment; a clone reads that snapshot rather than live source data. Tables, SQL models, functions/triggers, roles and safe AI settings are copied from it. **All tables' current rows are copied by default** (up to 200 rows per table / 1 MiB total), so check that the shared data contains no account or other personal information. Set `copy_data: false` (the “Copy table data” switch in the editor) to copy structure/configuration only. Rows added or changed later are not included automatically. Editing showcase metadata keeps the snapshot; changing `copy_data` or passing `refresh_snapshot: true` (tick “Refresh data snapshot” in the editor) rebuilds it from current data.

On clone, row values in `owner_id` (also `ownerId` / `owner-id`) columns are rewritten to the cloning user, so `owner_id = {user_id}` role filters apply to the new copy. NULL stays NULL. Before a paid-template order is created, `purchase` checks the selected workspace's app allowance: if it is full the request is refused with `limit_exceeded` and no order exists, so the user sees the limit message instead of a payment page.

Credentials are never copied: app runtime tokens, AI provider API keys, external MCP tokens/OAuth, site connection secrets. AI provider/model selection survives only when the target workspace has the same connection/model; otherwise the clone falls back to its own default. Shared schedule intervals may be increased to the target workspace plan's minimum, and the clone response reports such adjustments.

## CLI Commands

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# Prepare a new draft for an existing published site. Publish only on request.
node "$CLI" showcase share -a myapp -s portal --title "My App" \
  --tagline "One-line pitch" --category tools --tags demo,saas \
  --access-mode approval --status draft --description-file ./SHOWCASE.md

# Attach screenshots or demo videos (and remove by key)
node "$CLI" showcase media add -a myapp -s portal --file ./preview.png --caption "Dashboard"
node "$CLI" showcase media delete "$KEY" -a myapp -s portal

# Inspect or browse showcases
node "$CLI" showcase get -a myapp -s portal
node "$CLI" showcase get --slug "$SHOWCASE_SLUG"
node "$CLI" showcase list --category tools --order hot --limit 10
node "$CLI" showcase list --mine

# Remove a showcase and its uploaded media
node "$CLI" showcase delete -a myapp -s portal
```
