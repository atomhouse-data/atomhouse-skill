# Reference Index (Read Strictly on Demand)

> **Do NOT preload all reference files.** A simple CRUD web app only needs `SKILL.md` +
> [rest-api.md](rest-api.md). Load any other file below only when the task actually requires it.

Resolve every link against the directory containing `SKILL.md` (not your project cwd):

| Document | Read it ONLY when |
|---|---|
| [rest-api.md](rest-api.md) | writing frontend `fetch()` or backend code inside a generated app (endpoints, CSRF helper, SSO, WebSocket, CSP) |
| [cli.md](cli.md) | looking up full CLI flags & examples not shown in `SKILL.md` |
| [data.md](data.md) | writing complex DuckDB SQL, date math, `Hugeint` sums, saved models, or CSV import/export |
| [functions.md](functions.md) | writing JS functions, schedules/triggers, `atomhouse.http`, or object storage |
| [ai.md](ai.md) | configuring built-in AI, `atomhouse.ai.chat`/`.agent`, or external MCP OAuth |
| [access.md](access.md) | designing multi-user app roles, row/column policies, invitations, or debugging 403s |
| [hosting-advanced.md](hosting-advanced.md) | using draft/live releases, external API connections, or custom domains |
| [showcases.md](showcases.md) | sharing a published site to `/showcases` or browsing the public showcase gallery |
| [blog.md](blog.md) | publishing, editing, or browsing technical articles in `/blog` |
| [wechat-miniprogram.md](wechat-miniprogram.md) | building a native WeChat Mini Program (`wx.login()`, DevTools CLI, domain whitelist, `wx.request` helper) |
| [integrations.md](integrations.md) | syncing external databases, REST APIs, SaaS/ERP, webhooks, or edge agents into AtomHouse tables (low-frequency — do NOT preload) |
| [mcp-fallback.md](mcp-fallback.md) | Node 14+ is unavailable and you must fall back to `curl` + `/api/v1/mcp` |

The main document is [SKILL.md](../SKILL.md).
