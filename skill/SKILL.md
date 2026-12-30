---
name: atomhouse
version: 0.13.0
description: "Build and launch hosted full-stack web apps, iOS and Android apps, smart devices with Web pairing, mini programs, forms, and admin panels on AtomHouse with isolated databases, role-based access, JS functions & scheduled triggers, object storage, and built-in AI/MCP. Use for AtomHouse analytics (including cross-app reports), edits and releases, or when the user wants to build and deploy an online app with accounts and a database. Not for local-only codebases or static pages with no backend."
triggers: ["atomhouse", "atomhouse app", "atomhouse site", "atomhouse integration", "AtomHouse IoT", "智能设备扫码绑定", "build and host a web app with accounts and database", "带账号和数据库的网站", "做一个可以直接上线的表单或管理后台", "给应用加 AI 助手"]
---

# AtomHouse

Read only the guide needed for the current task. Resolve links and `CLI="<skill-dir>/scripts/atomhouse.mjs"` from this installation. Commands below omit the `node "$CLI"` prefix. Run `node "$CLI" <resource> --help` for flags.

## Connect only when necessary

Use the current account and deployment. For setup or a missing session follow [INSTALL.md](INSTALL.md). With no Node 14+ use [MCP fallback](reference/mcp-fallback.md).

**When connect or login returns an approval link, send the clickable link and public code in the final visible chat reply immediately. End the turn.** For Chinese replies use `[点击这里打开 AtomHouse 授权](VERIFICATION_URI_COMPLETE)`, replacing the placeholder with the exact returned URL. Never open it, poll, hide it in tool output or expose credentials. Only after the user confirms, run `claim "$USER_CODE"` once on the same account, deployment and IP. For pending, repeat the same link and wait. See [connection problems](reference/troubleshooting.md).

Authenticated `connect`, `whoami` and `workspace info` may install a server update. Pass `--no-upgrade` or set `ATOMHOUSE_NO_AUTO_UPGRADE=1` to prevent automatic installation.

## Choose the shortest workflow

Resolve the target from the request and project. If needed, inspect `workspace info --full` and `site status -w WS -a APP`. Carry the same `-w WS`, `-a APP` and, for site files, `-s SITE` on applicable commands. Ask only when the intended target remains ambiguous. Never guess by list order.

| Request | What to do |
|---|---|
| Query or analyze | Inspect the relevant tables with `table describe`. Use [app SQL or cross-app analysis](reference/data.md). Return results, scope and dates. No provisioning or app release review. |
| Edit records | Check keys, scope and affected rows. Apply only requested changes, then read them back. No release needed. |
| Build an app | Follow [initial setup](reference/build.md). Reuse existing resources. For another client, inspect `app platforms -w WS -a APP` and reuse the same backend. |
| Modify a deployed app | Inspect the implementation and `release list -w WS -a APP`. Follow the impact rules below. |
| Share publicly | Only on request, use [Showcase](reference/showcases.md) or [creator blog](reference/blog.md). Publishing a site does not authorize either. |

Use the [CLI](reference/cli.md) for Agent operations. Limit direct runtime probes to read-only GET requests. Before writing application code read the [runtime API](reference/rest-api.md). Never embed the Agent CLI or personal tokens in application code.

## Choose the edit target

- Respect a requested preview. Continue only a draft for this task. Resolve conflicts before writing. Never discard or promote unrelated work.
- For isolated text, styling or narrow fixes with unchanged access, data and contracts, back up the affected files and update only those files live. Skip version creation and republication.
- For schema changes, coordinated site and function edits, sensitive business logic, AI tool access or uncertain impact, use [isolated drafts and rollback](reference/releases.md). Include the exact release ID. Verify with synthetic rows, show the review and wait for approval of that version. Never silently switch to live. Draft rows disappear on publish or discard.
- Roles, triggers, integrations, site access, credentials and external systems remain live. Explain the impact and obtain separate authorization. Never modify live tables just to clear a draft blocker.

## Verify and hand off

- For a small edit, verify just the affected path. For a new or substantially changed app, check sign-in, the main workflow, allowed and denied access, persisted results and requested screen sizes as relevant. Use synthetic writes only in a draft or authorized test environment. Keep live data intact.
- After publishing, check `site status -w WS -a APP`, then open the returned URL in the appropriate session when possible. A successful upload alone proves neither login nor usability. For native or device work distinguish local builds from real device tests.
- In the user's language, give the **live link or clearly labeled preview**, what changed, checks actually passed, failures, and any untested steps or required configuration. Mention who can access it. For a draft, include version, data limitations and the approval needed. Never publish, auto-join users or share to the gallery just to complete a checklist.
- After a verified first launch or major release, optionally close with [one or two relevant next steps](reference/build.md#after-launch) in the user’s language. Skip suggestions for routine edits, drafts, unresolved issues or a requested status-only reply.

## Read only what the task needs

[Permissions](reference/access.md) · [functions](reference/functions.md) · [app AI](reference/ai.md) · [integrations](reference/integrations.md) · [realtime](reference/realtime.md) · [domains and external APIs](reference/hosting-advanced.md)

[WeChat](reference/wechat-miniprogram.md) · [iOS and Android](reference/mobile-app.md) · [smart devices](reference/smart-devices.md) · [all guides by task](reference/README.md)
