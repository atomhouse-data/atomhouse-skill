# Building a WeChat Mini Program with AtomHouse

Read this guide when the user asks to build a **native WeChat Mini Program (微信小程序)** backed by AtomHouse.

**Preview scope.** WeChat DevTools previews the client only. A login token and the example below still target live APIs. For preview-only work use local fixtures or an authorized test backend. Test the draft function separately with `node "$CLI" fn test NAME -w WS -a APP --preview --release "$RELEASE_ID"`. Do not change live WeChat or merchant settings for a preview.

---

## 1. Do You Need an AtomHouse Site? (`site publish` / `site upload`)

| Architecture | Need an AtomHouse Site? | Why |
|---|---|---|
| **Native Mini Program (WXML / WXSS / JS)** | **No** | AtomHouse is your backend (DuckDB tables, roles, JS functions, objects, AI, Realtime Rooms, WeChat login). Mini Program source code lives in a local project folder and is previewed/uploaded via WeChat DevTools. |
| **Mini Program + Companion Web Admin** | **Optional** (for the web admin only) | Create an AtomHouse Site only if the user also wants a browser admin panel. |
| **Enterprise `<web-view>` Wrapper** | **Yes** | Wraps a published AtomHouse Site inside `<web-view>`. **Personal-account Mini Programs cannot use `<web-view>`**. Requires uploading WeChat's business-domain `.txt` verification file to the site root via `site upload`. |

---

## 2. Installing WeChat DevTools CLI & `miniprogram-ci`

### Option A: WeChat DevTools Desktop CLI (for local preview, simulator & IDE launch)
1. Download & install **微信开发者工具 (WeChat DevTools)** from `https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html`.
2. Open WeChat DevTools → **设置 → 安全设置** → enable **服务端口 (Service Port)** (required for CLI calls).
3. CLI binary paths:
   - **macOS**: `/Applications/wechatwebdevtools.app/Contents/MacOS/cli`
   - **Windows**: `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`
4. Common commands:
   ```bash
   # Open project in WeChat DevTools
   /Applications/wechatwebdevtools.app/Contents/MacOS/cli open --project /path/to/miniprogram

   # Generate QR code preview in terminal
   /Applications/wechatwebdevtools.app/Contents/MacOS/cli preview --project /path/to/miniprogram

   # Upload a体验版 / release version
   /Applications/wechatwebdevtools.app/Contents/MacOS/cli upload --project /path/to/miniprogram -v 1.0.0 -d "initial release"
   ```

### Option B: `miniprogram-ci` (Headless Node CLI, no GUI required)
Best for automated builds or CI when DevTools GUI is not running:
1. Install in the Mini Program project: `npm install -D miniprogram-ci`
2. In `mp.weixin.qq.com` → **开发管理 → 开发设置 → 小程序代码上传**, generate and download **代码上传密钥** (`private.<appid>.key`) and add your IP to the upload IP whitelist (or disable IP whitelist for local dev).
3. Preview or upload headlessly via Node / `npx miniprogram-ci`.

---

## 3. Domain Whitelist & AtomHouse Backend Config

### A. Configure AtomHouse App (`AppID` + `AppSecret`)
Mini Programs **must not** embed `AppSecret` in client JS. Store it sealed on AtomHouse:
- In Console: **App → 设置 → 多端接入 → 微信小程序** → enter `AppID`, `AppSecret`, a `default_role` you created for the app (e.g. `visitor`; neither `admin` nor `guest`), `token_ttl_days` (default `30`), and **`auto_join`**:
  - **Checked (`auto_join: true`)**: eligible new WeChat users can receive `default_role`. Always check `requires_approval`.
  - **Unchecked (`auto_join: false`)**: new WeChat users receive `role: null` and `requires_approval: true`; check `GET .../requests/status` before offering a request. If requests are closed, direct them to an administrator.
- Never use `admin` as `default_role` (forbidden by server). New apps only have `admin`, so create the default role first with `app role set` — there is no built-in `member` role to pick.
- **Cross-Mini-Program identity**: when linked Mini Programs receive the same UnionID from WeChat, AtomHouse can associate the identity across them. Do not assume this value is present. Check the returned user ID before accessing personal records.

### B. Configure WeChat Mini Program Server Domains (`mp.weixin.qq.com`)
In **微信公众平台 (`mp.weixin.qq.com`) → 开发管理 → 开发设置 → 服务器域名**, add your AtomHouse origin (`https://atomhouse.cn` or your self-hosted HTTPS domain):
- **`request` 合法域名**: `https://<your-atomhouse-host>`
- **`uploadFile` 合法域名**: `https://<your-atomhouse-host>` (if uploading files to `/objects`)
- **`downloadFile` 合法域名**: `https://<your-atomhouse-host>` (if downloading/displaying private `/objects`)
- **`socket` 合法域名**: `wss://<your-atomhouse-host>` (if using `/realtime` WebSocket or Realtime Rooms)

