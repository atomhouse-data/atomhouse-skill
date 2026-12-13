# atomhouse-skill

**The AtomHouse skill for Claude Code and other agent runtimes.**

It teaches an agent how to use an AtomHouse account as the backend for an application: create apps and tables, query with DuckDB SQL, add JavaScript
functions and triggers, store files, publish sites, and manage app access.

This is a **skill package**, not the AtomHouse server. You still need an
AtomHouse account and a token for that account.

## What the agent can do after installing it

- Create an app and its schema, tables, indexes, and seed rows.
- Read and write data through the AtomHouse HTTP API and MCP tools.
- Run SQL, including row/column-policy-aware queries.
- Add JavaScript functions, scheduled tasks, and table-change triggers.
- Store objects and publish a static site.
- Manage workspace members, app roles, and per-table access rules.
- Connect an app to an OpenAI-compatible or Anthropic model through the
  workspace's model connection.

Typical prompts:

```text
Build a customer feedback app. Signed-in users can submit feedback;
only I can approve it before it appears publicly.
```

```text
Add a table for invoices, import last month's CSV, and publish a page
where a customer can look up their own invoices.
```

The skill explains the API endpoints, permissions, MCP workflow, and the
`bootstrap` call that discovers the account's workspaces and apps. It contains
no inventory of your data — the agent asks AtomHouse for that at runtime.

## What's in this repository

This repository *is* the npm package: `package.json`, the CLI in `bin/`, its sources in
`src/`, and the skill documents in `skill/`. `npm publish` ships the same four paths, so the
repository and the published package cannot drift.

