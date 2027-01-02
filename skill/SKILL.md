---
name: atomhouse
metadata:
  version: 0.17.2
description: "Build, deploy, maintain and analyze AtomHouse apps, data, sites, functions, permissions, AI, payments and connected clients. 用于 AtomHouse 查数、报表、看板、表单、权限、预览、上线和回滚，以及小程序、移动应用和智能设备。 Also use for a hosted app with accounts and a database when no backend is specified. Skip local-only work, standalone static pages and projects specifying another platform unless AtomHouse integration is requested."
---

# AtomHouse

## Choose the shortest workflow

- **“只看看 / 只查数据”** means read-only. Use the known target directly. Skip provisioning and release review.
- **“先看看效果 / 只预览 / 不要上线”** takes precedence over every live edit rule, even for a title. Use [an isolated draft](reference/releases.md#prepare-an-isolated-draft) or a local mockup. No live changes.
- **“已授权”** resumes the previous authorization. Use the returned claim command once. **“确认上线”** applies only to the reviewed version. Recheck that exact ID before promotion.
- Keep the deployment (`--base-url`), selected profile (`--account`), workspace (`-w`), app (`-a`), site (`-s`) and draft (`--preview --release ID`) on applicable calls. For discovery use `workspace info`, with `--full -w WS` only for a requested inventory. Never choose by list order. Ask only if the target remains ambiguous.

For a recurring project, `context show` reveals local defaults for the current directory. Only [save project defaults](reference/cli.md#project-defaults) when requested. Confirm the target before writes. A context never selects a draft. Use `release current -w WS -a APP` to inspect draft and live IDs.

Resolve paths from this SKILL.md. Use the installed Node 14+ CLI when executable. If the terminal, script or runtime is unavailable, use [authorized MCP](reference/mcp-fallback.md). Never switch tools to bypass a denial. Keep CLI code and personal tokens out of apps. Limit direct runtime probes to read-only GET requests.

Example for “用 work 账号查 retail 工作区 sales 应用的订单数”. Substitute the absolute path and selected names. Later examples use `node "$CLI"` or omit that prefix. Each tool call may start a fresh shell. Reinsert actual values including codes and draft IDs on each call.

```sh
node "<skill-dir>/scripts/atomhouse.mjs" sql "SELECT count(*) AS orders FROM orders" --account work -w retail -a sales
```

## Connect only when necessary

If credentials are missing, use `connect` for the same profile and instance. On success resume the task. If `connect`, `whoami` or `workspace info` reports a newer skill, mention the optional update briefly and continue the task. Run `upgrade` only when the user explicitly requests a skill update.

**When connect or login returns an approval link, send the clickable link and public code in the final visible chat reply immediately. End the turn.** For Chinese replies use `[点击这里打开 AtomHouse 授权](VERIFICATION_URI_COMPLETE)`, replacing the placeholder with the exact returned URL. Never open it, poll, hide it in tool output or expose credentials. Only after the user confirms, run the returned `claim` command once on the same account, deployment and IP. For pending, repeat the same link and wait.

## Read only the relevant guide

Use `node "$CLI" <resource> --help` for flags.

| Request | Action and relevant guides |
|---|---|
| Connect or diagnose | [Installation and updates](INSTALL.md) · [Proxy and login issues](reference/troubleshooting.md) · [MCP fallback](reference/mcp-fallback.md) · [CLI examples](reference/cli.md) |
| Query, analyze or import | Skip schema discovery for simple reads on known tables. Verify relevant columns and keys for schema-dependent queries and changes. See [SQL, dates and cross-app reports](reference/data.md). For reports, return results, scope and dates. Skip provisioning and release review. |
| Edit records | Check keys, scope and affected rows. Apply only requested changes, then read them back. No release needed. |
| Build an app | Follow [initial setup](reference/build.md). Reuse existing resources. |
| Change or roll back an app | Inspect the implementation and `release list -w WS -a APP`. Apply the rules below before starting a [release or rollback](reference/releases.md). |
| Configure access or hosting | [Roles, file permissions and access errors](reference/access.md) · [Domains, entry appearance and external APIs](reference/hosting-advanced.md) |
| Write app code | Read the [runtime API and sign-in guide](reference/rest-api.md) first. For live updates or rooms see [realtime](reference/realtime.md). |
| Automate work | [Functions, configuration, group robots and triggers](reference/functions.md) · [App AI and tools](reference/ai.md) · [Data sync and webhooks](reference/integrations.md) |
| Accept payments | [Alipay and WeChat Pay](reference/functions.md#in-app-payments). Use `fn test` for simulations. Merchant setup and settlement affect live systems. |
| Add a client | Check `app platforms -w WS -a APP` and reuse the backend. [WeChat](reference/wechat-miniprogram.md) · [iOS and Android](reference/mobile-app.md) · [Smart devices](reference/smart-devices.md) |
| Share publicly | Only on request, use [Showcase](reference/showcases.md) or [creator blog](reference/blog.md). Publishing a site does not authorize either. |

## Choose the edit target

- For a requested first launch use [initial setup](reference/build.md). Create a site only for a web client. For a preview-only request without live provisioning approval, use a local mockup or an authorized test environment.
- Respect a requested preview. Continue only a draft for this task. Resolve conflicts before writing. Never discard or promote unrelated work.
- Only when live edits are intended and no preview was requested, for isolated text, styling or narrow fixes with unchanged access, data and contracts, back up the affected files and update only those files live. Skip version creation and republication.
- For schema changes, coordinated site and function edits, sensitive business logic, AI tool access or uncertain impact, use an isolated draft. Include the exact release ID. Use `release diff ID` and `release preview ID` with the same scope. Verify with synthetic rows, show the review and wait for approval of that version. Never silently switch to live. Draft rows disappear on publish or discard.
- Roles, triggers, integrations, site creation (`site publish`), site access, credentials and external systems remain live. Check authorization for each live change. Reuse explicit instructions and ask only for missing decisions. Never modify live tables just to clear a draft blocker. Never run `site publish` after `release create` — adding a site after a draft snapshot causes a site-drift blocker on promote.

## Verify and hand off

- Answer in the user’s language. For queries give the result, scope and relevant dates. For record edits give the change and read-back. For routine edits give the affected link or result and verification. Skip unrelated details and empty checklist sections.
- For builds and access changes use the stated audience, roles, site access and auto-join policy. Group any unresolved access decisions in one question.
- For a small edit, verify just the affected path. For a new or substantially changed app, run `app doctor -w WS -a APP`, then check sign-in, the main workflow, allowed and denied access, persisted results and requested screen sizes as relevant. Use synthetic writes only in a draft or authorized test environment. For a first launch without a test environment use read-only checks and `fn test`. Report untested writes. Never drop preview cookies or retry a failed preview against live.
- After publishing a web site, check `site status -w WS -a APP`, then open the returned URL in the appropriate session when possible. A successful upload alone proves neither login nor usability. For native or device work distinguish local builds from real device tests.
- For launches and substantial changes give the **live link or clearly labeled preview** when available, or test results for a backend, what changed, and distinguish relevant states such as **verified**, **configured**, **pending user/platform approval**, and **not yet supported/untested**. For new apps or changed access, [verify role bindings](reference/access.md#verify-role-bindings). State who is assigned, what they can do and how others get access. Distinguish unassigned roles and pending invitations. For a draft, include version, data limitations and the approval needed. Never publish, auto-join users or share to the gallery just to complete a checklist.
- After a verified first launch or major release, optionally close with [one or two relevant next steps](reference/build.md#after-launch) in the user’s language. Skip suggestions for routine edits, drafts, unresolved issues or a requested status-only reply.
