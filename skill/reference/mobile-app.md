# Build an iOS or Android app with AtomHouse

Use this workflow for Swift, Kotlin, Flutter and React Native. The app talks directly to AtomHouse over HTTPS and WSS. Each person signs in with an AtomHouse account. Use the Agent CLI only on the development machine. Never ship an Agent session, PAT, app credential, client secret or login password. No published Site is required.

A simulator or local build still calls the configured backend. For preview-only work, use fixtures or a test backend and [test draft functions separately](releases.md). OAuth settings are live.

## One product, one shared backend

For a CRM with a Web dashboard, WeChat Mini Program and native clients, use the same `-w acme -a crm` for all four. Run `node "$CLI" app platforms -w acme -a crm` to inspect the current setup. A write to the orders table is available on every platform with read permission. Refresh the view or subscribe to changes. The workspace and app identify the backend. Configure the callback identities before sign-in. There is no client secret to embed in the app.

Use the same AtomHouse account on Web, iOS and Android. For private records, [link the WeChat identity](wechat-miniprogram.md) before creating records. Existing rows keyed to a temporary user ID keep that ID after linking.

## Set up the backend

1. For an existing app, check `node "$CLI" app platforms -w WS -a APP` and reuse its backend. Use `app create` only for a new app. Configure tables, roles, row policies and functions through the CLI. See [access.md](access.md) and [functions.md](functions.md). Give end users the minimum role needed.
2. Open App settings → Connected platforms → OAuth sign-in or run `node "$CLI" app oauth get -w acme -a crm`. Preserve the complete custom list in `redirect_uris`. When present, `hosted` replaces both platform associations. Omitting it preserves them. Sending `{}` as its value clears both. Changing identities revokes sessions on the shared hosted callback.

### AtomHouse hosted links

When `hosted_redirect_uri` is available, use it verbatim. The operator controls the suffix in OPS. The CN domain below is an example. A preview URL alone does not enable sign-in. Confirm OAuth is enabled and the target platform is configured. If the URL is absent, check with the operator or use a verified custom callback. For a new app with both platforms, save the following as oauth.json and replace the example identifiers and certificate fingerprint with the values from the signed builds. Remove the unused platform for a single-platform app. Never send signing keys.

```json
{
  "enabled": true,
  "redirect_uris": [],
  "hosted": {
    "ios": {"team_id": "ABCDE12345", "bundle_id": "com.example.crm"},
    "android": {"package_name": "com.example.crm", "sha256_cert_fingerprints": ["REPLACE_WITH_COLON_SEPARATED_SHA256"]}
  }
}
```

Run `node "$CLI" app oauth set -w acme -a crm --data-file oauth.json`. AtomHouse serves both association files. No DNS verification or Web site is required. For `https://acme-crm.mobile.atomhouse.cn/callback`, enable both `applinks:acme-crm.mobile.atomhouse.cn` and `webcredentials:acme-crm.mobile.atomhouse.cn` in iOS Associated Domains. On Android configure an autoVerify VIEW intent filter with DEFAULT and BROWSABLE, scheme https, host acme-crm.mobile.atomhouse.cn and exact path /callback. Use the Play app signing fingerprint for Play builds. Check the appropriate /.well-known/ file on the hosted domain before installing. Handle cold and warm starts. Skip custom domain setup below. Use the hosted URL in both authorization and token exchange, replacing the custom example everywhere.

### Optional custom callback domains

Open App settings → Connected platforms → OAuth sign-in, or use the commands below. Read the current list first. Keep all callbacks the user still needs. The example assumes a new app with two distinct HTTPS paths. A single URL can serve both platforms when their OS link associations support it.

```sh
node "$CLI" app oauth get -w acme -a crm
node "$CLI" app oauth set -w acme -a crm --json '{"enabled":true,"redirect_uris":["https://login.example.com/ios/callback","https://login.example.com/android/callback"]}'
```

For each entry in `pending_domains`, add a DNS TXT record with the returned `txt_host` and `txt_value`. For this example, add one record at `_atomhouse-mobile.login.example.com`, then run the following command. It verifies all pending URLs on that host for the app. If DNS is pending, finish the client integration and report which record remains to be added.

```sh
node "$CLI" app oauth verify -w acme -a crm --domain login.example.com
```

Use canonical HTTPS URLs with an exact path, without a query, fragment or wildcard. The full list is replaced on every save. Removing a URL revokes the sessions and grants associated with it. Setting `enabled` to false revokes every mobile session for this app. Keep the URLs in the list to retain their verification status.