Use the actual HTTPS API origin registered for the Mini Program. A simulator preview does not prove real-device networking. Verify the configured domains and TLS on a device before reporting success.

---

## 4. End-to-End Development Workflow

1. **Build the AtomHouse backend first** using `node <skill-dir>/scripts/atomhouse.mjs`:
   - Reuse the same workspace and app as Web, iOS and Android. Inspect `app platforms -w WS -a APP` and `table list -w WS -a APP`. Only run `app create` for a new backend. Configure missing roles and tables on that app. Offer account binding before writing personal records.
   - Deploy any JS functions (`fn deploy`) needed for server-side logic or third-party APIs (`msgSecCheck`, WeChat Pay, etc.).
   - **Do NOT** run `site publish` / `site upload` unless a web admin or `<web-view>` is also requested.
2. **Check WeChat Mini Program config** (`GET /api/v1/workspaces/{ws}/apps/{app}/auth/wechat-mini/config`):
   - For the Agent, use `app platforms -w WS -a APP`. Read `wechat.wechat_app_id` and `wechat.enabled`. If `wechat.unavailable` is true, resolve access or deployment support first. A null entry means no configuration. The underlying REST response uses `config.wechat_app_id`.
   - If setup is missing, tell the user which console steps remain:
     1. In AtomHouse Console → **App → 设置 → 多端接入 → 微信小程序** (give the user the direct clickable link `https://<your-atomhouse-host>/app/#/w/<ws>/apps/<app>/settings`): fill in `AppID`, `AppSecret`, a `default_role` you created for the app (e.g. `visitor`; neither `admin` nor `guest`), and `auto_join` (checked for no approval, unchecked for in-app approval gate).
     2. In WeChat MP Console (`mp.weixin.qq.com`) → **开发管理 → 开发设置 → 服务器域名**: add `https://<your-atomhouse-host>` to `request`合法域名 (and `uploadFile` / `downloadFile` / `wss://` `socket` if needed).
     3. Ask the user to simply reply **"配好了"** (or share the AppID) once done — **do NOT ask the user to manually edit `project.config.json` or paste `AppSecret` into chat**.
