# Creator Blog ("创作博客")

Read this only when publishing, editing, or browsing technical articles in `/blog` and `/blog/{slug}`.

## Limits & Options

- **Categories**: `tech` (default), `tutorial`, `case`, `ai`, `release`.
- **Statuses**: `published` (default) or `draft`.
- **Tags**: up to 6 comma-separated tags.
- **Media limits**: `image/png`, `image/jpeg`, `image/webp`, `image/gif` <= 10 MiB; `video/mp4`, `video/webm` <= 50 MiB.
- **Video embedding**: any `.mp4` or `.webm` URL written as `![alt](url)` renders as a playable `<video>` element.

## Recommended Workflow

1. Confirm the intended audience. Check that the user has approved the text and media for sharing. Remove secrets, private records and identifying screenshots. Upload any images or demo videos first using `blog media add --file ...` (MCP tool `upload_blog_media`).
2. Copy the returned `markdown` snippet (`![filename](/api/v1/blog/media/...)`) into your article Markdown file.
3. Prepare a draft with `--status draft`. Publish only when requested. Check the returned status and URL before describing the article as public.

## CLI Commands

```bash
CLI="<skill-dir>/scripts/atomhouse.mjs"

# Upload an image or video and get a Markdown snippet
node "$CLI" blog media add --file ./architecture.png --name "architecture.png"
node "$CLI" blog media add --file ./demo.mp4

# Create a draft. Use the actual uploaded cover URL or omit --cover.
node "$CLI" blog create --title "Building Fast Analytics with DuckDB" \
  --summary "Practical patterns for sub-second browser queries." \
  --category tech --tags duckdb,rust,analytics \
  --cover "/api/v1/blog/media/<user>/<key>.png" \
  --content-file ./article.md --status draft

# Example of an explicitly approved publication. Verify the draft slug first.
node "$CLI" blog update --slug building-fast-analytics-xxxxxx \
  --content-file ./article-v2.md --status published

# Browse or inspect blog posts
node "$CLI" blog list --category tech --order hot --limit 10
node "$CLI" blog list --mine
node "$CLI" blog get --slug "$POST_SLUG"

# Delete a post and its uploaded media
node "$CLI" blog delete --slug "$POST_SLUG"
```