The server is a different repository, [atomhouse-data/atomhouse](https://github.com/atomhouse-data/atomhouse).
This package holds no inventory of anyone's data — the agent asks the server at runtime.

| Path | What it is |
| --- | --- |
| `skill/SKILL.md` | the skill itself; the entry point an agent reads |
| `skill/INSTALL.md` | the short connection guide, read before `SKILL.md` |
| `skill/reference/` | lazily-read detail: data, functions, publishing, access, auth, pitfalls |
| `src/` | the CLI (`add`, `login`, `doctor`) and the MCP client |
| `test/` | `node --test`; the suite runs in CI before publishing |

## Which service?

The default is AtomHouse's hosted service at `https://atomhouse.cn`. For the
international service, use the same package with:

```bash
npx atomhouse-skill add --base-url https://atomhouse.cloud
```

`add` is offline for the default skill. `--base-url` downloads that instance's
fresh skill package instead, so the endpoint, sign-in links and examples match
the service you chose. One package covers both services; there is no separate
cloud package to install beside it.

## Install

```bash
npx atomhouse-skill add
```

With no `--target` or `--dir`, an interactive terminal asks which agent you are installing for:

```text
1. Claude Code
2. Codex
3. DeepSeek Harness
4. Cursor
5. WorkBuddy
6. Another filesystem agent (choose a skills directory)
7. MCP-only (print the connection config, install no files)
0. Cancel
```

Non-interactive installs and `--yes` default to Claude. Scripts should pass `--target`.

The skill is bundled in this package:

```text
atomhouse/SKILL.md
atomhouse/INSTALL.md
atomhouse/reference/*
→ ~/.claude/skills/atomhouse/
```

No network request is made and no token is stored by the installer.

After installing, authorize this machine once:

```bash
npx atomhouse-skill login
```

It prints a link and a short code, opens the platform's device approval, waits
for you to approve it, and stores the token under
`~/.config/atomhouse/credentials/` with mode 600. The token is never printed.

For the international service:

```bash
npx atomhouse-skill add --base-url https://atomhouse.cloud
npx atomhouse-skill login --base-url https://atomhouse.cloud
```

Project-local installation:

```bash
npx atomhouse-skill add --project
```

For a self-hosted instance, download that instance's generated skill instead:

```bash
npx atomhouse-skill add --base-url https://atomhouse.example.com
```

## Supported agents

The same skill format works in each of these runtimes; the installer writes to
the runtime's home skills directory:

| Agent | Command | Default directory |
|---|---|---|
| Claude Code | `npx atomhouse-skill add --target claude` | `~/.claude/skills/atomhouse` |
| Codex | `npx atomhouse-skill add --target codex` | `~/.codex/skills/atomhouse` |
| DeepSeek Harness | `npx atomhouse-skill add --target dsh` | `~/.dsh/skills/atomhouse` |
| Cursor | `npx atomhouse-skill add --target cursor` | `~/.cursor/skills/atomhouse` |
| WorkBuddy | `npx atomhouse-skill add --target workbuddy` | `~/.workbuddy/skills/atomhouse` |
| Other filesystem agents | `npx atomhouse-skill add --target generic --dir /path/to/skills` | your directory |

`CODEX_HOME`, `DSH_HOME`, `CURSOR_HOME` and `WORKBUDDY_HOME` override the
respective home directory. `--project` applies to Claude Code only.

## Verify

```bash
npx atomhouse-skill doctor
```

This checks that the skill files are installed, that the selected AtomHouse endpoint
answers, and — if `ATOMHOUSE_TOKEN` is set — that the token is accepted. It
never prints the token.

## Authentication

The skill explains the device-flow login. The token is a bearer credential;
prefer the OS keychain, the agent runtime's secret store, or a password manager
over a file in the home directory. The token is never part of this npm package.

## Other agent runtimes

The installer no longer guesses which agent invoked it. Choose explicitly:

```bash
# Claude Code (default)
npx atomhouse-skill add --target claude

# Any filesystem agent that reads a skills directory
npx atomhouse-skill add --target generic --dir /path/to/skills

# Project-local Claude skill
npx atomhouse-skill add --target claude --project
```

`--target generic` writes `AGENTS.md` alongside `SKILL.md`, plus the same `mcp/` client.
A pure MCP agent does not need the files at all: point it at
`https://atomhouse.cn/api/v1/mcp` with `Authorization: Bearer <token>`.

## Token storage

Tokens are not stored in the skill directory. Use a secret store when possible, or:

```bash
# Store a token in ~/.config/atomhouse/credentials/<account>.token, mode 600
ATOMHOUSE_TOKEN=... npx atomhouse-skill token set --account me@example.com

npx atomhouse-skill token path --account me@example.com
npx atomhouse-skill token clear --account me@example.com
```

`ATOMHOUSE_TOKEN` still wins for one process. The token file is read by `doctor` and can be
read by the JS client with `readToken()`.

## What it is not

- It is not the AtomHouse server or a database.
- It does not create an account.
- It does not contain a token or any customer data.
- It does not replace the AtomHouse API's authorization rules.

## Use the MCP client from JavaScript

The package also exports the MCP client, so an agent or script does not need to hand-write
JSON-RPC. The skill files remain bundled under `skill/`. `npx atomhouse-skill add` also copies
the client to `<skill>/mcp/`, so the installed skill is usable without keeping the npm package
as a dependency.

```js
import { AtomHouseMcp, McpToolError } from 'atomhouse-skill'

const client = new AtomHouseMcp({
  token: process.env.ATOMHOUSE_TOKEN,
  // baseUrl: 'https://atomhouse.cn',
  workspace: 'acme',
})

const account = await client.bootstrap()
const tools = await client.tools()
const tables = await client.callStructured('list_tables', { app: 'shop' })

try {
  await client.call('create_app', { app: 'notes', name: 'Notes' })
} catch (error) {
  if (error instanceof McpToolError) {
    console.error(error.code, error.result.structuredContent)
  }
}
```

`call()` returns the MCP tool result (`content`, `structuredContent`, `isError`).
`callStructured()` returns `structuredContent` for normal application code. JSON-RPC and
transport failures throw `McpError`; tool-level failures throw `McpToolError` unless
`{ throwOnToolError: false }` is passed.

## Releasing

The version lives in `package.json` and in the frontmatter of `skill/SKILL.md`; both must
match, because a server compares its own skill version with the one an agent reports.

```bash
npm run release:check     # both versions agree, tests pass
git commit -am "Release atomhouse-skill X.Y.Z"
git tag vX.Y.Z && git push --tags
```

Publishing a GitHub release runs `.github/workflows/publish-npm.yml`, which re-runs the
tests and then `npm publish`.