### Serve association files on a custom domain

DNS verification confirms control of the host. The phone separately checks the app association. Serve the files below over HTTPS as JSON without redirects. Merge with any existing associations.

**iOS** — Enable Associated Domains with both `applinks:login.example.com` and `webcredentials:login.example.com`. Serve `/.well-known/apple-app-site-association` using the signed app's application identifier.

```json
{"applinks":{"details":[{"appIDs":["ABCDE12345.com.example.crm"],"components":[{"/":"/ios/callback"}]}]},"webcredentials":{"apps":["ABCDE12345.com.example.crm"]}}
```

**Android** — Add an exported callback activity with an autoVerify VIEW intent filter, DEFAULT and BROWSABLE categories, scheme https, host login.example.com and exact path /android/callback. Handle both onCreate and onNewIntent. Serve `/.well-known/assetlinks.json` with the real fingerprint.

```json
[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"com.example.crm","sha256_cert_fingerprints":["REPLACE_WITH_RELEASE_SHA256"]}}]
```

Provide a fallback page on the callback host for users without the app. Offer installation and a fresh sign-in. Exclude callback query strings from logs, referrers and analytics. Never forward the code to a different destination.

## Return to the app

Apply these steps to both hosted and custom callbacks. Use the OS browser session for login and consent. Avoid embedded WebViews, including in Flutter and React Native. Choose a native bridge that supports verified HTTPS links.

| Platform | Open the authorization URL | Receive the result |
|---|---|---|
| iOS 17.4+ | Use `ASWebAuthenticationSession` with `.https(host:path:)` matching the registered callback. Retain the session until completion. | Pass the completion URL to the same handler as Universal Links. Handle user cancellation separately. |
| Earlier iOS | Open the authorization URL in Safari. | Handle Universal Links through `NSUserActivity` at scene connection and continuation, or the equivalent app delegate or SwiftUI hooks. |
| Android | Launch a Custom Tab. | Read `intent.data` on activity creation and handle new intents in `onNewIntent`. |

On iOS, verify the signed build includes both Associated Domains entries for the actual callback host. The AASA file should list the signed application identifier in both `applinks.details[].appIDs` and `webcredentials.apps`. Apple’s CDN and devices can cache older files. If the HTTPS authentication session is unavailable while Universal Links work, start a fresh login in Safari. Never retry automatically after user cancellation.

Register handlers before launching the browser. After consent or denial, AtomHouse navigates to the registered HTTPS callback. A remembered grant may skip the consent screen. A browser may stay open if link verification fails or the user has disabled supported links.

- Route every callback through one handler. Restore the pending attempt on cold start, validate it as described below, then atomically claim it before exchanging the code. Ignore duplicate delivery. Show signed-in UI only after a successful exchange. App resume alone does not indicate success.
- If the consent screen still shows **Return to app**, the user can tap it. If the browser reaches the fallback page, ask the user to reopen the app and start a fresh attempt. Never ask them to copy a code or share the callback URL. On explicit cancellation, clear the attempt and return to signed-out UI.
- Keep authorization, token exchange, REST and WSS on the configured API host. The hosted mobile domain serves only the callback and association files.

### Verify on a device

1. Check the platform association file over HTTPS. Expect HTTP 200, JSON without redirects, and identifiers matching the installed signed build. On Android check the signing fingerprint and the system setting for opening supported links.
2. Test a fresh sign-in and a repeat sign-in with the app in the background. Also test a cold launch from the callback. Confirm one exchange per attempt and verify the account with `GET /api/v1/auth/native/me`.
3. Test denial, cancellation and disabled link handling. Confirm the user can retry safely. Report which device and OS were verified, or flag device verification as pending if only the server flow was checked.

## Sign in using Authorization Code + PKCE

Use the deployment's fixed API origin (for example https://atomhouse.cn). Set BASE to /api/v1/workspaces/{workspace}/apps/{app}. Keep the issuer, BASE and callback together. Ignore any server address supplied by a deep link.

1. Generate two independent cryptographically random 32-byte values. Base64url encode without padding for the verifier and state. Store these temporarily in secure storage with the callback, issuer and creation time. Set challenge to base64url(SHA256(ASCII(verifier))) without padding.
2. Open this URL with the system browser. Encode each query parameter separately.

```text
GET /api/v1/workspaces/acme/apps/crm/auth/authorize?response_type=code&redirect_uri=ENCODED_CALLBACK&state=STATE&code_challenge=CHALLENGE&code_challenge_method=S256
```

