# atomhouse-skill

**The AtomHouse skill for AI coding agents — Antigravity, Claude Code, Codex, Cursor, DeepSeek Harness, WorkBuddy, and any MCP or filesystem agent.**

It teaches an agent how to use an AtomHouse account as the backend for an application: create apps and tables, query with DuckDB SQL, add JavaScript
functions and triggers, store files, publish sites, and manage app access.

This is a **skill package**, not the AtomHouse server. You still need an
AtomHouse account and a token for that account.

## What the agent can do after installing it

- Create an app and its schema, tables, indexes, and seed rows.
- Read and write data through the AtomHouse CLI, HTTP API, and MCP tools.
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

The skill explains the AtomHouse CLI workflow (`scripts/atomhouse.mjs`), App REST API endpoints, permissions, and MCP tools/fallback, and uses `whoami` / `workspace info` to discover the account's workspaces and apps. It contains no inventory of your data — the agent asks AtomHouse for that at runtime.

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
| `skill/scripts/atomhouse.mjs` | standalone, zero-dependency AtomHouse CLI (Node 14+) bundled with every install |
| [Task index](skill/SKILL.md#choose-the-shortest-workflow) | task index for on-demand guides |
| `src/` | the installer CLI (`add`, `login`, `doctor`, `token`), resource CLI delegation, and the MCP client |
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
2. Antigravity
3. Codex
4. DeepSeek Harness
5. Cursor
6. WorkBuddy
7. Another filesystem agent (choose a skills directory)
8. MCP-only (print the connection config, install no files)
0. Cancel
```

Non-interactive installs and `--yes` use the detected agent and fall back to `claude`. Scripts should pass `--target` explicitly.

The skill is bundled in this package:

```text
atomhouse/SKILL.md
atomhouse/INSTALL.md
atomhouse/scripts/atomhouse.mjs
atomhouse/reference/*
→ <agent-skills-dir>/atomhouse/
```

No network request is made and no token is stored by the installer.

After installing, authorize this machine once:

```bash
npx atomhouse-skill login
```

Open the returned link and verify the public code. After approval run the printed claim command once. It stores the token under
`~/.atomhouse_cfg/credentials/` with mode 600. The token is never printed.

For the international service:

```bash
npx atomhouse-skill add --base-url https://atomhouse.cloud
npx atomhouse-skill login --base-url https://atomhouse.cloud
```

Project-local installation:

```bash
# Antigravity (./.agents/skills/atomhouse)
npx atomhouse-skill add --target antigravity --project

# Claude Code (./.claude/skills/atomhouse)
npx atomhouse-skill add --target claude --project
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
| Antigravity | `npx atomhouse-skill add --target antigravity` | `~/.gemini/config/skills/atomhouse` |
| Codex | `npx atomhouse-skill add --target codex` | `~/.codex/skills/atomhouse` |
| DeepSeek Harness | `npx atomhouse-skill add --target dsh` | `~/.dsh/skills/atomhouse` |
| Cursor | `npx atomhouse-skill add --target cursor` | `~/.cursor/skills/atomhouse` |
| WorkBuddy | `npx atomhouse-skill add --target workbuddy` | `~/.workbuddy/skills/atomhouse` |
| Other filesystem agents | `npx atomhouse-skill add --target generic --dir /path/to/skills` | your directory |

`ANTIGRAVITY_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `DSH_HOME`, `CURSOR_HOME`, and `WORKBUDDY_HOME` override the respective home directory. `--project` installs into `./.agents/skills/atomhouse` for Antigravity and Codex, `./.cursor/skills/atomhouse` for Cursor and `./.claude/skills/atomhouse` for Claude Code. Pass the same `--target` and scope to `list`, `doctor` and `upgrade --check`. Use `add --force` for in-place updates, including WorkBuddy SkillHub copies and shared symlinks.

## Project defaults and previews

Use `npx atomhouse-skill context init --account work -w retail -a sales -s portal` in a project directory after signing in. Defaults are optional, stored outside the repository and never include draft IDs. See [project defaults](skill/reference/cli.md#project-defaults) and [draft review and preview links](skill/reference/releases.md#hand-off-for-review). `--force` alone cannot downgrade. Intentional rollback requires `--force --allow-downgrade`.

## Verify

```bash
npx atomhouse-skill doctor
```

This checks that the skill files are installed, that the selected AtomHouse endpoint
answers, and — if `ATOMHOUSE_TOKEN` is set — that the token is accepted. It
never prints the token.

For diagnostics in a running agent, use its installed script:

```sh
node "<skill-dir>/scripts/atomhouse.mjs" doctor
node "<skill-dir>/scripts/atomhouse.mjs" upgrade --check
```

The script reports the current directory, version, other installations and proxy environment flags. `connect`, `whoami` and `workspace info` only report available updates. To update manually, check the version first, then run `node "<skill-dir>/scripts/atomhouse.mjs" upgrade` for the intended installation. See [troubleshooting](skill/reference/troubleshooting.md).

## Authentication

By default login returns immediately so an agent can send the link in chat, end the turn and run
`npx atomhouse-skill claim "$USER_CODE"` after confirmation. Use `login --wait`
only for a terminal workflow that streams output to the person approving.

The skill explains the device-flow login. The token is a bearer credential;
prefer the OS keychain, the agent runtime's secret store, or a password manager
over a file in the home directory. The token is never part of this npm package.

## Explicit targets and MCP-only agents

Scripts and non-interactive environments should pass `--target` explicitly:

```bash
# Antigravity (global or project-local)
npx atomhouse-skill add --target antigravity
npx atomhouse-skill add --target antigravity --project

# Claude Code (global or project-local)
npx atomhouse-skill add --target claude
npx atomhouse-skill add --target claude --project

# Cursor / Codex
npx atomhouse-skill add --target cursor
npx atomhouse-skill add --target codex

# Any filesystem agent that reads a skills directory
npx atomhouse-skill add --target generic --dir /path/to/skills
```

`--target generic` writes `AGENTS.md` alongside `SKILL.md`, plus the same `mcp/` client.
A pure MCP agent does not need the files at all: point it at
`https://atomhouse.cn/api/v1/mcp` with `Authorization: Bearer <token>`.

## Token storage

Tokens are not stored in the skill directory. Use a secret store when possible, or:

```bash
# Store a token in ~/.atomhouse_cfg/credentials/<account>.token, mode 600
printf '%s' "$TOKEN" | npx atomhouse-skill token set --account me@example.com

npx atomhouse-skill token path --account me@example.com
npx atomhouse-skill token clear --account me@example.com
```

An explicit `--account` uses that profile only. Without it, `ATOMHOUSE_TOKEN` wins for the current process. The token file is read by `doctor` and can be
read by the JS client with `readToken()`.

## What it is not

- It is not the AtomHouse server or a database.
- It does not create an account.
- It does not contain a token or any customer data.
- It does not replace the AtomHouse API's authorization rules.

## Use the CLI

`atomhouse-skill` ships a full CLI for both agents and humans — runnable directly via `npx atomhouse-skill <command>` or from the installed skill directory via `node <skill-dir>/scripts/atomhouse.mjs <command>` (zero external dependencies, Node 14+).

`-w / --workspace <slug>` is optional everywhere (defaults to your default workspace). `-a / --app <slug>` is required for in-app resources (`table`, `sql`, `object`, `site`, `fn`, `release`, and `app update/ai/access/role`).

```bash
# Account & workspace discovery
npx atomhouse-skill whoami
npx atomhouse-skill workspace info
npx atomhouse-skill workspace query "SELECT count(*) FROM app_crm.leads"

# Apps, built-in AI config & roles
npx atomhouse-skill app create "Notes App" --description "Team notes"
npx atomhouse-skill app ai set -a notes --provider openai --model gpt-4o --builtin-tools data_query,data_schema
npx atomhouse-skill app role set member_own -a notes --description "Read/write own rows" \
  --json '{"tables":[{"table":"items","can_read":true,"can_write":true,"read_filter":"owner_id = {user_id}"}]}'

# Tables & DuckDB SQL
npx atomhouse-skill table list -a notes
npx atomhouse-skill table describe items -a notes
npx atomhouse-skill table read items -a notes --limit 20 --count
npx atomhouse-skill sql "SELECT count(*) AS total FROM items" -a notes

# Objects, static sites, JS functions & releases
npx atomhouse-skill object put exports/summary.txt --file ./summary.txt -a notes
npx atomhouse-skill site publish -a notes --slug portal --title "Notes Portal"
npx atomhouse-skill site upload index.html --file ./dist/index.html -a notes
npx atomhouse-skill fn deploy digest --file ./digest.js -a notes --method post --ai-tool
npx atomhouse-skill fn trigger create digest -a notes --kind calendar --at 09:00
npx atomhouse-skill release create -a notes --note "v1"
```

Run `npx atomhouse-skill <resource> --help` for flags and subcommands, or see [skill/reference/cli.md](skill/reference/cli.md) for common examples (including `capabilities` and `upgrade` on `scripts/atomhouse.mjs`).

## Use the MCP client from JavaScript

Alongside the CLI and native MCP server endpoint, the package exports a programmatic JavaScript MCP client so scripts or runtimes do not need to hand-write JSON-RPC. The skill files remain bundled under `skill/`. `npx atomhouse-skill add` also copies the client to `<skill>/mcp/`, so the installed skill is usable without keeping the npm package as a dependency.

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
The CLI sends the selected installation's version in `X-AtomHouse-Skill-Version` on authenticated
MCP and REST business requests and in `skill_version` on bootstrap. This optional header is
self-reported compatibility information. Never use it for authentication or authorization.

```bash
# In a paired checkout, run ../pdata/dev/sync-skill.sh first.
npm run release:check     # versions, distribution, embedded ZIP when present, and tests
npm run test:server       # isolated loopback test with a built AtomHouse server
git commit -am "Release atomhouse-skill X.Y.Z"
git tag vX.Y.Z && git push --tags
```

Publishing a GitHub release runs `.github/workflows/publish-npm.yml`, which re-runs the
distribution checks and tests before `npm publish`. After deployment run `npm run release:verify` to compare npm, both official ZIPs and SkillHub with the local version. It exits nonzero for a mismatch or an unavailable source.