3. **Scaffold / update the local Mini Program project (Agent's job)**:
   - While waiting (if `wechat_app_id` is not yet configured), you may temporarily write `"appid": "touristappid"` in `project.config.json` so the project is ready.
   - Once the user finishes Step 2, re-fetch `GET .../auth/wechat-mini/config` to read `config.wechat_app_id` (or use the AppID the user provided) and **update `project.config.json`'s `"appid"` yourself** (along with `app.json`, `app.js`, `app.wxss`, `utils/atomhouse.js`, `pages/...`).
4. **Open / preview (Agent first, fallback to user)**:
   - If WeChat DevTools CLI is installed and the Service Port is enabled, run `cli open --project <dir>` (or `cli preview --project <dir>`) directly for the user.
   - Only if CLI is unavailable or its Service Port is off, give the user the exact project folder path to import in WeChat DevTools.

---

## 5. Standard Client Helper (`utils/atomhouse.js`)

Mini Programs do **not** have `fetch`, `localStorage`, `document`, or browser Cookies/CSRF. Use `wx.request` + `Authorization: Bearer <token>` from `POST /auth/wechat-mini`:

```js
const BASE = 'https://atomhouse.cn' // replace with your AtomHouse origin
const WS = '<workspace_slug>'
const APP = '<app_slug>'
const PREFIX = `${BASE}/api/v1/workspaces/${WS}/apps/${APP}`
const TOKEN_KEY = `ah_wx_token:${PREFIX}`
const SESSION_KEY = `ah_wx_session:${PREFIX}`

function saveSession(session) {
  const { token, ...metadata } = session
  wx.setStorageSync(TOKEN_KEY, token)
  wx.setStorageSync(SESSION_KEY, metadata)
}

function wxLogin() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (res) => (res.code ? resolve(res.code) : reject(new Error('wx.login failed'))),
      fail: reject,
    })
  })
}

async function ensureToken(forceRefresh = false, nickname) {
  if (!forceRefresh) {
    const cached = wx.getStorageSync(TOKEN_KEY)
    if (cached) return cached
  }
  const code = await wxLogin()
  const res = await new Promise((resolve, reject) => {
    wx.request({
      url: `${PREFIX}/auth/wechat-mini`,
      method: 'POST',
      data: nickname ? { code, nickname } : { code },
      success: (r) => resolve(r),
      fail: reject,
    })
  })
  if (res.statusCode < 200 || res.statusCode >= 300 || !res.data?.token) {
    throw new Error(res.data?.error?.message || `WeChat login failed (${res.statusCode})`)
  }
  saveSession(res.data)
  return res.data.token
}

async function api(method, path, data) {
  let token = await ensureToken(false)
  const call = (tok) =>
    new Promise((resolve, reject) => {
      wx.request({
        url: `${PREFIX}${path}`,
        method,
        data,
        header: { Authorization: `Bearer ${tok}` },
        success: resolve,
        fail: reject,
      })
    })
  let res = await call(token)
  if (res.statusCode === 401) {
    wx.removeStorageSync(TOKEN_KEY)
    wx.removeStorageSync(SESSION_KEY)
    token = await ensureToken(true)
    res = await call(token)
  }
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(res.data?.error?.message || `HTTP ${res.statusCode}`)
  }
  return res.data
}

function rowsToObjects(res) {
  const cols = res.columns || []
  return (res.rows || []).map((r) =>
    Object.fromEntries(cols.map((c, i) => [typeof c === 'string' ? c : c.name, r[i]]))
  )
}

module.exports = { api, ensureToken, rowsToObjects, saveSession, PREFIX }
```

---

## 6. Approval Gate Flow + Avatar & Nickname (When `requires_approval: true`)

When login returns `requires_approval: true`, show an access screen before requesting business data. An invitation, approval or previous role may change access after login.

1. On entry and manual refresh call `api('GET', '/requests/status')`. Continue if `has_access` is true. If `latest_request?.status === 'pending'`, show the pending state without submitting again. Show any review note after rejection.
2. If `requests_open` is false, direct the user to the administrator. Otherwise, when the user submits, call `api('POST', '/requests', { reason, role })`. The optional `role` is a name from the status response's `roles`. Exclude admin and guest. The response field `requested_role` is not an input parameter.
3. Collect a nickname only if needed. A nickname is display text, not proof of identity. After approval refresh status and fetch data with the current session.

---

## 7. Binding to an Existing AtomHouse Main Account

First-time `wx.login()` creates a synthetic AtomHouse user (`wx_<hash>@wechat.atomhouse.local`). If your Mini Program users also have existing AtomHouse email/password accounts (e.g. from the web console or shared data across web + Mini Program), provide an optional **「绑定已有账号」** form:

1. Call `POST /api/v1/workspaces/${WS}/apps/${APP}/auth/wechat-mini/bind` with `Authorization: Bearer <current_ah_wx_token>` and JSON body `{ email, password }`.
2. On `200`, **overwrite** the cached token with `saveSession(res)` from the helper and clear the previous user's cached app data — the old temporary token is immediately revoked and all subsequent `wx.login()` calls will sign straight into the main account (`bound: true`).
3. The main account's existing workspace role and app role (including `admin`) are preserved (never downgraded); if the main account had no app role yet, the temporary account's non-admin role is copied over.
4. **Data-ownership warning:** after binding, the session user ID changes to the main account's ID and historical rows owned by the temporary WeChat account are **not** automatically reassigned, so prompt users to bind before creating large amounts of personal data.

---

## 8. Mini Program Pitfalls Checklist

- **`AppID` in `project.config.json`:** never ask the user to manually edit `project.config.json`; read `wechat_app_id` from `GET .../auth/wechat-mini/config` (never ask for `AppSecret` in chat) and update `project.config.json` yourself after they finish configuring the consoles.
- **No browser APIs**: never use `fetch()`, `window`, `document`, `localStorage`, or `document.cookie` in Mini Program code. Use `wx.request`, `wx.setStorageSync`, `wx.uploadFile`, `wx.connectSocket`.
- **No CSRF header**: Bearer token requests do not use cookies or `x-csrf-token`.
- **Authenticated `/objects` images**: `<image src="https://.../objects/...">` does not send `Authorization` headers; use `wx.downloadFile({ url, header: { Authorization: 'Bearer ' + token } })` and bind `tempFilePath` to `<image src>`.
- **Realtime / Games**: connect via `wx.connectSocket({ url: PREFIX.replace(/^https:/, "wss:") + "/realtime", header: { Authorization: 'Bearer ' + token } })`, then use Realtime Rooms (`room_join`, `room_broadcast`, `room_state`).
- **`rows` is a 2D array**: always convert with `rowsToObjects(res)` before binding to WXML `wx:for`.
