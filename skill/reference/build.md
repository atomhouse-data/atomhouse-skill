# Initial app setup

Read [runtime API](rest-api.md) before generating app code. Set `CLI` as in [SKILL.md](../SKILL.md). Add `-w WS` for the chosen workspace throughout. Use only relevant steps. Start with the smallest usable workflow, including the user's actual access and device needs. Enable AI, external data or scheduled actions only when requested or needed. Explain missing configuration.

1. **Reuse the existing app or create it once** (**slug: 1–16 lowercase `[a-z0-9]`, no hyphens**):
   ```bash
   node "$CLI" app create "My App" --slug myapp --description "Notes tracker" \
     --json '{"tables":[{"name":"notes","columns":[{"name":"id","type":"BIGINT","nullable":false,"auto_increment":true},{"name":"owner_id","type":"VARCHAR","nullable":false},{"name":"body","type":"VARCHAR","nullable":false}],"primary_key":["id"]}]}'
   ```
   *(Use `owner_id` / `{user_id}` rather than email for row policies. Alter tables with `ALTER TABLE` via `sql` — never `table drop`.)*

2. **Optional write examples** for authorized test environments only. Substitute a real test identity and returned primary key. Skip these for production setup.
   ```bash
   node "$CLI" table insert notes -a myapp --json '[{"owner_id":"u1","body":"Hello"}]'
   node "$CLI" table update notes -a myapp --json '[{"pk":{"id":1},"values":{"body":"Updated"}}]'
   node "$CLI" object put exports/report.txt --file ./report.txt -a myapp
   ```
   > **Store binary files in object storage, not DuckDB columns.** Upload images/audio/video/PDFs with `object put ... --file` and store only the key + metadata in table rows (no base64/BLOB chunks).

3. **Match access to the audience** ([access rules](access.md)). New apps have only `admin`. Owner-only utilities, internal prototypes without users and backend-only jobs need no placeholder role. Before inviting ordinary users or enabling automatic joining, create or reuse a least-privilege non-admin role, then verify allowed and denied access. Do not grant admin for convenience. Example for a shared notes app:
   ```bash
   node "$CLI" app role set user -a myapp --label '{"zh":"普通用户","en":"User"}' --description "Own rows only" \
     --json '{"tables":[{"table":"notes","can_read":true,"can_write":true,"read_filter":"owner_id = {user_id}","write_filter":"owner_id = {user_id}"}]}'
   ```
   > **Private by default; public sites need explicit visitor access.** Keep internal/personal sites private (login-required) by default. When an app genuinely needs public access (e.g. public portal, showcase, public form), you may request public site access — once public, explicitly handle visitor access so the app doesn't fail with `401`:
   > - **Guest read/write**: create a `guest` role with minimal table permissions (e.g. public read or insert-only form submit); keep `--guest-ai` and `--guest-functions` **off** unless needed.
   > - **In-app sign-in**: add a sign-in button redirecting to `https://<instance>/api/v1/site-auth?return=${encodeURIComponent(location.href)}` (check `/api/v1/auth/me` for current session). Can be combined with `guest` (details in [access.md](access.md)).
   For a second identity, follow [test-account setup and cleanup](access.md#4-verifying-permissions-with-a-test-account).

4. **Publish static site & upload files**:
   ```bash
   node "$CLI" site publish -a myapp --slug web --title "My App"
   node "$CLI" site upload --dir ./dist -a myapp -s web
   node "$CLI" site status -a myapp
   ```

### One app across Web, WeChat, iOS and Android

Use one workspace and one AtomHouse app for a product that shares data. Inspect the existing project and run `node "$CLI" workspace info --full` and `node "$CLI" app platforms -w WS -a APP` before adding a platform. Reuse the same app slug, tables, objects, functions and roles. Create the backend once for a new product. An unavailable platform entry means its configuration could not be read. Keep the existing app.

Publish Web sites under this app. Configure [WeChat](wechat-miniprogram.md) on it and enable [iOS and Android sign-in](mobile-app.md) with `app oauth get` and `app oauth set` using the same -w and -a. Preserve all existing callbacks when adding a new one. Prefer the exact `hosted_redirect_uri` returned by the instance when available. Supply the signed app identities in hosted and keep both platforms when updating it. Custom domains require DNS verification. Users sign in separately on each platform. Use the same AtomHouse identity for private rows and offer WeChat binding before the first write. Avoid duplicate tables and cross-platform sync jobs.

For hardware, open the device’s pairing QR in a browser and let the user confirm it. Use the dedicated IoT API. Keep Agent login, app credentials and user tokens off the device. The [Python lamp example](../scripts/smart-device.py) runs locally.

For native sign-in, use a system browser with PKCE. Use ASWebAuthenticationSession with an HTTPS callback on supported iOS versions or Safari with Universal Links, and Android Custom Tabs with verified App Links. Avoid embedded WebViews. Implement [return to the app](mobile-app.md#return-to-the-app) for both hosted and custom callbacks. Verify the handoff on a signed device build before claiming it works. Keep API and WebSocket traffic on the AtomHouse API host.

### After launch

Give the verified result, link and access requirements first. If a next step would help the user's stated goal, add one short sentence. Choose one idea, at most two across all rows. Adapt the examples to the actual workflow and the user's language. Skip features already in place and avoid repeating earlier suggestions.

| Context | Example closing line |
|---|---|
| First team launch | 可以把链接发给已有权限的店长。新同事需要先获邀并分配角色，才能查看所属门店的数据。 |
| Creative project intended for public sharing | 想让更多人试玩，可以把作品分享到作品广场，或在创作博客里写下玩法设计。 |
| Business automation | 可以接入收银系统的销售数据，每天打烊后自动生成各门店的销售日报。 |
| In-app AI | 接入大模型后，可以让应用内 AI 结合销量和库存，给店长提供补货建议。 |
| Existing business data | 下次可以直接问我「上周哪些门店销量增长了，但库存快不够了？」我可以对照销售和库存数据帮你分析。 |
| Web users on the move | 如果店员经常在货架旁盘点，可以复用现有数据，做一个扫码盘点的微信小程序或手机 App。 |
| Physical workflows | 如果仓库已有联网温度计，可以接入设备，让值班人员在应用里查看温度变化。 |

Match sharing advice to the actual access policy. A link alone does not grant access to a private app. Keep private business data out of public examples. Suggestions grant no authorization to invite users, change access, publish a [Showcase](showcases.md) or [blog post](blog.md), connect services or start extra work.