3. The browser handles sign-in, registration and approval. The request lasts 10 minutes. Match the callback scheme, host and path exactly. Reject duplicate parameters, missing or mismatched state, expired attempts and unsolicited callbacks. Consume the pending attempt once. On `error=access_denied`, return to signed-out UI. On success exchange the code within 120 seconds. Clear temporary secrets on completion or cancellation.
4. Send JSON using the native HTTP client. Do not use an OAuth library's default form encoding for this exchange.

```http
POST /api/v1/workspaces/acme/apps/crm/auth/token
Content-Type: application/json

{"grant_type":"authorization_code","redirect_uri":"https://login.example.com/ios/callback","code":"CODE","code_verifier":"VERIFIER"}
```

Store the returned `access_token` in Keychain or encrypted storage backed by Android Keystore. The response includes `expires_in` and `idle_timeout` in seconds. There is no refresh token. If exchange completion is uncertain, restart login. Never log credentials or put the bearer in a URL.

## Use the session

Send `Authorization: Bearer <access_token>` only to the configured API origin. Avoid redirects to other hosts. Use a native HTTP stack without shared browser cookies. No CSRF header is needed.

- Call `GET /api/v1/auth/native/me` for `user.id`, `user.display_name`, `workspace` and `app`. Build BASE from the returned slugs as `/api/v1/workspaces/{workspace}/apps/{app}`.
- Read `GET BASE/requests/status`. When `has_access` is false, render the latest request status. If requests are open and no request is pending, offer `POST BASE/requests` with `{"reason":"…"}` and optionally include `"role"` set to a permitted role name from `roles`. Do not use the response field `requested_role` as the input key. For invitation codes send `POST /api/v1/invitations/accept` with `{"token":"…"}`. Refresh status after approval or redemption using the same session.
- With access, read `GET BASE/access` for permissions. See the endpoint payloads in [rest-api.md](rest-api.md). Use rows, query, models, objects, synchronous functions and AI within the app. Keep credentials for external services in backend functions. Native sessions cannot administer the account, change schema, change OAuth settings, use platform MCP, change object ACLs, or start and poll function tasks.
- For HTTP 401 clear the session, close sockets and offer sign-in. For 403 check access and policy. Avoid login loops. For logout send `POST /api/v1/auth/logout`, close sockets and erase local credentials and cached private data. If offline, local logout alone cannot revoke the server session.

## Native request examples

Swift with Foundation, CryptoKit and Security. Generate state by calling randomURLToken() a second time. Send the HTTPS request using URLSession.data(for:). The WebSocket URL uses wss and ends in BASE/realtime.

```swift
func url64(_ data: Data) -> String {
    data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}
func randomURLToken() throws -> String {
    var bytes = [UInt8](repeating: 0, count: 32)
    guard SecRandomCopyBytes(kSecRandomDefault, 32, &bytes) == errSecSuccess
        else { throw URLError(.cannotCreateFile) }
    return url64(Data(bytes))
}
let verifier = try randomURLToken()
let state = try randomURLToken()
let challenge = url64(Data(SHA256.hash(data: Data(verifier.utf8))))
func authenticated(_ url: URL, token: String) -> URLRequest {
    var req = URLRequest(url: url)
    req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    return req
}
let session = URLSession(configuration: .ephemeral)
let socket = session.webSocketTask(with: authenticated(realtimeURL, token: token))
socket.resume()
```

Kotlin with java.security, android.util.Base64 and OkHttp. Use the same request builder for HTTPS and WSS.

```kotlin
fun url64(data: ByteArray) = Base64.encodeToString(data,
    Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
fun randomURLToken() = url64(ByteArray(32).also { SecureRandom().nextBytes(it) })
val verifier = randomURLToken()
val state = randomURLToken()
val challenge = url64(MessageDigest.getInstance("SHA-256")
    .digest(verifier.toByteArray(Charsets.US_ASCII)))
fun authenticated(url: String, token: String) = Request.Builder().url(url)
    .header("Authorization", "Bearer $token").build()
val socket = client.newWebSocket(authenticated(realtimeUrl, token), listener)
```

Use `wss://<api-host>/api/v1/workspaces/{workspace}/apps/{app}/realtime`. Flutter and React Native need a native socket transport that supports handshake headers. After opening, send `{"op":"subscribe","app":"crm","table":"messages"}`. Apply the snapshot, deduplicate changes by event ID and resubscribe after reconnect with bounded backoff. For tables with row or column policies use REST refresh. When resuming from background, check session and access before reconnecting.
