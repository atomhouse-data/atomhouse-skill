# Public Showcases Gallery ("分享作品")

Read this only when sharing a published site to `/showcases` and `/showcases/{slug}`, or browsing the public showcase gallery.

## Limits & Options

- **Categories**: `ai`, `productivity`, `team`, `life`, `games`, `templates`, `tools` (default `tools`).
- **Access modes**: `open` (default), `approval`, `invite`.
- **Statuses**: `published` (default) or `draft`.
- **Media limits**: up to 10 items per showcase (`image/png`, `image/jpeg`, `image/webp`, `image/gif` <= 5 MiB; `video/mp4`, `video/webm` <= 30 MiB).

## CLI Commands

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# Share or update a showcase for a published site
node "$CLI" showcase share -a my-app [-s SITE] --title "My App" \
  --tagline "One-line pitch" --category tools --tags demo,saas \
  --access-mode open --status published --description-file ./SHOWCASE.md

# Attach screenshots or demo videos (and remove by key)
node "$CLI" showcase media add -a my-app --file ./preview.png --caption "Dashboard"
node "$CLI" showcase media delete <key> -a my-app

# Inspect or browse showcases
node "$CLI" showcase get -a my-app
node "$CLI" showcase get --slug <showcase-slug>
node "$CLI" showcase list --category tools --order hot --limit 10
node "$CLI" showcase list --mine

# Remove a showcase and its uploaded media
node "$CLI" showcase delete -a my-app [-s SITE]
```
