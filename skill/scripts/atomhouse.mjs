#!/usr/bin/env node
import { chmod, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'fs/promises'
import { existsSync, realpathSync } from 'fs'
import * as http from 'http'
import * as https from 'https'
import { homedir } from 'os'
import path from 'path'
import readline from 'readline'
import { fileURLToPath, pathToFileURL } from 'url'
import { inflateRawSync } from 'zlib'

const DEFAULT_BASE_URL = 'https://atomhouse.cn'

export const HELP = `atomhouse — AtomHouse CLI

Auth:
  node scripts/atomhouse.mjs connect      [--full] [--base-url URL] [--account NAME] [--client NAME] [--no-upgrade]
  node scripts/atomhouse.mjs login        [--base-url URL] [--account NAME] [--client NAME]
  node scripts/atomhouse.mjs claim        <code> [--wait] [--base-url URL] [--account NAME]
  node scripts/atomhouse.mjs whoami       [--full] [--no-upgrade] [--base-url URL] [--account NAME]
  node scripts/atomhouse.mjs doctor       [--base-url URL] [--account NAME]
  node scripts/atomhouse.mjs logout       [--base-url URL] [--account NAME]
  node scripts/atomhouse.mjs upgrade      [--check] [--force] [--base-url URL] [--account NAME]
  node scripts/atomhouse.mjs capabilities [--json] [--base-url URL] [--account NAME]
  node scripts/atomhouse.mjs token        <set|path|clear> [--account NAME]

Resources:
  workspace  info | query <sql> | test-account <borrow|return> | member <add|remove>
  app        create <name> | platforms | iot <get|enable|disable|list|desired|unbind> | oauth <get|set|verify> | update | ai <get|set> | access <request|list|review> | role <list|set|assign|revoke|delete>
  table      list | describe <t> | create <t> | drop <t> | read <t> | insert <t> | update <t> | delete <t> | model <list|create>
  sql        <query>
  object     list | get <key> | put <key> | acl <key> | delete <key>
  site       status | publish | unpublish | upload <remote> | download <remote|--all> | origins <set|clear> | connection <list|set|delete> | domain <list|add|verify|delete>
  fn         list | deploy <name> | test <name> | call <name> | task <start|status> | ai-tool <name> | trigger <list|create|delete>
  release    list | create | review <release> | promote <release> | discard <release>
  showcase   list | get | share | delete | media <add|delete>
  blog       list | get | create | update | delete | media add
  integration presets | conn <...> | task <...> | preview | ai-mapping | agent <...>

Run \`node scripts/atomhouse.mjs <resource> --help\` for resource-specific flags.
Scope rules:
  -w / --workspace  Select workspace explicitly. REST requires -w for multiple workspaces without a default.
  -a / --app        Required for all in-app resources (app update/ai/access/role, table, sql, object, site, fn, release, showcase share/delete/media, integration)
                    Omitted for auth commands, workspace *, app create, showcase list, showcase get --slug, and blog *
Required args use <...>; optional args use [...].
Common flags: -w/--workspace SLUG, -a/--app SLUG, -s/--site SLUG, --json JSON, --data-file PATH, --base-url URL, --account NAME
`

export const RESOURCE_HELP = {
  workspace: `workspace — Workspace commands
  workspace info [-w WS] [--app APP] [--full]      Show account & workspace summary (--full expands apps/tables)
  workspace query <sql> [-w WS]                    Read-only SQL across all apps in workspace
  workspace test-account <borrow|return> [-w WS]   Borrow or return the workspace test account
  workspace member add    <--user-id ID|--atom-id ID|--email E> [--role member|admin] [-w WS]
  workspace member remove <--user-id ID|--atom-id ID|--email E> [-w WS]`,
  app: `app — App, AI, access & role commands
  app create <name> [-w WS] [--slug SLUG] [--description D] [--json/--data-file]  (slug: 1-16 lowercase [a-z0-9], no hyphens)
  app platforms -a APP [-w WS]   Show shared API, Web, WeChat, OAuth and IoT settings
  app iot get|enable|disable|list -a APP [-w WS]
  app iot desired -a APP --id DEVICE_ID --json '{"on":true}'
  app iot unbind -a APP --id DEVICE_ID
  app oauth get -a APP [-w WS]
  app oauth set -a APP --json '{"enabled":true,"redirect_uris":[],"hosted":{"ios":{"team_id":"ABCDE12345","bundle_id":"com.example.crm"}}}'  CN hosted callback
  app oauth set -a APP --json '{"enabled":true,"redirect_uris":["https://login.example.com/callback"]}'  Replace the full custom list, keep hosted settings
  app oauth verify -a APP --domain login.example.com
  app update -a <app> [--name N] [--description D] [--requests-open true|false]
  app ai get -a <app> [--release ID]
  app ai set -a <app> [--release ID] [--provider P] [--model M] [--builtin-tools a,b] [--external-mcp true|false] [--max-steps N] [--json/--data-file]
  app access request -a <app> [--capability C] [--reason R]
  app access list -a <app> [--status S]
  app access review <request-id> -a <app> <--approve|--reject> [--note N]
  app role list -a <app>
  app role set <name> -a <app> [--label TEXT|JSON] [--description D] [--guest-ai true|false] [--guest-functions true|false] [--json/--data-file]
  app role assign <role> -a <app> <--user-id ID | --atom-id ID | --email EMAIL>
  app role revoke        -a <app> <--user-id ID | --atom-id ID | --email EMAIL>
  app role delete <name> -a <app>`,
  table: `table — Table, rows & model commands. Use --release ID for draft tables and rows (except model).
  table list -a <app>
  table describe <table> -a <app>
  table create <table> -a <app> <--columns '<json>' | --json/--data-file> [--primary-key c1,c2]
  table drop <table> -a <app> --confirm <table>
  table read <table> -a <app> [--limit N] [--offset N] [--count] [--filters '<json>'] [--sort '<json>']
  table insert <table> -a <app> <--json '<rows>' | --data-file PATH>
  table update <table> -a <app> <--updates '<json>' | --json '<updates>' | --data-file PATH>
  table delete <table> -a <app> <--keys '<json>' | --json '<keys>' | --data-file PATH>
  table model list -a <app>
  table model create <name> -a <app> --sql '<SELECT ...>' [--description D] [--sources t1,t2]`,
  sql: `sql — Run SQL (SELECT / DDL) against an app schema
  sql "<query>" -a <app> [--release ID]`,
  object: `object — Private object storage commands
  object list -a <app> [--prefix P] [--limit N]
  object get <key> -a <app> [--encoding utf-8|base64] [--out PATH]
  object put <key> -a <app> <--file PATH | --content TEXT> [--encoding E] [--content-type CT] [--visibility app|private|users|roles] [--users u1,u2] [--roles r1,r2]
  object acl <key> -a <app> --visibility <app|private|users|roles> [--users u1,u2] [--roles r1,r2]
  object delete <key> -a <app>`,
  site: `site — Static site, connections & custom domains
  site status -a <app> [-s SITE]
  site publish -a <app> [--slug S] [--title T] [--index-file index.html]
  site unpublish -a <app> [-s SITE]
  site upload <remote-path> -a <app> [-s SITE] <--file PATH | --content TEXT> [--encoding E] [--release R]
  site upload --dir <dir> -a <app> [-s SITE] [--encoding E] [--release R]
  site download <remote-path> -a <app> [-s SITE] [--release R] [--encoding utf8|base64] [--out PATH]
  site download --all -a <app> [-s SITE] --out <dir> (live only)
  site origins set <origin1,origin2> -a <app> [-s SITE]
  site origins clear -a <app> [-s SITE]
  site connection list -a <app> [-s SITE]
  site connection set <name> -a <app> [-s SITE] --url URL [--auth-type T] [--auth-key K] [--auth-secret-env VAR] [--methods GET,POST] [--timeout-ms N] [--enable|--disable]
  site connection delete <name> -a <app> [-s SITE]
  site domain list -a <app> [-s SITE]
  site domain add <domain> -a <app> [-s SITE] [--icp NOTE]
  site domain verify <domain> -a <app> [-s SITE]
  site domain delete <domain> -a <app> [-s SITE]`,
  fn: `fn — JS functions, AI tools & triggers
  fn list -a <app> [--release R]
  fn deploy <name> -a <app> <--file JS | --source CODE> [--description D] [--method get|post|any] [--timeout-ms N] [--ai-tool|--no-ai-tool] [--release R]
  fn test <name> -a <app> [--release ID] [--file JS | --source CODE] [--method GET|POST] [--body '<json>'] [--query '<json>']
  fn call <name> -a <app> [--release ID] [--method GET|POST] [--body '<json>'] [--query '<json>']
  fn task start <name> -a <app> [--method GET|POST] [--body '<json>'] [--query '<json>']
  fn task status <task-id> [-w WS]
  fn ai-tool <name> -a <app> <--enable|--disable> [--description D] [--schema '<json-str>']
  fn trigger list <fn-name> -a <app>
  fn trigger create <fn-name> -a <app> --kind <schedule|calendar|table_change> [--interval-secs N] [--at HH:MM] [--weekday N] [--month-day N] [--table T] [--events <insert|update|delete|any>]
  fn trigger delete <fn-name> <trigger-id> -a <app>`,
  release: `release — App release versions
  release list -a <app>
  release create -a <app> [--note NOTE] [--from-release ID]
  release review <release> -a <app>
  release promote <release> -a <app>
  release discard <release> -a <app>`,
  showcase: `showcase — Public Showcases gallery ("分享作品")
  showcase list [--mine] [--category C] [--access-mode open|approval|invite] [--q QUERY] [--order hot|new|likes|views] [--limit N] [--offset N]
  showcase get <--slug SLUG | -a <app> [-s SITE]>
  showcase share -a <app> [-s SITE] --title TITLE [--tagline TEXT] [--description MD | --description-file PATH] [--category C] [--tags t1,t2] [--access-mode open|approval|invite] [--status published|draft]
  showcase delete -a <app> [-s SITE]
  showcase media add -a <app> [-s SITE] --file PATH [--content-type MIME] [--caption TEXT]
  showcase media delete <key> -a <app> [-s SITE]`,
  blog: `blog — Creator Blog ("创作博客")
  blog list [--mine] [--category tech|tutorial|case|ai|release] [--q QUERY] [--order latest|hot|likes] [--limit N] [--offset N]
  blog get <--slug SLUG | --id ID>
  blog create --title TITLE [--summary TEXT] [--content MD | --content-file PATH] [--cover URL] [--category C] [--tags t1,t2] [--status published|draft]
  blog update <--id ID | --slug SLUG> [--title TITLE] [--summary TEXT] [--content MD | --content-file PATH] [--cover URL] [--category C] [--tags t1,t2] [--status published|draft]
  blog delete <--id ID | --slug SLUG>
  blog media add --file PATH [--content-type MIME] [--name FILENAME]`,
  integration: `integration — External Data Integrations (DB / API / MQ / SaaS / Webhook / Edge Agent)
  integration presets -a <app>
  integration conn list -a <app>
  integration conn create -a <app> --kind <kind> --name <name> [--config '<json>'] [--secrets-file PATH | --secrets '<json>'] [--agent ID] [--json/--data-file]
  integration conn update <conn-id> -a <app> [--name <name>] [--config '<json>'] [--secrets-file PATH | --secrets '<json>'] [--agent ID] [--json/--data-file]
  integration conn test <conn-id> -a <app>
  integration conn test-draft -a <app> --kind <kind> [--connection ID] [--config '<json>'] [--secrets-file PATH | --secrets '<json>'] [--agent ID] [--json/--data-file]
  integration conn discover <conn-id> -a <app>
  integration conn delete <conn-id> -a <app>
  integration task list -a <app>
  integration task create -a <app> --name <name> --target <table> (--kind K --connection ID | --webhook) [--source '<json>'] [--write-mode upsert|insert_ignore|append] [--pk c1,c2] [--version-col COL] [--error-policy dead_letter|fail_fast] [--schedule '<json>'] [--mapping '<json>' | --mapping-file PATH] [--webhook-auth token|hmac_sha256] [--json/--data-file]
  integration task update <task-id> -a <app> [--name <name>] [--target <table>] [--source '<json>'] [--write-mode M] [--pk c1,c2] [--version-col COL] [--error-policy P] [--schedule '<json>'] [--mapping '<json>' | --mapping-file PATH] [--json/--data-file]
  integration task enable <task-id> -a <app>
  integration task pause <task-id> -a <app>
  integration task run <task-id> -a <app>
  integration task refull <task-id> -a <app> [--truncate]
  integration task cancel <task-id> -a <app>
  integration task reset-cursor <task-id> -a <app>
  integration task preview <task-id> -a <app> [--limit N]
  integration task runs <task-id> -a <app> [--limit N]
  integration task dlq <task-id> -a <app> [--limit N]
  integration task replay <task-id> -a <app> [--all | --ids id1,id2] [--ignore]
  integration task rotate-secret <task-id> -a <app>
  integration task delete <task-id> -a <app>
  integration preview -a <app> [--connection ID] [--source '<json>'] [--sample-file PATH] [--mapping '<json>' | --mapping-file PATH] [--pk c1,c2] [--limit N] [--json/--data-file]
  integration ai-mapping -a <app> [--mode config|script] [--instruction TEXT] [--provider P] [--model M] [--lang zh|en] [--connection ID] [--source '<json>'] [--sample-file PATH] [--target TABLE] [--pk c1,c2] [--mapping-file PATH] [--json/--data-file]
  integration agent list -a <app>
  integration agent create <name> -a <app>
  integration agent revoke <agent-id> -a <app>`,
}

export function configRoot() {
  return process.env.ATOMHOUSE_CONFIG_DIR || path.join(homedir(), '.atomhouse_cfg')
}

export function credentialPath(account = 'default') {
  const safe = String(account || 'default')
    .replace(/[^a-zA-Z0-9._@-]/g, '_')
    .replace(/^\.+/, (m) => '_'.repeat(m.length)) || 'default'
  return path.join(configRoot(), 'credentials', `${safe}.token`)
}

function configJsonPath() {
  return path.join(configRoot(), 'config.json')
}

async function readConfigMap() {
  try {
    const raw = await readFile(configJsonPath(), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function normalizeBaseUrl(url, allowInsecureHttp = false) {
  const raw = String(url || DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error(`invalid --base-url "${raw}"`)
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
  if (parsed.protocol === 'http:' && !isLoopback && !allowInsecureHttp) {
    throw new Error(`refusing plaintext http:// for non-local host "${parsed.hostname}" (use https:// or --allow-insecure-http)`)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`unsupported protocol "${parsed.protocol}" in --base-url`)
  }
  return raw
}

async function writeAccountBaseUrl(account, baseUrl, allowInsecureHttp = false) {
  const normalized = normalizeBaseUrl(baseUrl, allowInsecureHttp)
  const origin = new URL(normalized).origin
  const cfg = await readConfigMap()
  if (!cfg.accounts || typeof cfg.accounts !== 'object') cfg.accounts = {}
  cfg.accounts[account] = { ...(cfg.accounts[account] || {}), baseUrl: normalized, origin }
  await mkdir(configRoot(), { recursive: true, mode: 0o700 })
  await writeFile(configJsonPath(), JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
  await chmod(configJsonPath(), 0o600).catch(() => {})
}

async function resolveBaseUrl({ baseUrl, account = 'default', allowInsecureHttp = false }) {
  const cfg = await readConfigMap()
  const savedUrl = cfg.accounts?.[account]?.baseUrl
  const savedOrigin = cfg.accounts?.[account]?.origin || (savedUrl ? new URL(savedUrl).origin : undefined)
  const chosen = baseUrl || process.env.ATOMHOUSE_BASE_URL || savedUrl || DEFAULT_BASE_URL
  const normalized = normalizeBaseUrl(chosen, allowInsecureHttp)
  return { baseUrl: normalized, targetOrigin: new URL(normalized).origin, savedOrigin }
}

async function saveToken(token, { account = 'default' } = {}) {
  const value = String(token || '').trim()
  if (!value) throw new Error('token is empty')
  const file = credentialPath(account)
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  await chmod(path.dirname(file), 0o700).catch(() => {})
  await writeFile(file, value + '\n', { mode: 0o600 })
  await chmod(file, 0o600).catch(() => {})
  return file
}

async function readToken({ account = 'default' } = {}) {
  if (process.env.ATOMHOUSE_TOKEN) return process.env.ATOMHOUSE_TOKEN.trim()
  try {
    return (await readFile(credentialPath(account), 'utf8')).trim()
  } catch {
    return ''
  }
}

async function removeToken({ account = 'default' } = {}) {
  await unlink(credentialPath(account)).catch(() => {})
}

function promptQuestion(stdin, stderr, label) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stderr })
    rl.question(label, (answer) => {
      rl.close()
      resolve(answer)
    })
  })
}

function promptSecret(stdin, stderr, label) {
  if (typeof stdin.setRawMode !== 'function') {
    return promptQuestion(stdin, stderr, label)
  }
  return new Promise((resolve, reject) => {
    stderr.write(label)
    const wasRaw = Boolean(stdin.isRaw)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    const cleanup = () => {
      stdin.removeListener('data', onData)
      try {
        stdin.setRawMode(wasRaw)
      } catch {}
      stdin.pause()
      stderr.write('\n')
    }
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          cleanup()
          resolve(value)
          return
        }
        if (ch === '\u0003') {
          cleanup()
          reject(new Error('input cancelled'))
          return
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1)
        } else if (ch >= ' ') {
          value += ch
        }
      }
    }
    stdin.on('data', onData)
  })
}

function selfScriptArg() {
  if (!process.argv[1]) return 'scripts/atomhouse.mjs'
  const rel = path.relative(process.cwd(), process.argv[1])
  return rel && !rel.startsWith('..') ? rel : process.argv[1]
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function parseBool(v) {
  const s = String(v).trim().toLowerCase()
  if (s === 'true' || s === '1' || s === 'yes') return true
  if (s === 'false' || s === '0' || s === 'no') return false
  throw new Error(`invalid boolean "${v}"`)
}

function parseJsonArg(v, label) {
  try {
    return JSON.parse(v)
  } catch (e) {
    throw new Error(`invalid JSON for ${label}: ${e.message}`)
  }
}

function parseCsv(v) {
  return String(v).split(',').map((s) => s.trim()).filter(Boolean)
}

function parseNumFlag(v, key) {
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error(`invalid number for ${key}: "${v}"`)
  return n
}

export function parseFlags(argv) {
  const positionals = []
  const opts = { jsonFlag: undefined, wait: false, count: false, allowInsecureHttp: false }
  const valFlags = {
    '--domain': 'domain',
    '-w': 'workspace', '--workspace': 'workspace',
    '-a': 'app', '--app': 'app',
    '-s': 'site', '--site': 'site',
    '--slug': 'slug', '--name': 'name', '--title': 'title', '--index-file': 'indexFile', '--release': 'release', '--from-release': 'fromRelease',
    '--description': 'description', '--desc': 'description',
    '--note': 'note', '--reason': 'reason', '--capability': 'capability', '--status': 'status',
    '--icp': 'icpNote', '--confirm': 'confirm',
    '--prefix': 'prefix', '--content-type': 'contentType', '--content': 'content',
    '--encoding': 'encoding', '--out': 'outFile',
    '--method': 'method', '--sql': 'sql', '--source': 'source', '--schema': 'schema',
    '--user-id': 'userId', '--atom-id': 'atomId', '--email': 'email', '--role': 'role', '--label': 'label',
    '--url': 'url', '--auth-type': 'authType', '--auth-key': 'authKey', '--auth-secret': 'authSecret',
    '--auth-secret-env': 'authSecretEnv',
    '--methods': 'methods', '--builtin-tools': 'builtinTools',
    '--provider': 'provider', '--model': 'model',
    '--kind': 'kind', '--at': 'at', '--table': 'table', '--events': 'events',
    '-f': 'file', '--file': 'file', '--data-file': 'dataFile', '--json': 'jsonFlag',
    '--base-url': 'baseUrl', '--account': 'account', '--client': 'clientName', '--visibility': 'visibility', '--dir': 'dir',
    '--tagline': 'tagline', '--description-file': 'descriptionFile', '--category': 'category',
    '--access-mode': 'accessMode', '--q': 'q', '--order': 'order', '--caption': 'caption',
    '--summary': 'summary', '--content-file': 'contentFile', '--cover': 'cover', '--id': 'id',
    '--connection': 'connection', '--target': 'target', '--write-mode': 'writeMode',
    '--version-col': 'versionCol', '--error-policy': 'errorPolicy', '--webhook-auth': 'webhookAuth',
    '--agent': 'agent', '--mode': 'mode', '--instruction': 'instruction', '--lang': 'lang',
    '--secrets-file': 'secretsFile', '--mapping-file': 'mappingFile', '--sample-file': 'sampleFile',
  }
  const numFlags = {
    '--limit': 'limit', '--offset': 'offset', '--timeout-ms': 'timeoutMs',
    '--max-steps': 'maxSteps', '--interval-secs': 'intervalSecs',
    '--weekday': 'weekday', '--month-day': 'monthDay',
  }
  const jsonFlags = {
    '--filters': 'filters', '--sort': 'sort', '--columns': 'columns',
    '--updates': 'updates', '--keys': 'keys', '--body': 'body', '--query': 'query',
    '--config': 'config', '--secrets': 'secrets', '--schedule': 'schedule', '--mapping': 'mapping',
  }
  const csvFlags = { '--primary-key': 'primaryKey', '--pk': 'pk', '--ids': 'ids', '--sources': 'sources', '--users': 'users', '--roles': 'roles', '--tags': 'tags' }

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const eq = a.indexOf('=')
    const key = eq > 0 ? a.slice(0, eq) : a
    const take = () => {
      if (eq > 0) return a.slice(eq + 1)
      if (i + 1 >= argv.length) throw new Error(`${key} needs a value`)
      return argv[++i]
    }
    if (a === '-h' || a === '--help') opts.help = true
    else if (a === '--json' && positionals[0] === 'capabilities') opts.json = true
    else if (a === '--wait') opts.wait = true
    else if (a === '--all') opts.all = true
    else if (a === '--check') opts.check = true
    else if (a === '--force') opts.force = true
    else if (a === '--full') opts.full = true
    else if (a === '--no-upgrade') opts.noUpgrade = true
    else if (a === '--count') opts.count = true
    else if (a === '--mine') opts.mine = true
    else if (a === '--allow-insecure-http') opts.allowInsecureHttp = true
    else if (a === '--approve') opts.decision = 'approve'
    else if (a === '--reject') opts.decision = 'reject'
    else if (a === '--enable') opts.enabledFlag = true
    else if (a === '--disable') opts.enabledFlag = false
    else if (a === '--ai-tool') opts.aiToolFlag = true
    else if (a === '--no-ai-tool') opts.aiToolFlag = false
    else if (a === '--webhook') opts.webhook = true
    else if (a === '--truncate') opts.truncate = true
    else if (a === '--ignore') opts.ignore = true
    else if (key === '--external-mcp') opts.externalMcp = parseBool(take())
    else if (key === '--requests-open') opts.requestsOpen = parseBool(take())
    else if (key === '--guest-ai') opts.guestAi = parseBool(take())
    else if (key === '--guest-functions') opts.guestFunctions = parseBool(take())
    else if (valFlags[key]) {
      const field = valFlags[key]
      const value = take()
      if (['workspace', 'app', 'site', 'release', 'fromRelease'].includes(field)) {
        if (!value.trim() || value.startsWith('-') || value !== value.trim()) throw new Error(`${key} needs a valid target`)
        if (opts[field] !== undefined && opts[field] !== value) throw new Error(`Conflicting ${field} targets`)
      }
      opts[field] = value
    }
    else if (numFlags[key]) opts[numFlags[key]] = parseNumFlag(take(), key)
    else if (jsonFlags[key]) opts[jsonFlags[key]] = parseJsonArg(take(), key)
    else if (csvFlags[key]) opts[csvFlags[key]] = parseCsv(take())
    else if (a.startsWith('-')) throw new Error(`unknown option: ${a}`)
    else positionals.push(a)
  }
  return { positionals, opts }
}

async function readExtraJson(opts, stdinStream) {
  if (opts.dataFile) {
    const raw = await readFile(path.resolve(opts.dataFile), 'utf8')
    return raw.trim() ? JSON.parse(raw) : {}
  }
  if (opts.jsonFlag === '-') {
    if (!stdinStream) return {}
    const chunks = []
    for await (const c of stdinStream) chunks.push(c)
    const raw = Buffer.concat(chunks).toString('utf8').trim()
    return raw ? JSON.parse(raw) : {}
  }
  if (opts.jsonFlag !== undefined) {
    return opts.jsonFlag.trim() ? JSON.parse(opts.jsonFlag) : {}
  }
  return {}
}

const MAX_FILE_BYTES = 25 * 1024 * 1024

function normalizeEncoding(enc) {
  if (!enc) return undefined
  const low = String(enc).trim().toLowerCase()
  return low === 'utf-8' ? 'utf8' : low
}

function inferMediaContentType(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  switch (ext) {
    case '.png': return 'image/png'
    case '.jpg':
    case '.jpeg': return 'image/jpeg'
    case '.webp': return 'image/webp'
    case '.gif': return 'image/gif'
    case '.mp4': return 'video/mp4'
    case '.webm': return 'video/webm'
    default: return ''
  }
}

async function readFileContent(filePath, explicitEncoding) {
  const buf = await readFile(path.resolve(filePath))
  if (buf.byteLength > MAX_FILE_BYTES) {
    throw new Error(`file "${filePath}" exceeds 25 MB limit (${buf.byteLength} bytes)`)
  }
  const forced = normalizeEncoding(explicitEncoding)
  if (forced === 'base64') return { content: buf.toString('base64'), encoding: 'base64' }
  if (forced === 'utf8') return { content: buf.toString('utf8'), encoding: 'utf8' }
  if (forced) return { content: buf.toString('utf8'), encoding: forced }
  if (buf.includes(0)) return { content: buf.toString('base64'), encoding: 'base64' }
  const text = buf.toString('utf8')
  if (Buffer.from(text, 'utf8').equals(buf)) return { content: text, encoding: 'utf8' }
  return { content: buf.toString('base64'), encoding: 'base64' }
}

async function readUploadContent(opts, extra, label) {
  const enc = normalizeEncoding(opts.encoding)
  if (opts.file) return readFileContent(opts.file, enc)
  if (opts.content !== undefined) return { content: opts.content, ...(enc ? { encoding: enc } : {}) }
  if (extra.content !== undefined) return enc ? { encoding: enc } : {}
  throw new Error(`${label} requires --file <path> or --content <text>`)
}

function userSelectorArgs(opts, extra, label) {
  if (!opts.userId && !opts.atomId && !opts.email && !extra.user_id && !extra.atom_id && !extra.email) {
    throw new Error(`${label} requires one of --user-id, --atom-id, or --email`)
  }
  return {
    ...(opts.userId ? { user_id: opts.userId } : {}),
    ...(opts.atomId ? { atom_id: opts.atomId } : {}),
    ...(opts.email ? { email: opts.email } : {}),
  }
}

function requireVal(val, label) {
  if (val === undefined || val === null || String(val).trim() === '') {
    throw new Error(`missing required ${label}`)
  }
  return val
}

function nativeRequest(urlStr, { method = 'GET', headers = {}, body, timeoutMs = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr)
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.request(
      u,
      { method, headers },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const buf = Buffer.concat(chunks)
          const status = res.statusCode || 0
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: {
              get(name) {
                const v = res.headers[String(name).toLowerCase()]
                return Array.isArray(v) ? v.join(', ') : (v ?? null)
              },
            },
            text: async () => buf.toString('utf8'),
            arrayBuffer: async () => buf,
          })
        })
      },
    )
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`request timed out after ${timeoutMs}ms`))
    })
    req.on('error', reject)
    if (body !== undefined) req.write(body)
    req.end()
  })
}

async function doHttp(fetchImpl, url, init = {}, timeoutMs = 60_000) {
  if (typeof fetchImpl !== 'function') {
    return nativeRequest(url, { ...init, timeoutMs })
  }
  const hasAbort = typeof AbortController === 'function'
  const controller = hasAbort ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    return await fetchImpl(url, controller ? { ...init, signal: controller.signal } : init)
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function fetchJson(fetchImpl, url, init = {}) {
  const res = await doHttp(fetchImpl, url, init, 60_000)
  const text = await res.text()
  let parsed = null
  if (text.trim()) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { raw: text }
    }
  }
  if (!res.ok) {
    const msg = parsed?.error?.message || parsed?.message || parsed?.error || text || `HTTP ${res.status}`
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
    err.status = res.status
    err.body = parsed
    throw err
  }
  return parsed
}

async function mcpRequest(fetchImpl, baseUrl, token, method, params = {}) {
  const res = await doHttp(
    fetchImpl,
    `${baseUrl}/api/v1/mcp`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    },
    60_000,
  )
  const raw = await res.text()
  const ct = (res.headers.get('content-type') || '').toLowerCase()
  let payload = null
  if (ct.includes('text/event-stream')) {
    const dataLines = raw
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter((l) => l && l !== '[DONE]')
    if (dataLines.length > 0) payload = JSON.parse(dataLines[dataLines.length - 1])
  } else if (raw.trim()) {
    payload = JSON.parse(raw)
  }
  if (!res.ok) {
    const msg = payload?.error?.message || raw || `HTTP ${res.status}`
    throw new Error(`MCP error (${res.status}): ${msg}`)
  }
  if (payload?.error) {
    throw new Error(`MCP error: ${payload.error.message || JSON.stringify(payload.error)}`)
  }
  return payload?.result
}

async function mcpCall(fetchImpl, baseUrl, token, name, args = {}) {
  const result = await mcpRequest(fetchImpl, baseUrl, token, 'tools/call', { name, arguments: args })
  if (result?.isError) {
    throw new Error(formatToolOutput(result))
  }
  return result
}

async function mcpToolsList(fetchImpl, baseUrl, token) {
  return mcpRequest(fetchImpl, baseUrl, token, 'tools/list', {})
}

function formatToolOutput(result) {
  if (!result || typeof result !== 'object') return String(result ?? '')
  if (result.structuredContent !== undefined) {
    return JSON.stringify(result.structuredContent, null, 2)
  }
  const content = Array.isArray(result.content) ? result.content : []
  const text = content
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
  return text || JSON.stringify(result, null, 2)
}

// Check before dispatch, including REST and directory operations that bypass resolveMcpCommand.
function validateReleaseTarget([cmd, sub, action], opts) {
  if (opts.fromRelease !== undefined && !(cmd === 'release' && sub === 'create')) {
    throw new Error('--from-release is only supported by release create')
  }
  if (opts.release === undefined) return
  if (typeof opts.release !== 'string' || !opts.release.trim()) throw new Error('Invalid release ID')
  if (cmd === 'site' && sub === 'download' && opts.all) {
    throw new Error('The site manifest is live only. Download individual draft paths with --release ID.')
  }
  if ((cmd === 'table' && sub !== 'model') || cmd === 'sql' ||
      (cmd === 'app' && sub === 'ai' && ['get', 'set'].includes(action)) ||
      (cmd === 'fn' && ['test', 'call', 'deploy', 'list'].includes(sub)) ||
      (cmd === 'site' && ['upload', 'download'].includes(sub))) return
  throw new Error('This command does not support draft data. No request sent. Check the target before operating on live.')
}

function withScope(baseArgs, opts) {
  const out = { ...baseArgs }
  if (opts.workspace && out.workspace === undefined) out.workspace = opts.workspace
  if (opts.app && out.app === undefined) out.app = opts.app
  if (opts.site && out.site === undefined) out.site = opts.site
  return out
}

async function resolveMcpCommand(positionals, opts, stdinStream, { skillVersion } = {}) {
  const cmd = positionals[0]
  const sub = positionals[1]
  const sub2 = positionals[2]
  const extra = await readExtraJson(opts, stdinStream)
  for (const field of ['workspace', 'app', 'site', 'release']) {
    if (opts[field] !== undefined && extra?.[field] !== undefined && opts[field] !== extra[field]) {
      throw new Error(`Conflicting ${field} targets in flags and JSON`)
    }
  }
  if (cmd !== 'release' && extra?.release !== undefined) validateReleaseTarget(positionals, extra)
  if (cmd === 'release' && sub2 && extra?.release !== undefined && sub2 !== extra.release) {
    throw new Error('Conflicting release targets')
  }
  const merge = (obj) => withScope({ ...(Array.isArray(extra) ? {} : extra), ...obj, ...(opts.release ? { release: opts.release } : {}) }, opts)

  if (cmd === 'whoami') {
    return {
      tool: 'bootstrap',
      args: merge({
        detail: opts.full ? 'full' : 'summary',
        ...(skillVersion ? { skill_version: skillVersion } : {}),
      }),
    }
  }

  if (cmd === 'workspace') {
    if (sub === 'info') {
      return {
        tool: 'bootstrap',
        args: merge({
          detail: opts.full ? 'full' : 'summary',
          ...(skillVersion ? { skill_version: skillVersion } : {}),
        }),
      }
    }
    if (sub === 'query') {
      return { tool: 'query_workspace', args: merge({ sql: requireVal(sub2 || opts.sql || extra.sql, '<sql>') }) }
    }
    if (sub === 'test-account') {
      if (sub2 === 'borrow') return { tool: 'test_account', args: merge({}) }
      if (sub2 === 'return') return { tool: 'return_test_account', args: merge({}) }
      throw new Error('usage: workspace test-account <borrow|return> [-w WS]')
    }
    if (sub === 'member') {
      if (sub2 === 'add') {
        return {
          tool: 'add_member',
          args: merge({
            ...userSelectorArgs(opts, extra, 'workspace member add'),
            ...(opts.role ? { role: opts.role } : {}),
          }),
        }
      }
      if (sub2 === 'remove') {
        return {
          tool: 'remove_member',
          args: merge(userSelectorArgs(opts, extra, 'workspace member remove')),
        }
      }
      throw new Error('usage: workspace member <add|remove> <--user-id ID|--atom-id ID|--email EMAIL> [-w WS]')
    }
    throw new Error('usage: workspace <info|query <sql>|test-account <borrow|return>|member <add|remove>>')
  }

  if (cmd === 'app') {
    if (sub === 'create') {
      const rawName = sub2 || opts.name || extra.name
      const rawSlug = opts.slug || extra.slug
      const derivedSlug = rawSlug || (rawName
        ? String(rawName).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16)
        : undefined)
      if (rawName && !derivedSlug) {
        throw new Error(`cannot derive slug from "${rawName}"; pass --slug <1-16 lowercase [a-z0-9]>`)
      }
      const finalName = requireVal(rawName || rawSlug, '<name> (or --slug)')
      return {
        tool: 'create_app',
        args: merge({
          name: finalName,
          slug: requireVal(derivedSlug, '--slug'),
          ...(opts.description !== undefined ? { description: opts.description } : {}),
          ...(opts.workspace ? { workspace: opts.workspace } : {}),
        }),
      }
    }
    if (sub === 'update') {
      const app = requireVal(opts.app || extra.app, '-a/--app')
      return {
        tool: 'update_app',
        args: merge({
          app,
          ...(opts.name !== undefined ? { name: opts.name } : {}),
          ...(opts.description !== undefined ? { description: opts.description } : {}),
          ...(opts.requestsOpen !== undefined ? { requests_open: opts.requestsOpen } : {}),
        }),
      }
    }
    if (sub === 'ai') {
      const app = requireVal(opts.app || extra.app, '--app')
      if (sub2 === 'get') return { tool: 'get_app_ai_config', args: merge({ app }) }
      if (sub2 === 'set') {
        return {
          tool: 'set_app_ai_config',
          args: merge({
            app,
            ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
            ...(opts.model !== undefined ? { model: opts.model } : {}),
            ...(opts.builtinTools !== undefined ? { builtin_tools: parseCsv(opts.builtinTools) } : {}),
            ...(opts.externalMcp !== undefined ? { external_mcp_enabled: opts.externalMcp } : {}),
            ...(opts.maxSteps !== undefined ? { agent_max_steps: opts.maxSteps } : {}),
          }),
        }
      }
      throw new Error('usage: app ai <get|set> --app <app>')
    }
    if (sub === 'access') {
      const app = requireVal(opts.app || extra.app, '--app')
      if (sub2 === 'request') {
        const reason = opts.reason ?? opts.note
        return {
          tool: 'request_app_access',
          args: merge({
            app,
            ...(opts.capability !== undefined ? { capability: opts.capability } : {}),
            ...(reason !== undefined ? { reason } : {}),
          }),
        }
      }
      if (sub2 === 'list') return { tool: 'list_access_requests', args: merge({ app, ...(opts.status ? { status: opts.status } : {}) }) }
      if (sub2 === 'review') {
        const requestId = requireVal(positionals[3] || extra.request_id, '<request-id>')
        const decision = requireVal(opts.decision || extra.decision, '--approve or --reject')
        return {
          tool: 'review_access_request',
          args: merge({ app, request_id: requestId, decision, ...(opts.note ? { note: opts.note } : {}) }),
        }
      }
      throw new Error('usage: app access <request|list|review> --app <app>')
    }
    if (sub === 'role') {
      const app = requireVal(opts.app || extra.app, '--app')
      if (sub2 === 'list') return { tool: 'list_app_roles', args: merge({ app }) }
      if (sub2 === 'set') {
        const name = requireVal(positionals[3] || extra.name, '<name>')
        let labelVal
        if (opts.label !== undefined) {
          const rawLabel = String(opts.label).trim()
          labelVal = rawLabel.startsWith('{') ? parseJsonArg(rawLabel, '--label') : opts.label
        }
        return {
          tool: 'set_app_role',
          args: merge({
            app,
            name,
            ...(labelVal !== undefined ? { label: labelVal } : {}),
            ...(opts.description !== undefined ? { description: opts.description } : {}),
            ...(opts.guestAi !== undefined ? { guest_ai: opts.guestAi } : {}),
            ...(opts.guestFunctions !== undefined ? { guest_functions: opts.guestFunctions } : {}),
          }),
        }
      }
      if (sub2 === 'assign') {
        const role = requireVal(positionals[3] || extra.role, '<role>')
        return {
          tool: 'assign_app_role',
          args: merge({
            app,
            role,
            ...userSelectorArgs(opts, extra, 'app role assign'),
          }),
        }
      }
      if (sub2 === 'revoke') {
        return {
          tool: 'revoke_app_role',
          args: merge({
            app,
            ...userSelectorArgs(opts, extra, 'app role revoke'),
          }),
        }
      }
      if (sub2 === 'delete') {
        const name = requireVal(positionals[3] || extra.name, '<name>')
        return { tool: 'delete_app_role', args: merge({ app, name }) }
      }
      throw new Error('usage: app role <list|set|assign|revoke|delete> --app <app>')
    }
    throw new Error('usage: app <create|update|ai|access|role>')
  }

  if (cmd === 'table') {
    const app = requireVal(opts.app || extra.app, '--app')
    if (sub === 'list') return { tool: 'list_tables', args: merge({ app }) }
    if (sub === 'describe') return { tool: 'describe_table', args: merge({ app, table: requireVal(sub2 || extra.table, '<table>') }) }
    if (sub === 'create') {
      const columns = opts.columns ?? extra.columns
      requireVal(columns, '--columns (or --json/--data-file)')
      return {
        tool: 'create_table',
        args: merge({
          app,
          table: requireVal(sub2 || extra.table, '<table>'),
          columns,
          ...(opts.primaryKey !== undefined ? { primary_key: opts.primaryKey } : {}),
        }),
      }
    }
    if (sub === 'drop') {
      const table = requireVal(sub2 || extra.table, '<table>')
      return { tool: 'drop_table', args: merge({ app, table, confirm: requireVal(opts.confirm || extra.confirm, '--confirm <table>') }) }
    }
    if (sub === 'read') {
      return {
        tool: 'read_rows',
        args: merge({
          app,
          table: requireVal(sub2 || extra.table, '<table>'),
          ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
          ...(opts.offset !== undefined ? { offset: opts.offset } : {}),
          ...(opts.count ? { count: true } : {}),
          ...(opts.filters !== undefined ? { filters: opts.filters } : {}),
          ...(opts.sort !== undefined ? { sort: opts.sort } : {}),
        }),
      }
    }
    if (sub === 'insert') {
      const table = requireVal(sub2 || extra.table, '<table>')
      const rows = Array.isArray(extra) ? extra : extra.rows
      if (!Array.isArray(rows) || rows.length === 0) throw new Error('table insert requires non-empty rows via --json or --data-file')
      return { tool: 'insert_rows', args: merge({ app, table, rows }) }
    }
    if (sub === 'update') {
      const table = requireVal(sub2 || extra.table, '<table>')
      const updates = opts.updates ?? (Array.isArray(extra) ? extra : extra.updates)
      if (!Array.isArray(updates) || updates.length === 0) throw new Error('table update requires --updates or --json array')
      return { tool: 'update_rows', args: merge({ app, table, updates }) }
    }
    if (sub === 'delete') {
      const table = requireVal(sub2 || extra.table, '<table>')
      const keys = opts.keys ?? (Array.isArray(extra) ? extra : extra.keys)
      if (!Array.isArray(keys) || keys.length === 0) throw new Error('table delete requires --keys or --json array')
      return { tool: 'delete_rows', args: merge({ app, table, keys }) }
    }
    if (sub === 'model') {
      if (sub2 === 'list') return { tool: 'list_models', args: merge({ app }) }
      if (sub2 === 'create') {
        const name = requireVal(positionals[3] || extra.name, '<model-name>')
        const definition = requireVal(opts.sql || extra.definition, '--sql <select-sql>')
        return {
          tool: 'create_model',
          args: merge({
            app,
            name,
            definition,
            ...(opts.description !== undefined ? { description: opts.description } : {}),
            ...(opts.sources !== undefined ? { sources: opts.sources } : {}),
          }),
        }
      }
      throw new Error('usage: table model <list|create> --app <app>')
    }
    throw new Error('usage: table <list|describe|create|drop|read|insert|update|delete|model> --app <app>')
  }

  if (cmd === 'sql') {
    const app = requireVal(opts.app || extra.app, '--app')
    const sql = requireVal(sub || opts.sql || extra.sql, '<sql>')
    return { tool: 'query', args: merge({ app, sql }) }
  }

  if (cmd === 'object') {
    const app = requireVal(opts.app || extra.app, '--app')
    if (sub === 'list') {
      return {
        tool: 'list_objects',
        args: merge({
          app,
          ...(opts.prefix !== undefined ? { prefix: opts.prefix } : {}),
          ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
        }),
      }
    }
    if (sub === 'get') {
      return {
        tool: 'get_object',
        args: merge({
          app,
          key: requireVal(sub2 || extra.key, '<key>'),
          ...(opts.encoding ? { encoding: opts.encoding } : {}),
        }),
      }
    }
    if (sub === 'delete') return { tool: 'delete_object', args: merge({ app, key: requireVal(sub2 || extra.key, '<key>') }) }
    if (sub === 'put') {
      const key = requireVal(sub2 || extra.key, '<key>')
      const contentArgs = await readUploadContent(opts, extra, 'object put')
      return {
        tool: 'put_object',
        args: merge({
          app,
          key,
          ...contentArgs,
          ...(opts.contentType ? { content_type: opts.contentType } : {}),
          ...(opts.visibility ? { visibility: opts.visibility } : {}),
          ...(opts.users ? { allowed_users: opts.users } : {}),
          ...(opts.roles ? { allowed_roles: opts.roles } : {}),
        }),
      }
    }
    if (sub === 'acl') {
      const key = requireVal(sub2 || extra.key, '<key>')
      const visibility = requireVal(opts.visibility || extra.visibility, '--visibility <app|private|users|roles>')
      return {
        tool: 'set_object_acl',
        args: merge({
          app,
          key,
          visibility,
          ...(opts.users ? { allowed_users: opts.users } : {}),
          ...(opts.roles ? { allowed_roles: opts.roles } : {}),
        }),
      }
    }
    throw new Error('usage: object <list|get|put|acl|delete> --app <app>')
  }

  if (cmd === 'site') {
    const app = requireVal(opts.app || extra.app, '--app')
    if (sub === 'status') return { tool: 'site_status', args: merge({ app }) }
    if (sub === 'publish') {
      return {
        tool: 'publish_site',
        args: merge({
          app,
          ...(opts.slug ? { slug: opts.slug } : {}),
          ...(opts.title ? { title: opts.title } : {}),
          ...(opts.indexFile ? { index_file: opts.indexFile } : {}),
        }),
      }
    }
    if (sub === 'unpublish') return { tool: 'unpublish_site', args: merge({ app }) }
    if (sub === 'upload') {
      const remotePath = requireVal(sub2 || extra.path, '<remote-path>')
      const contentArgs = await readUploadContent(opts, extra, 'site upload')
      return {
        tool: 'upload_site_file',
        args: merge({
          app,
          path: remotePath,
          ...contentArgs,
        }),
      }
    }
    if (sub === 'download') {
      const remotePath = requireVal(sub2 || extra.path, '<remote-path> (or --all --out <dir>)')
      const enc = normalizeEncoding(opts.encoding)
      return {
        tool: 'get_site_file',
        args: merge({
          app,
          path: remotePath,
          ...(enc ? { encoding: enc } : {}),
        }),
      }
    }
    if (sub === 'origins') {
      if (sub2 === 'set') {
        const raw = positionals[3]
        const origins = raw ? parseCsv(raw) : extra.origins
        if (!Array.isArray(origins)) throw new Error('site origins set requires <origin1,origin2>')
        return { tool: 'set_site_connect_origins', args: merge({ app, origins }) }
      }
      if (sub2 === 'clear') {
        return { tool: 'set_site_connect_origins', args: merge({ app, origins: [] }) }
      }
      throw new Error('usage: site origins <set <origin1,origin2> | clear> --app <app>')
    }
    if (sub === 'connection') {
      if (sub2 === 'list') return { tool: 'list_site_connections', args: merge({ app }) }
      if (sub2 === 'set') {
        const base_url = requireVal(opts.url ?? extra.base_url, '--url')
        let auth_secret = opts.authSecret
        if (opts.authSecretEnv) {
          auth_secret = requireVal(process.env[opts.authSecretEnv], `env var ${opts.authSecretEnv}`)
        }
        return {
          tool: 'set_site_connection',
          args: merge({
            app,
            name: requireVal(positionals[3] || extra.name, '<name>'),
            base_url,
            ...(opts.authType !== undefined ? { auth_type: opts.authType } : {}),
            ...(opts.authKey !== undefined ? { auth_key: opts.authKey } : {}),
            ...(auth_secret !== undefined ? { auth_secret } : {}),
            ...(opts.methods !== undefined ? { allowed_methods: parseCsv(opts.methods) } : {}),
            ...(opts.timeoutMs !== undefined ? { timeout_ms: opts.timeoutMs } : {}),
            ...(opts.enabledFlag !== undefined ? { enabled: opts.enabledFlag } : {}),
          }),
        }
      }
      if (sub2 === 'delete') return { tool: 'delete_site_connection', args: merge({ app, name: requireVal(positionals[3] || extra.name, '<name>') }) }
      throw new Error('usage: site connection <list|set|delete> --app <app>')
    }
    if (sub === 'domain') {
      if (sub2 === 'list') return { tool: 'list_site_domains', args: merge({ app }) }
      if (sub2 === 'add') {
        return {
          tool: 'add_site_domain',
          args: merge({ app, domain: requireVal(positionals[3] || extra.domain, '<domain>'), ...(opts.icpNote ? { icp_note: opts.icpNote } : {}) }),
        }
      }
      if (sub2 === 'verify') return { tool: 'verify_site_domain', args: merge({ app, domain: requireVal(positionals[3] || extra.domain, '<domain>') }) }
      if (sub2 === 'delete') return { tool: 'delete_site_domain', args: merge({ app, domain: requireVal(positionals[3] || extra.domain, '<domain>') }) }
      throw new Error('usage: site domain <list|add|verify|delete> --app <app>')
    }
    throw new Error('usage: site <status|publish|unpublish|upload|origins|connection|domain> --app <app>')
  }

  if (cmd === 'fn') {
    if (sub === 'task') {
      if (sub2 === 'start') {
        const app = requireVal(opts.app || extra.app, '--app')
        const name = requireVal(positionals[3] || extra.name, '<name>')
        return {
          tool: 'start_function_task',
          args: merge({
            app,
            name,
            ...(opts.method ? { method: String(opts.method).toUpperCase() } : {}),
            ...(opts.body !== undefined ? { body: opts.body } : {}),
            ...(opts.query !== undefined ? { query: opts.query } : {}),
          }),
        }
      }
      if (sub2 === 'status') {
        const taskId = requireVal(positionals[3] || extra.task_id, '<task-id>')
        return { tool: 'get_function_task', args: merge({ task_id: taskId }) }
      }
      throw new Error('usage: fn task <start <name> -a <app> | status <task-id> [-w WS]>')
    }
    const app = requireVal(opts.app || extra.app, '--app')
    if (sub === 'list') return { tool: 'list_functions', args: merge({ app }) }
    if (sub === 'deploy') {
      const name = requireVal(sub2 || extra.name, '<name>')
      const source = opts.file ? await readFile(path.resolve(opts.file), 'utf8') : (opts.source ?? requireVal(extra.source, '--file <js-file> or --source'))
      return {
        tool: 'deploy_function',
        args: merge({
          app,
          name,
          source,
          ...(opts.description !== undefined ? { description: opts.description } : {}),
          ...(opts.method ? { method: String(opts.method).toLowerCase() } : {}),
          ...(opts.timeoutMs !== undefined ? { timeout_ms: opts.timeoutMs } : {}),
          ...(opts.aiToolFlag !== undefined ? { ai_tool: opts.aiToolFlag } : {}),
        }),
      }
    }
    if (sub === 'test') {
      const name = requireVal(sub2 || extra.name, '<name>')
      const source = opts.file ? await readFile(path.resolve(opts.file), 'utf8') : (opts.source ?? extra.source)
      return {
        tool: 'test_function',
        args: merge({
          app,
          name,
          ...(source !== undefined ? { source } : {}),
          ...(opts.method ? { method: String(opts.method).toUpperCase() } : {}),
          ...(opts.body !== undefined ? { body: opts.body } : {}),
          ...(opts.query !== undefined ? { query: opts.query } : {}),
        }),
      }
    }
    if (sub === 'call') {
      const name = requireVal(sub2 || extra.name, '<name>')
      return {
        tool: 'call_function',
        args: merge({
          app,
          name,
          ...(opts.method ? { method: String(opts.method).toUpperCase() } : {}),
          ...(opts.body !== undefined ? { body: opts.body } : {}),
          ...(opts.query !== undefined ? { query: opts.query } : {}),
        }),
      }
    }
    if (sub === 'ai-tool') {
      const fnName = requireVal(sub2 || extra.function, '<name>')
      const aiTool = opts.enabledFlag ?? extra.ai_tool
      if (typeof aiTool !== 'boolean') throw new Error('fn ai-tool requires --enable or --disable')
      return {
        tool: 'set_function_tool',
        args: merge({
          app,
          function: fnName,
          ai_tool: aiTool,
          ...(opts.description !== undefined ? { description: opts.description } : {}),
          ...(opts.schema !== undefined ? { schema: opts.schema } : {}),
        }),
      }
    }
    if (sub === 'trigger') {
      if (sub2 === 'list') return { tool: 'list_triggers', args: merge({ app, function: requireVal(positionals[3] || extra.function, '<fn-name>') }) }
      if (sub2 === 'create') {
        const kind = requireVal(opts.kind || extra.kind, '--kind <schedule|calendar|table_change>')
        return {
          tool: 'create_trigger',
          args: merge({
            app,
            function: requireVal(positionals[3] || extra.function, '<fn-name>'),
            kind,
            ...(opts.intervalSecs !== undefined ? { interval_secs: opts.intervalSecs } : {}),
            ...(opts.at ? { at: opts.at } : {}),
            ...(opts.weekday !== undefined ? { weekday: opts.weekday } : {}),
            ...(opts.monthDay !== undefined ? { month_day: opts.monthDay } : {}),
            ...(opts.table ? { table: opts.table } : {}),
            ...(opts.events ? { events: opts.events } : {}),
          }),
        }
      }
      if (sub2 === 'delete') {
        const fnName = requireVal(positionals[3] || extra.function, '<fn-name>')
        const triggerId = requireVal(positionals[4] || extra.trigger_id, '<trigger-id>')
        return { tool: 'delete_trigger', args: merge({ app, function: fnName, trigger_id: triggerId }) }
      }
      throw new Error('usage: fn trigger <list|create|delete> --app <app>')
    }
    throw new Error('usage: fn <list|deploy|test|call|ai-tool|trigger> --app <app>')
  }

  if (cmd === 'release') {
    const app = requireVal(opts.app || extra.app, '--app')
    if (sub === 'list') return { tool: 'list_releases', args: merge({ app }) }
    if (sub === 'create') return { tool: 'create_release', args: merge({ app, ...(opts.fromRelease ? { from_release: opts.fromRelease } : {}), ...(opts.note !== undefined ? { note: opts.note } : {}) }) }
    if (sub === 'review') return { tool: 'review_release', args: merge({ app, release: requireVal(sub2 || extra.release, '<release>') }) }
    if (sub === 'promote') return { tool: 'promote_release', args: merge({ app, release: requireVal(sub2 || extra.release, '<release>') }) }
    if (sub === 'discard') return { tool: 'discard_release', args: merge({ app, release: requireVal(sub2 || extra.release, '<release>') }) }
    throw new Error('usage: release <list|create|review|promote|discard> --app <app>')
  }

  if (cmd === 'showcase') {
    if (sub === 'list') {
      return {
        tool: 'list_showcases',
        args: merge({
          ...(opts.mine ? { mine: true } : {}),
          ...(opts.category !== undefined ? { category: opts.category } : {}),
          ...(opts.accessMode !== undefined ? { access_mode: opts.accessMode } : {}),
          ...(opts.q !== undefined ? { q: opts.q } : {}),
          ...(opts.order !== undefined ? { sort: opts.order } : {}),
          ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
          ...(opts.offset !== undefined ? { offset: opts.offset } : {}),
        }),
      }
    }
    if (sub === 'get') {
      const slug = opts.slug || extra.slug
      if (slug) {
        return { tool: 'get_showcase', args: merge({ slug }) }
      }
      const app = requireVal(opts.app || extra.app, '--slug or --app')
      return {
        tool: 'get_showcase',
        args: merge({ app, ...(opts.site ? { site: opts.site } : {}) }),
      }
    }
    if (sub === 'share') {
      const app = requireVal(opts.app || extra.app, '--app')
      const title = requireVal(opts.title || extra.title, '--title')
      let descriptionMd = opts.description !== undefined ? opts.description : extra.description_md
      if (opts.descriptionFile) {
        descriptionMd = await readFile(path.resolve(opts.descriptionFile), 'utf8')
      }
      return {
        tool: 'upsert_showcase',
        args: merge({
          app,
          title,
          ...(opts.site ? { site: opts.site } : {}),
          ...(opts.tagline !== undefined ? { tagline: opts.tagline } : {}),
          ...(descriptionMd !== undefined ? { description_md: descriptionMd } : {}),
          ...(opts.category !== undefined ? { category: opts.category } : {}),
          ...(opts.tags !== undefined ? { tags: opts.tags } : {}),
          ...(opts.accessMode !== undefined ? { access_mode: opts.accessMode } : {}),
          ...(opts.status !== undefined ? { status: opts.status } : {}),
        }),
      }
    }
    if (sub === 'delete') {
      const app = requireVal(opts.app || extra.app, '--app')
      return {
        tool: 'delete_showcase',
        args: merge({ app, ...(opts.site ? { site: opts.site } : {}) }),
      }
    }
    if (sub === 'media') {
      const app = requireVal(opts.app || extra.app, '--app')
      if (sub2 === 'add') {
        const filePath = requireVal(opts.file, '--file')
        const buf = await readFile(path.resolve(filePath))
        const maxMediaBytes = 30 * 1024 * 1024
        if (buf.byteLength > maxMediaBytes) {
          throw new Error(`media file exceeds 30 MiB limit (${buf.byteLength} bytes)`)
        }
        const contentType = opts.contentType || inferMediaContentType(filePath)
        if (!contentType) {
          throw new Error(`cannot infer media content-type for "${filePath}"; pass --content-type (image/png|image/jpeg|image/webp|image/gif|video/mp4|video/webm)`)
        }
        return {
          tool: 'upload_showcase_media',
          args: merge({
            app,
            ...(opts.site ? { site: opts.site } : {}),
            content_base64: buf.toString('base64'),
            content_type: contentType,
            ...(opts.caption !== undefined ? { caption: opts.caption } : {}),
          }),
        }
      }
      if (sub2 === 'delete') {
        const key = requireVal(positionals[3] || extra.key, '<key>')
        return {
          tool: 'delete_showcase_media',
          args: merge({ app, ...(opts.site ? { site: opts.site } : {}), key }),
        }
      }
      throw new Error('usage: showcase media <add|delete> --app <app>')
    }
    throw new Error('usage: showcase <list|get|share|delete|media> ...')
  }

  if (cmd === 'blog') {
    if (sub === 'list') {
      return {
        tool: 'list_blog_posts',
        args: merge({
          ...(opts.mine ? { mine: true } : {}),
          ...(opts.category !== undefined ? { category: opts.category } : {}),
          ...(opts.q !== undefined ? { q: opts.q } : {}),
          ...(opts.order !== undefined ? { sort: opts.order } : {}),
          ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
          ...(opts.offset !== undefined ? { offset: opts.offset } : {}),
        }),
      }
    }
    if (sub === 'get') {
      const id = opts.id || extra.id
      const slug = opts.slug || extra.slug
      if (id) return { tool: 'get_blog_post', args: merge({ id }) }
      if (slug) return { tool: 'get_blog_post', args: merge({ slug }) }
      throw new Error('usage: blog get <--slug SLUG | --id ID>')
    }
    if (sub === 'create') {
      const title = requireVal(opts.title || extra.title, '--title')
      let contentMd = opts.content !== undefined ? opts.content : extra.content_md
      if (opts.contentFile) {
        contentMd = await readFile(path.resolve(opts.contentFile), 'utf8')
      }
      return {
        tool: 'create_blog_post',
        args: merge({
          title,
          ...(opts.summary !== undefined ? { summary: opts.summary } : {}),
          ...(contentMd !== undefined ? { content_md: contentMd } : {}),
          ...(opts.cover !== undefined ? { cover_url: opts.cover } : {}),
          ...(opts.category !== undefined ? { category: opts.category } : {}),
          ...(opts.tags !== undefined ? { tags: opts.tags } : {}),
          ...(opts.status !== undefined ? { status: opts.status } : {}),
        }),
      }
    }
    if (sub === 'update') {
      const id = opts.id || extra.id
      const slug = opts.slug || extra.slug
      if (!id && !slug) {
        throw new Error('usage: blog update <--id ID | --slug SLUG> [fields...]')
      }
      let contentMd = opts.content !== undefined ? opts.content : extra.content_md
      if (opts.contentFile) {
        contentMd = await readFile(path.resolve(opts.contentFile), 'utf8')
      }
      return {
        tool: 'update_blog_post',
        args: merge({
          ...(id ? { id } : { slug }),
          ...(opts.title !== undefined ? { title: opts.title } : {}),
          ...(opts.summary !== undefined ? { summary: opts.summary } : {}),
          ...(contentMd !== undefined ? { content_md: contentMd } : {}),
          ...(opts.cover !== undefined ? { cover_url: opts.cover } : {}),
          ...(opts.category !== undefined ? { category: opts.category } : {}),
          ...(opts.tags !== undefined ? { tags: opts.tags } : {}),
          ...(opts.status !== undefined ? { status: opts.status } : {}),
        }),
      }
    }
    if (sub === 'delete') {
      const id = opts.id || extra.id
      const slug = opts.slug || extra.slug
      if (id) return { tool: 'delete_blog_post', args: merge({ id }) }
      if (slug) return { tool: 'delete_blog_post', args: merge({ slug }) }
      throw new Error('usage: blog delete <--id ID | --slug SLUG>')
    }
    if (sub === 'media' && sub2 === 'add') {
      const filePath = requireVal(opts.file, '--file')
      const buf = await readFile(path.resolve(filePath))
      const maxMediaBytes = 50 * 1024 * 1024
      if (buf.byteLength > maxMediaBytes) {
        throw new Error(`media file exceeds 50 MiB limit (${buf.byteLength} bytes)`)
      }
      const contentType = opts.contentType || inferMediaContentType(filePath)
      if (!contentType) {
        throw new Error(`cannot infer media content-type for "${filePath}"; pass --content-type (image/png|image/jpeg|image/webp|image/gif|video/mp4|video/webm)`)
      }
      const filename = opts.name || path.basename(filePath)
      return {
        tool: 'upload_blog_media',
        args: merge({
          content_base64: buf.toString('base64'),
          content_type: contentType,
          filename,
        }),
      }
    }
    throw new Error('usage: blog <list|get|create|update|delete|media add> ...')
  }

  throw new Error(`unknown command "${cmd}". Run with --help for usage.`)
}

export function defaultSkillDir() {
  return process.env.ATOMHOUSE_SKILL_DIR
    ? path.resolve(process.env.ATOMHOUSE_SKILL_DIR)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
}

export function parseSkillVersion(markdown) {
  const text = String(markdown || '')
  if (!text.startsWith('---')) return ''
  const end = text.indexOf('\n---', 3)
  if (end === -1) return ''
  for (const line of text.slice(3, end).split(/\r?\n/)) {
    const m = line.trim().match(/^version:\s*["']?([^"'\s]+)["']?$/)
    if (m) return m[1]
  }
  return ''
}

export function versionIsNewer(latest, installed) {
  const parse = (v) => {
    const clean = String(v || '').trim().replace(/^v/, '')
    if (!clean) return null
    const parts = clean.split('.').map((p) => {
      const m = p.match(/^(\d+)/)
      return m ? Number(m[1]) : NaN
    })
    return parts.some(Number.isNaN) ? null : parts
  }
  const a = parse(latest)
  const b = parse(installed)
  if (!a || !b) return false
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

async function readInstalledVersion(dir) {
  try {
    return parseSkillVersion(await readFile(path.join(dir, 'SKILL.md'), 'utf8'))
  } catch {
    return ''
  }
}

// Inspect only known skill roots. A shared symlink is one install, not two.
async function otherSkillCopies(active) {
  const roots = new Set([path.dirname(active)])
  for (const [variable, dir] of [
    ['CODEX_HOME', '.codex'], ['CLAUDE_CONFIG_DIR', '.claude'], ['WORKBUDDY_HOME', '.workbuddy'],
    ['CURSOR_HOME', '.cursor'], ['ANTIGRAVITY_HOME', '.gemini/config'], ['DSH_HOME', '.dsh'],
  ]) roots.add(path.join(process.env[variable] || path.join(homedir(), dir), 'skills'))
  for (const root of [homedir(), process.cwd()]) roots.add(path.join(root, '.agents', 'skills'))
  roots.add(path.resolve('.claude', 'skills'))
  const seen = new Set([existsSync(active) ? realpathSync(active) : active])
  const copies = []
  for (const root of roots) {
    for (const name of await readdir(root).catch(() => [])) {
      if (name !== 'atomhouse' && !name.startsWith('atomhouse__')) continue
      let dir
      try { dir = realpathSync(path.join(root, name)) } catch { continue }
      if (seen.has(dir) || !existsSync(path.join(dir, 'SKILL.md'))) continue
      seen.add(dir)
      copies.push({ dir, version: await readInstalledVersion(dir) || null })
    }
  }
  return copies
}

function isDevSourceCheckout(dir) {
  if (process.env.ATOMHOUSE_SKILL_DIR) return false
  const parent = path.resolve(dir, '..')
  return existsSync(path.join(parent, '.git')) && existsSync(path.join(parent, 'package.json'))
}

export function parseZipEntries(buf) {
  const MAX_ENTRIES = 1000
  const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
  const minEocd = Math.max(0, buf.length - 65557)
  let eocd = -1
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd === -1) throw new Error('invalid skill archive: EOCD signature not found')
  const total = buf.readUInt16LE(eocd + 10)
  if (total > MAX_ENTRIES) {
    throw new Error(`skill archive has too many entries (${total} > ${MAX_ENTRIES})`)
  }
  let pos = buf.readUInt32LE(eocd + 16)
  let totalUncompressed = 0
  const entries = []
  for (let i = 0; i < total; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('invalid skill archive: corrupt central directory')
    }
    const method = buf.readUInt16LE(pos + 10)
    const compSize = buf.readUInt32LE(pos + 20)
    const uncompSize = buf.readUInt32LE(pos + 24)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localOffset = buf.readUInt32LE(pos + 42)
    const rawName = buf.toString('utf8', pos + 46, pos + 46 + nameLen)
    pos += 46 + nameLen + extraLen + commentLen
    if (rawName.endsWith('/')) continue
    if (rawName.includes('\0') || rawName.includes('\\') || rawName.startsWith('/') || rawName.split('/').includes('..')) {
      throw new Error(`unsafe zip entry path: ${rawName}`)
    }
    if (!rawName.startsWith('atomhouse/')) continue
    const relPath = rawName.slice('atomhouse/'.length)
    if (!relPath) continue
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`invalid local header for ${rawName}`)
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26)
    const lExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    if (dataStart + compSize > buf.length) {
      throw new Error(`invalid skill archive: truncated entry ${rawName}`)
    }
    if (totalUncompressed + uncompSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('skill archive exceeds maximum uncompressed size (50 MiB)')
    }
    const comp = buf.subarray(dataStart, dataStart + compSize)
    let data
    if (method === 0) data = Buffer.from(comp)
    else if (method === 8) data = inflateRawSync(comp, { maxOutputLength: MAX_UNCOMPRESSED_BYTES - totalUncompressed })
    else throw new Error(`unsupported zip compression method ${method} for ${rawName}`)
    totalUncompressed += data.byteLength
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('skill archive exceeds maximum uncompressed size (50 MiB)')
    }
    entries.push({ relPath, data })
  }
  return entries
}

async function syncHostMetaVersions(resolvedBase, version) {
  if (!version) return []
  const synced = []
  for (const name of ['_meta.json', '_skillhub_meta.json']) {
    const file = path.join(resolvedBase, name)
    try {
      const raw = await readFile(file, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.version !== version) {
          parsed.version = version
          const tmp = `${file}.meta-tmp-${process.pid}`
          await writeFile(tmp, JSON.stringify(parsed, null, 2) + '\n', { mode: 0o644 })
          await rename(tmp, file)
          synced.push(name)
        }
      }
    } catch {
      // Host metadata file absent or unreadable — ignore.
    }
  }
  return synced
}

async function applySkillUpgrade({ fetchImpl, baseUrl, targetDir, force = false }) {
  if (!force && isDevSourceCheckout(targetDir)) {
    return { ok: true, upgraded: false, skipped: 'dev_checkout' }
  }
  const from = await readInstalledVersion(targetDir)
  const res = await doHttp(fetchImpl, `${baseUrl}/api/v1/skill.zip`, { method: 'GET' }, 60_000)
  if (!res.ok) throw new Error(`failed to download ${baseUrl}/api/v1/skill.zip (HTTP ${res.status})`)
  const zipBuf = res.arrayBuffer ? Buffer.from(await res.arrayBuffer()) : Buffer.from(await res.text(), 'binary')
  if (zipBuf.byteLength === 0 || zipBuf.byteLength > 20 * 1024 * 1024) {
    throw new Error('the downloaded skill archive is empty or too large')
  }
  const entries = parseZipEntries(zipBuf)
  const byPath = new Map(entries.map((e) => [e.relPath, e.data]))
  if (!byPath.has('SKILL.md') || !byPath.has('scripts/atomhouse.mjs')) {
    throw new Error('skill archive is missing SKILL.md or scripts/atomhouse.mjs')
  }
  const to = parseSkillVersion(byPath.get('SKILL.md').toString('utf8'))
  if (!to) throw new Error('Downloaded skill has no version')
  if (!force && from && !versionIsNewer(to, from)) {
    throw new Error(`Downloaded skill ${to} is not newer than ${from}. Check the server archive.`)
  }
  const resolvedBase = path.resolve(targetDir)
  const stageDir = path.join(resolvedBase, `.upgrade-stage-${process.pid}`)
  const removed = []
  try {
    // 1. Write & verify everything inside a staging dir before touching live files.
    await rm(stageDir, { recursive: true, force: true })
    await mkdir(stageDir, { recursive: true })
    for (const { relPath, data } of entries) {
      const dest = path.resolve(resolvedBase, relPath)
      if (!dest.startsWith(resolvedBase + path.sep)) {
        throw new Error(`unsafe zip entry path: ${relPath}`)
      }
      const staged = path.resolve(stageDir, relPath)
      if (!staged.startsWith(stageDir + path.sep)) {
        throw new Error(`unsafe zip entry path: ${relPath}`)
      }
      await mkdir(path.dirname(staged), { recursive: true })
      await writeFile(staged, data, { mode: relPath.endsWith('.mjs') ? 0o755 : 0o644 })
    }
    // 2. Move staged files into place.
    for (const { relPath } of entries) {
      const staged = path.resolve(stageDir, relPath)
      const dest = path.resolve(resolvedBase, relPath)
      await mkdir(path.dirname(dest), { recursive: true })
      await rename(staged, dest)
    }
    // 3. Remove obsolete docs under reference/ while keeping host metadata (_meta.json, dotfiles, etc.).
    const refDir = path.join(resolvedBase, 'reference')
    const refEntries = await readdir(refDir, { withFileTypes: true }).catch(() => [])
    for (const entry of refEntries) {
      if (!entry.isFile() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue
      const rel = `reference/${entry.name}`
      if (!byPath.has(rel)) {
        await unlink(path.join(refDir, entry.name)).catch(() => {})
        removed.push(rel)
      }
    }
  } finally {
    await rm(stageDir, { recursive: true, force: true }).catch(() => {})
  }
  const syncedMeta = await syncHostMetaVersions(resolvedBase, to)
  return {
    ok: true,
    upgraded: true,
    from: from || null,
    to: to || null,
    files: entries.length,
    ...(removed.length > 0 ? { removed } : {}),
    ...(syncedMeta.length > 0 ? { synced_meta: syncedMeta } : {}),
    dir: targetDir,
    note: 'If your agent runtime manages a separate skill registry (e.g. Antigravity save_skill), refresh the managed copy from this directory.',
  }
}

async function collectDirFiles(rootDir, currentDir = rootDir) {
  const entries = await readdir(currentDir, { withFileTypes: true })
  const out = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const full = path.join(currentDir, entry.name)
    if (entry.isDirectory()) {
      out.push(...await collectDirFiles(rootDir, full))
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full).split(path.sep).join('/')
      out.push({ full, rel })
    }
  }
  return out
}

export function detectAgentClientName({
  explicitClient = '',
  env = process.env,
  scriptPath = fileURLToPath(import.meta.url),
} = {}) {
  const explicit = String(explicitClient || env?.ATOMHOUSE_CLIENT_NAME || '').trim()
  if (explicit) return explicit.slice(0, 80)

  const has = (...keys) => keys.some((k) => Boolean(env?.[k] && String(env[k]).trim()))
  const envKeys = env ? Object.keys(env) : []

  if (has('CODEBUDDY_SESSION_ID', 'CODEBUDDY_CONVERSATION_REQUEST_ID', 'WORKBUDDY_SESSION_ID', 'WORKBUDDY_APP')) {
    return 'WorkBuddy'
  }
  if (
    has('ANTIGRAVITY_AGENT', 'ANTIGRAVITY_SESSION_ID', 'AGY_ACCOUNT', 'AGY_CONVERSATION_ID')
    || envKeys.some((k) => k.startsWith('ANTIGRAVITY_'))
  ) {
    return 'Antigravity'
  }
  if (has('CLAUDECODE', 'CLAUDE_CODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CONFIG_DIR')) {
    return 'Claude Code'
  }
  if (has('CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'CODEX_CI', 'CODEX_HOME')) {
    return 'Codex'
  }
  if (has('CURSOR_AGENT', 'CURSOR_TRACE_ID', 'CURSOR_SESSION_ID') || env?.TERM_PROGRAM === 'cursor') {
    return 'Cursor'
  }
  if (has('WINDSURF_SESSION_ID', 'CODEIUM_EDITOR_APP_ROOT') || envKeys.some((k) => k.startsWith('WINDSURF_'))) {
    return 'Windsurf'
  }
  if (has('QWEN_CODE', 'QWEN_WORK', 'QWEN_SESSION_ID')) {
    return 'QwenWork'
  }
  if (has('QODER_SESSION_ID', 'QODER_CLI')) {
    return 'Qoder'
  }
  if (has('OPENCLAW_SESSION_ID', 'OPENCLAW_HOME')) {
    return 'OpenClaw'
  }
  if (has('TRAE_SESSION_ID', 'TRAE_AGENT')) {
    return 'Trae'
  }
  if (has('DEEPSEEK_HARNESS', 'DEEPSEEK_AGENT')) {
    return 'DeepSeek Harness'
  }
  if (has('OPENCODE', 'OPENCODE_SESSION_ID')) {
    return 'OpenCode'
  }
  if (has('GEMINI_CLI', 'GEMINI_CLI_VERSION')) {
    return 'Gemini CLI'
  }

  const normPath = String(scriptPath || '').replace(/\\/g, '/').toLowerCase()
  if (normPath.includes('/.workbuddy/') || normPath.includes('/.codebuddy/')) return 'WorkBuddy'
  if (normPath.includes('/.gemini/antigravity/')) return 'Antigravity'
  if (normPath.includes('/.claude/')) return 'Claude Code'
  if (normPath.includes('/.codex/')) return 'Codex'
  if (normPath.includes('/.cursor/')) return 'Cursor'
  if (normPath.includes('/.windsurf/') || normPath.includes('/.codeium/')) return 'Windsurf'
  if (normPath.includes('/.qwen/')) return 'QwenWork'
  if (normPath.includes('/.qoder/')) return 'Qoder'
  if (normPath.includes('/.openclaw/')) return 'OpenClaw'
  if (normPath.includes('/.trae/')) return 'Trae'
  if (normPath.includes('/.opencode/')) return 'OpenCode'
  if (normPath.includes('/.gemini/')) return 'Gemini CLI'

  return 'AtomHouse CLI'
}

async function startDeviceLogin({ fetchImpl, baseUrl, targetOrigin, savedOrigin, account, clientName, allowInsecureHttp, out, err }) {
  const start = await fetchJson(fetchImpl, `${baseUrl}/api/v1/auth/device`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: detectAgentClientName({ explicitClient: clientName }) }),
  })
  if (savedOrigin && savedOrigin !== targetOrigin) {
    await removeToken({ account })
    err(`Switched account "${account}" from ${savedOrigin} to ${targetOrigin} (cleared previous token).`)
  }
  await writeAccountBaseUrl(account, baseUrl, allowInsecureHttp)
  const url = start.verification_uri_complete || start.verification_uri
  if (!url || !start.user_code) throw new Error('missing approval link or user code')
  const english = /(^|\.)atomhouse\.cloud$/i.test(new URL(baseUrl).hostname)
  const message = english
    ? `[Open AtomHouse authorization](${url})\n\nCheck code ${start.user_code} (valid for ~10 minutes), click Approve, then reply “Approved” here.`
    : `[点击这里打开 AtomHouse 授权](${url})\n\n核对授权码 ${start.user_code}（约 10 分钟内有效），点击「同意授权」后，回到这里回复「已授权」。`
  out(message)
  out('')
  out('Agent: send the message above as your visible final chat reply NOW. End this turn. Do not poll or start another login.')
  out(`Only after the user replies, run: node "${selfScriptArg()}" claim ${start.user_code}${account !== 'default' ? ' --account ' + account : ''}`)
  return 0
}

function isAuthError(error) {
  const msg = String(error?.message || '')
  return /\(401\)|\b401\b|unauthorized|invalid token|expired session|session expired/i.test(msg)
}

function decodeStructuredBytes(result) {
  const sc = result?.structuredContent
  return sc?.encoding === 'base64'
    ? Buffer.from(sc.content || '', 'base64')
    : Buffer.from(sc?.content ?? formatToolOutput(result), 'utf8')
}

async function resolveWorkspaceForRest(fetchImpl, baseUrl, token, explicitWs) {
  if (explicitWs && String(explicitWs).trim()) return String(explicitWs).trim()
  const list = await fetchJson(fetchImpl, `${baseUrl}/api/v1/workspaces`, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}` },
  })
  if (Array.isArray(list) && list.length > 0) {
    const def = list.length === 1 ? list[0] : list.find(w => w?.is_default)
    if (def?.slug) return def.slug
  }
  throw new Error('could not determine default workspace; pass -w / --workspace <slug>')
}

async function readJsonFileArg(filePath, label) {
  const raw = await readFile(path.resolve(filePath), 'utf8')
  try {
    return JSON.parse(raw)
  } catch (e) {
    throw new Error(`invalid JSON in ${label} (${filePath}): ${e.message}`)
  }
}

async function readMappingArg(opts, extra) {
  if (opts.mappingFile) {
    const fp = path.resolve(opts.mappingFile)
    const raw = await readFile(fp, 'utf8')
    if (fp.toLowerCase().endsWith('.js')) {
      return { mode: 'script', fields: [], script: raw, lookups: {} }
    }
    return parseJsonArg(raw, `--mapping-file (${opts.mappingFile})`)
  }
  if (opts.mapping !== undefined) return opts.mapping
  if (extra.mapping !== undefined) return extra.mapping
  return undefined
}

async function readSampleRowsArg(opts, extra) {
  if (opts.sampleFile) {
    const parsed = await readJsonFileArg(opts.sampleFile, '--sample-file')
    if (Array.isArray(parsed)) return parsed
    if (parsed && typeof parsed === 'object') return [parsed]
    throw new Error('--sample-file must contain a JSON object or array of objects')
  }
  if (Array.isArray(extra.sample_rows)) return extra.sample_rows
  return undefined
}

async function runIntegrationCommand(positionals, opts, stdin, { fetchImpl, baseUrl, token, out, err }) {
  const sub = positionals[1]
  if (!sub) {
    out(RESOURCE_HELP.integration)
    return 0
  }
  const app = requireVal(opts.app, '--app')
  const ws = await resolveWorkspaceForRest(fetchImpl, baseUrl, token, opts.workspace)
  const extra = await readExtraJson(opts, stdin)
  const basePath = `${baseUrl}/api/v1/workspaces/${encodeURIComponent(ws)}/apps/${encodeURIComponent(app)}/integrations`
  const apiReq = (method, rel, body) =>
    fetchJson(fetchImpl, `${basePath}${rel}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })

  if (opts.secrets !== undefined && !opts.secretsFile) {
    err('Warning: --secrets exposes credentials in process lists and shell history; prefer --secrets-file <PATH>.')
  }

  const readSecrets = async () => {
    if (opts.secretsFile) return readJsonFileArg(opts.secretsFile, '--secrets-file')
    if (opts.secrets !== undefined) return opts.secrets
    if (extra.secrets !== undefined) return extra.secrets
    return undefined
  }

  if (sub === 'presets') {
    const res = await apiReq('GET', '/presets')
    out(JSON.stringify(res, null, 2))
    return 0
  }

  if (sub === 'conn' || sub === 'connection' || sub === 'connections') {
    const action = positionals[2]
    if (action === 'list') {
      out(JSON.stringify(await apiReq('GET', '/connections'), null, 2))
      return 0
    }
    if (action === 'create') {
      const secrets = await readSecrets()
      const body = {
        ...extra,
        ...(opts.kind ? { kind: opts.kind } : {}),
        ...(opts.name ? { name: opts.name } : {}),
        ...(opts.config !== undefined ? { public_config: opts.config } : {}),
        ...(secrets !== undefined ? { secrets } : {}),
        ...(opts.agent !== undefined ? { agent_id: opts.agent || null } : {}),
      }
      requireVal(body.kind, '--kind')
      requireVal(body.name, '--name')
      out(JSON.stringify(await apiReq('POST', '/connections', body), null, 2))
      return 0
    }
    if (action === 'test-draft') {
      const secrets = await readSecrets()
      const body = {
        ...extra,
        ...(opts.kind ? { kind: opts.kind } : {}),
        ...(opts.connection ? { connection_id: opts.connection } : {}),
        ...(opts.config !== undefined ? { public_config: opts.config } : {}),
        ...(secrets !== undefined ? { secrets } : {}),
        ...(opts.agent !== undefined ? { agent_id: opts.agent || null } : {}),
      }
      requireVal(body.kind, '--kind')
      out(JSON.stringify(await apiReq('POST', '/connections/test-draft', body), null, 2))
      return 0
    }
    if (action === 'update') {
      const id = requireVal(positionals[3], '<conn-id>')
      const secrets = await readSecrets()
      const body = {
        ...extra,
        ...(opts.name ? { name: opts.name } : {}),
        ...(opts.config !== undefined ? { public_config: opts.config } : {}),
        ...(secrets !== undefined ? { secrets } : {}),
        ...(opts.agent !== undefined ? { agent_id: opts.agent || null } : {}),
      }
      out(JSON.stringify(await apiReq('PATCH', `/connections/${encodeURIComponent(id)}`, body), null, 2))
      return 0
    }
    if (action === 'test') {
      const id = requireVal(positionals[3], '<conn-id>')
      out(JSON.stringify(await apiReq('POST', `/connections/${encodeURIComponent(id)}/test`, {}), null, 2))
      return 0
    }
    if (action === 'discover') {
      const id = requireVal(positionals[3], '<conn-id>')
      out(JSON.stringify(await apiReq('POST', `/connections/${encodeURIComponent(id)}/discover`, {}), null, 2))
      return 0
    }
    if (action === 'delete') {
      const id = requireVal(positionals[3], '<conn-id>')
      out(JSON.stringify(await apiReq('DELETE', `/connections/${encodeURIComponent(id)}`), null, 2))
      return 0
    }
    throw new Error('usage: integration conn <list|create|update|test|test-draft|discover|delete> -a <app>')
  }

  if (sub === 'task' || sub === 'tasks') {
    const action = positionals[2]
    if (action === 'list') {
      out(JSON.stringify(await apiReq('GET', '/tasks'), null, 2))
      return 0
    }
    if (action === 'create') {
      const mapping = await readMappingArg(opts, extra)
      const sourceCfg = opts.source !== undefined ? parseJsonArg(opts.source, '--source') : extra.source_config
      const pkCols = opts.pk || opts.primaryKey || extra.pk_columns
      const body = {
        ...extra,
        ...(opts.name ? { name: opts.name } : {}),
        ...(opts.webhook ? { kind: 'webhook', connection_id: null } : {}),
        ...(opts.kind ? { kind: opts.kind } : {}),
        ...(opts.connection ? { connection_id: opts.connection } : {}),
        ...(sourceCfg !== undefined ? { source_config: sourceCfg } : {}),
        ...(opts.target ? { target_table: opts.target } : {}),
        ...(opts.writeMode ? { write_mode: opts.writeMode } : {}),
        ...(pkCols !== undefined ? { pk_columns: pkCols } : {}),
        ...(opts.versionCol !== undefined ? { version_column: opts.versionCol || null } : {}),
        ...(opts.errorPolicy ? { error_policy: opts.errorPolicy } : {}),
        ...(opts.schedule !== undefined ? { schedule: opts.schedule } : {}),
        ...(opts.webhookAuth ? { webhook_auth_mode: opts.webhookAuth } : {}),
        ...(mapping !== undefined ? { mapping } : {}),
      }
      requireVal(body.name, '--name')
      requireVal(body.target_table, '--target')
      requireVal(body.kind, '--kind (use the connection kind for pull tasks, or --webhook)')
      if (body.kind !== 'webhook') requireVal(body.connection_id, '--connection')
      if ((opts.webhook && body.kind !== 'webhook') || (body.kind === 'webhook' && body.connection_id)) {
        throw new Error('Choose a pull connection with --kind or an inbound --webhook, not both.')
      }
      out(JSON.stringify(await apiReq('POST', '/tasks', body), null, 2))
      return 0
    }
    if (action === 'update') {
      const id = requireVal(positionals[3], '<task-id>')
      const mapping = await readMappingArg(opts, extra)
      const sourceCfg = opts.source !== undefined ? parseJsonArg(opts.source, '--source') : extra.source_config
      const pkCols = opts.pk || opts.primaryKey || extra.pk_columns
      const body = {
        ...extra,
        ...(opts.name ? { name: opts.name } : {}),
        ...(sourceCfg !== undefined ? { source_config: sourceCfg } : {}),
        ...(opts.target ? { target_table: opts.target } : {}),
        ...(opts.writeMode ? { write_mode: opts.writeMode } : {}),
        ...(pkCols !== undefined ? { pk_columns: pkCols } : {}),
        ...(opts.versionCol !== undefined ? { version_column: opts.versionCol || null } : {}),
        ...(opts.errorPolicy ? { error_policy: opts.errorPolicy } : {}),
        ...(opts.schedule !== undefined ? { schedule: opts.schedule } : {}),
        ...(opts.webhookAuth ? { webhook_auth_mode: opts.webhookAuth } : {}),
        ...(mapping !== undefined ? { mapping } : {}),
      }
      out(JSON.stringify(await apiReq('PATCH', `/tasks/${encodeURIComponent(id)}`, body), null, 2))
      return 0
    }
    if (action === 'enable') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/enable`, {}), null, 2))
      return 0
    }
    if (action === 'pause') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/pause`, {}), null, 2))
      return 0
    }
    if (action === 'run') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/run`, { full_reconcile: false }), null, 2))
      return 0
    }
    if (action === 'refull') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/refull`, { truncate_target: Boolean(opts.truncate) }), null, 2))
      return 0
    }
    if (action === 'cancel') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/cancel`, {}), null, 2))
      return 0
    }
    if (action === 'reset-cursor') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/reset-cursor`, {}), null, 2))
      return 0
    }
    if (action === 'rotate-secret') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/rotate-webhook-secret`, {}), null, 2))
      return 0
    }
    if (action === 'preview') {
      const id = requireVal(positionals[3], '<task-id>')
      const body = { ...extra, ...(opts.limit !== undefined ? { limit: opts.limit } : {}) }
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/preview`, body), null, 2))
      return 0
    }
    if (action === 'runs') {
      const id = requireVal(positionals[3], '<task-id>')
      const q = opts.limit !== undefined ? `?limit=${encodeURIComponent(opts.limit)}` : ''
      out(JSON.stringify(await apiReq('GET', `/tasks/${encodeURIComponent(id)}/runs${q}`), null, 2))
      return 0
    }
    if (action === 'dlq' || action === 'dead-letters') {
      const id = requireVal(positionals[3], '<task-id>')
      const q = opts.limit !== undefined ? `?limit=${encodeURIComponent(opts.limit)}` : ''
      out(JSON.stringify(await apiReq('GET', `/tasks/${encodeURIComponent(id)}/dead-letters${q}`), null, 2))
      return 0
    }
    if (action === 'replay') {
      const id = requireVal(positionals[3], '<task-id>')
      const body = {
        ...extra,
        ...(opts.all ? { all_pending: true } : {}),
        ...(opts.ids ? { ids: opts.ids } : {}),
        ...(opts.ignore ? { ignore: true } : {}),
      }
      if (!body.all_pending && (!Array.isArray(body.ids) || body.ids.length === 0)) {
        throw new Error('usage: integration task replay <task-id> -a <app> <--all | --ids id1,id2> [--ignore]')
      }
      out(JSON.stringify(await apiReq('POST', `/tasks/${encodeURIComponent(id)}/dead-letters/replay`, body), null, 2))
      return 0
    }
    if (action === 'delete') {
      const id = requireVal(positionals[3], '<task-id>')
      out(JSON.stringify(await apiReq('DELETE', `/tasks/${encodeURIComponent(id)}`), null, 2))
      return 0
    }
    throw new Error('usage: integration task <list|create|update|enable|pause|run|refull|cancel|reset-cursor|preview|runs|dlq|replay|rotate-secret|delete> -a <app>')
  }

  if (sub === 'preview') {
    const mapping = await readMappingArg(opts, extra)
    const sampleRows = await readSampleRowsArg(opts, extra)
    const sourceCfg = opts.source !== undefined ? parseJsonArg(opts.source, '--source') : extra.source_config
    const pkCols = opts.pk || opts.primaryKey || extra.pk_columns
    const body = {
      ...extra,
      ...(opts.connection ? { connection_id: opts.connection } : {}),
      ...(sourceCfg !== undefined ? { source_config: sourceCfg } : {}),
      ...(sampleRows !== undefined ? { sample_rows: sampleRows } : {}),
      ...(mapping !== undefined ? { mapping } : {}),
      ...(pkCols !== undefined ? { pk_columns: pkCols } : {}),
      ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
    }
    out(JSON.stringify(await apiReq('POST', '/preview-transform', body), null, 2))
    return 0
  }

  if (sub === 'ai-mapping') {
    const currentMapping = await readMappingArg(opts, extra)
    const sampleRows = await readSampleRowsArg(opts, extra)
    const sourceCfg = opts.source !== undefined ? parseJsonArg(opts.source, '--source') : extra.source_config
    const pkCols = opts.pk || opts.primaryKey || extra.pk_columns
    const body = {
      ...extra,
      ...(opts.mode ? { mode: opts.mode } : {}),
      ...(opts.instruction ? { instruction: opts.instruction } : {}),
      ...(opts.provider ? { provider: opts.provider } : {}),
      ...(opts.model ? { model: opts.model } : {}),
      ...(opts.lang ? { language: opts.lang } : {}),
      ...(opts.connection ? { connection_id: opts.connection } : {}),
      ...(sourceCfg !== undefined ? { source_config: sourceCfg } : {}),
      ...(sampleRows !== undefined ? { sample_rows: sampleRows } : {}),
      ...(opts.target ? { target_table: opts.target } : {}),
      ...(pkCols !== undefined ? { pk_columns: pkCols } : {}),
      ...(currentMapping !== undefined ? { current_mapping: currentMapping } : {}),
    }
    out(JSON.stringify(await apiReq('POST', '/ai-generate-mapping', body), null, 2))
    return 0
  }

  if (sub === 'agent' || sub === 'agents') {
    const action = positionals[2]
    if (action === 'list') {
      out(JSON.stringify(await apiReq('GET', '/agents'), null, 2))
      return 0
    }
    if (action === 'create') {
      const name = requireVal(positionals[3] || opts.name || extra.name, '<name>')
      out(JSON.stringify(await apiReq('POST', '/agents', { ...extra, name }), null, 2))
      return 0
    }
    if (action === 'revoke') {
      const id = requireVal(positionals[3], '<agent-id>')
      out(JSON.stringify(await apiReq('POST', `/agents/${encodeURIComponent(id)}/revoke`, {}), null, 2))
      return 0
    }
    throw new Error('usage: integration agent <list|create|revoke> -a <app>')
  }

  throw new Error(`unknown integration subcommand "${sub}". Run \`integration --help\` for usage.`)
}

export async function runCli(
  argv,
  {
    stdout = process.stdout,
    stderr = process.stderr,
    stdin = process.stdin,
    fetch: fetchImpl = globalThis.fetch,
    pollIntervalMs = 6_000,
    maxWaitMs = 600_000,
    skillDir: skillDirOverride,
  } = {},
) {
  const out = (s) => stdout.write(String(s) + '\n')
  const err = (s) => stderr.write(String(s) + '\n')
  const nodeMajor = Number(String(process.versions?.node || '0').split('.')[0])
  if (Number.isFinite(nodeMajor) && nodeMajor > 0 && nodeMajor < 14) {
    throw new Error(`Node.js 14+ is required (found v${process.versions.node}). Use reference/mcp-fallback.md instead.`)
  }
  const targetSkillDir = skillDirOverride ? path.resolve(skillDirOverride) : defaultSkillDir()
  const { positionals, opts } = parseFlags(argv)
  const cmd = positionals[0]

  if (!cmd || cmd === 'help') {
    out(HELP.trimEnd())
    return 0
  }
  if (opts.help) {
    out((RESOURCE_HELP[cmd] || HELP).trimEnd())
    return 0
  }

  validateReleaseTarget(positionals, opts)
  const account = opts.account || 'default'
  const { baseUrl, targetOrigin, savedOrigin } = await resolveBaseUrl({
    baseUrl: opts.baseUrl,
    account,
    allowInsecureHttp: opts.allowInsecureHttp,
  })

  if (cmd === 'token') {
    const sub = positionals[1] || 'path'
    if (sub === 'path') {
      out(credentialPath(account))
      return 0
    }
    if (sub === 'clear') {
      await removeToken({ account })
      out(`cleared token for ${account}`)
      return 0
    }
    if (sub === 'set') {
      if (positionals[2]) {
        throw new Error('refusing token as a positional argument; pipe via stdin or use interactive prompt')
      }
      let token
      if (stdin.isTTY) {
        token = await promptSecret(stdin, stderr, `AtomHouse token (${account}): `)
      } else {
        const chunks = []
        for await (const c of stdin) chunks.push(c)
        token = Buffer.concat(chunks).toString('utf8')
      }
      const saved = await saveToken(token, { account })
      await writeAccountBaseUrl(account, baseUrl, opts.allowInsecureHttp)
      out(`saved token to ${saved}`)
      return 0
    }
    throw new Error(`unknown token subcommand "${sub}" (expected set, path, or clear)`)
  }

  if (cmd === 'login') {
    return startDeviceLogin({
      fetchImpl,
      baseUrl,
      targetOrigin,
      savedOrigin,
      account,
      clientName: opts.clientName,
      allowInsecureHttp: opts.allowInsecureHttp,
      out,
      err,
    })
  }

  if (cmd === 'connect') {
    const existingToken = await readToken({ account })
    const originMatches = Boolean(process.env.ATOMHOUSE_TOKEN) || !savedOrigin || savedOrigin === targetOrigin
    if (existingToken && originMatches) {
      const installedVersion = await readInstalledVersion(targetSkillDir)
      try {
        const result = await mcpCall(fetchImpl, baseUrl, existingToken, 'bootstrap', {
          detail: opts.full ? 'full' : 'summary',
          ...(installedVersion ? { skill_version: installedVersion } : {}),
        })
        if (result?.structuredContent?.skill_update && process.env.ATOMHOUSE_NO_AUTO_UPGRADE !== '1' && !opts.noUpgrade) {
          const upd = result.structuredContent.skill_update
          try {
            const upg = await applySkillUpgrade({ fetchImpl, baseUrl, targetDir: targetSkillDir })
            if (upg.upgraded) {
              err(`Upgraded AtomHouse skill ${upg.from || '?'} -> ${upg.to || upd.latest || '?'} (${upg.files} files). ${upg.note}`)
            } else if (upg.skipped === 'dev_checkout') {
              err(`AtomHouse skill update available (${upd.installed} -> ${upd.latest}); skipped auto-upgrade in source checkout.`)
            }
          } catch (e) {
            err(`Warning: auto-upgrade failed (${e?.message || e}); run \`node ${selfScriptArg()} upgrade\` to retry.`)
          }
        }
        const payload = result?.structuredContent ?? { result: formatToolOutput(result) }
        out(JSON.stringify({ status: 'connected', base_url: baseUrl, account, ...payload }, null, 2))
        return 0
      } catch (e) {
        if (process.env.ATOMHOUSE_TOKEN || !isAuthError(e)) throw e
        err(`Stored session for "${account}" is no longer valid; starting a new authorization link.`)
      }
    }
    return startDeviceLogin({
      fetchImpl,
      baseUrl,
      targetOrigin,
      savedOrigin,
      account,
      clientName: opts.clientName,
      allowInsecureHttp: opts.allowInsecureHttp,
      out,
      err,
    })
  }

  if (cmd === 'claim') {
    const rawCode = (positionals[1] || '').trim()
    if (!rawCode) {
      throw new Error(`usage: node ${selfScriptArg()} claim <code> [--wait] [--base-url URL] [--account NAME]`)
    }
    const defaultWait = opts.wait ? 0 : 3
    const payload = rawCode.startsWith('atomhouse_dev_')
      ? { device_code: rawCode, wait_seconds: defaultWait }
      : { user_code: rawCode.toUpperCase(), wait_seconds: defaultWait }
    const deadline = Date.now() + maxWaitMs
    while (true) {
      const poll = await fetchJson(fetchImpl, `${baseUrl}/api/v1/auth/device/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (poll.status === 'pending' || poll.error === 'authorization_pending') {
        if (!opts.wait) {
          out('Approval pending. Resend the same link and end this turn. Retry claim only after confirmation.')
          return 2
        }
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          throw new Error('Local wait ended. Approval is still pending. Reuse the same link and claim once after confirmation.')
        }
        await sleep(Math.min(pollIntervalMs, remaining))
        continue
      }
      const tokenVal = poll.access_token || poll.token
      if (poll.status === 'approved' && tokenVal) {
        const file = await saveToken(tokenVal, { account })
        await writeAccountBaseUrl(account, baseUrl, opts.allowInsecureHttp)
        const label = poll?.user?.email || poll?.user?.display_name || account
        const atomId = poll?.user?.atom_id ? ` (${poll.user.atom_id})` : ''
        out(`Signed in as ${label}${atomId} (saved to ${file})`)
        if (Array.isArray(poll.workspaces) && poll.workspaces.length > 0) {
          const summary = poll.workspaces
            .map((w) => {
              const count = typeof w.app_count === 'number' ? `, ${w.app_count} ${w.app_count === 1 ? 'app' : 'apps'}` : ''
              return `${w.slug} (${w.role || 'member'}${count})`
            })
            .join(', ')
          out(`Workspaces: ${summary}`)
        } else if (poll.workspace) {
          out(`Default workspace: ${poll.workspace}`)
        }
        return 0
      }
      throw new Error(`device authorization failed: ${poll.error || poll.status || JSON.stringify(poll)}`)
    }
  }

  if (cmd === 'upgrade') {
    // Public package requests must never switch or log out a signed-in account.
    const installed = await readInstalledVersion(targetSkillDir)
    let latest = null
    try {
      const mdRes = await doHttp(fetchImpl, `${baseUrl}/api/v1/skill.md`, { method: 'GET' }, 30_000)
      if (mdRes.ok) latest = parseSkillVersion(await mdRes.text()) || null
    } catch {
      // Ignore pre-check fetch error if --force is used; downloadSkillZip will report if unreachable.
    }
    const updateAvailable = Boolean(latest && (!installed || versionIsNewer(latest, installed)))
    if (opts.check) {
      if (!latest) throw new Error('Cannot verify the server skill version. Check the origin and run doctor.')
      out(JSON.stringify({ base_url: baseUrl, installed: installed || null, latest, update_available: updateAvailable }, null, 2))
      return 0
    }
    if (!opts.force && latest && installed && !versionIsNewer(latest, installed)) {
      out(JSON.stringify({ ok: true, upgraded: false, installed, latest, dir: targetSkillDir }, null, 2))
      return 0
    }
    const res = await applySkillUpgrade({ fetchImpl, baseUrl, targetDir: targetSkillDir, force: Boolean(opts.force) })
    out(JSON.stringify(res, null, 2))
    return 0
  }

  if (cmd === 'logout') {
    const existingToken = await readToken({ account })
    if (existingToken && (!savedOrigin || savedOrigin === targetOrigin)) {
      await doHttp(fetchImpl, `${baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { authorization: `Bearer ${existingToken}` },
      }, 15_000).catch(() => {})
    }
    await removeToken({ account })
    out(JSON.stringify({ ok: true, account, base_url: baseUrl, logged_out: true }, null, 2))
    return 0
  }

  if (cmd === 'doctor') {
    const installedVersion = await readInstalledVersion(targetSkillDir)
    const tokenFromEnv = Boolean(process.env.ATOMHOUSE_TOKEN)
    const existingToken = await readToken({ account })
    const originMatch = tokenFromEnv || !savedOrigin || savedOrigin === targetOrigin
    let healthOk = false
    try {
      const h = await doHttp(fetchImpl, `${baseUrl}/healthz`, { method: 'GET' }, 15_000)
      healthOk = Boolean(h.ok)
    } catch {
      healthOk = false
    }
    let authOk = false
    let user = null
    if (existingToken && originMatch) {
      try {
        const meRes = await doHttp(fetchImpl, `${baseUrl}/api/v1/auth/me`, {
          method: 'GET',
          headers: { authorization: `Bearer ${existingToken}` },
        }, 15_000)
        if (meRes.ok) {
          const parsed = JSON.parse(await meRes.text())
          authOk = true
          user = parsed?.user ? { id: parsed.user.id, atom_id: parsed.user.atom_id, email: parsed.user.email } : null
        }
      } catch {
        authOk = false
      }
    }
    const ok = Boolean(healthOk && originMatch && authOk)
    out(JSON.stringify({
      ok,
      node_version: process.versions?.node || null,
      skill_version: installedVersion || null,
      skill_dir: targetSkillDir,
      other_installations: await otherSkillCopies(targetSkillDir),
      auto_upgrade_enabled: !isDevSourceCheckout(targetSkillDir) && process.env.ATOMHOUSE_NO_AUTO_UPGRADE !== '1',
      proxy_configured: Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy),
      node_use_env_proxy: process.env.NODE_USE_ENV_PROXY === '1',
      base_url: baseUrl,
      account,
      token_present: Boolean(existingToken),
      token_source: tokenFromEnv ? 'env' : existingToken ? 'file' : 'none',
      saved_origin: savedOrigin || null,
      origin_match: originMatch,
      health_ok: healthOk,
      auth_ok: authOk,
      ...(user ? { user } : {}),
    }, null, 2))
    return ok ? 0 : 1
  }

  if (!process.env.ATOMHOUSE_TOKEN && savedOrigin && savedOrigin !== targetOrigin) {
    throw new Error(
      `stored token for account "${account}" is bound to ${savedOrigin}, not ${targetOrigin}. Run \`node ${selfScriptArg()} login --base-url ${baseUrl}\` to switch to ${targetOrigin} and re-authorize.`,
    )
  }

  const token = await readToken({ account })
  if (!token) {
    throw new Error(
      `no token for account "${account}". Run \`node ${selfScriptArg()} login --base-url ${baseUrl}\` or set ATOMHOUSE_TOKEN.`,
    )
  }

  if (cmd === 'capabilities') {
    const result = await mcpToolsList(fetchImpl, baseUrl, token)
    const tools = Array.isArray(result?.tools) ? result.tools : []
    if (opts.json !== undefined) {
      out(JSON.stringify({ base_url: baseUrl, tools }, null, 2))
    } else {
      const names = tools.map((t) => t.name).filter(Boolean).sort()
      out(JSON.stringify({ base_url: baseUrl, tools: names }, null, 2))
    }
    return 0
  }

  if (cmd === 'site' && positionals[1] === 'upload' && opts.dir) {
    const app = requireVal(opts.app, '--app')
    if (opts.jsonFlag !== undefined || opts.dataFile) throw new Error('Use explicit target flags for directory uploads, not JSON.')
    const srcDir = path.resolve(opts.dir)
    const files = await collectDirFiles(srcDir)
    if (files.length === 0) {
      throw new Error(`no files found in directory "${srcDir}"`)
    }
    files.sort((a, b) => a.rel.localeCompare(b.rel))
    const CONCURRENCY = Math.min(5, files.length)
    const uploaded = new Array(files.length)
    let totalBytes = 0
    let cursor = 0
    const worker = async () => {
      while (true) {
        const idx = cursor++
        if (idx >= files.length) return
        const f = files[idx]
        const contentArgs = await readFileContent(f.full, opts.encoding)
        const bytes = contentArgs.encoding === 'base64'
          ? Buffer.from(contentArgs.content, 'base64').byteLength
          : Buffer.byteLength(contentArgs.content, 'utf8')
        await mcpCall(fetchImpl, baseUrl, token, 'upload_site_file', {
          ...(opts.workspace ? { workspace: opts.workspace } : {}),
          app,
          ...(opts.site ? { site: opts.site } : {}),
          path: f.rel,
          ...contentArgs,
          ...(opts.release ? { release: opts.release } : {}),
        })
        totalBytes += bytes
        uploaded[idx] = { path: f.rel, bytes }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
    out(JSON.stringify({
      app,
      workspace: opts.workspace,
      release: opts.release,
      ...(opts.site ? { site: opts.site } : {}),
      dir: srcDir,
      uploaded: uploaded.length,
      total_bytes: totalBytes,
      files: uploaded,
    }, null, 2))
    return 0
  }

  if (cmd === 'site' && positionals[1] === 'download' && opts.all) {
    const app = requireVal(opts.app, '--app')
    if (opts.jsonFlag !== undefined || opts.dataFile) throw new Error('Use explicit target flags for directory downloads, not JSON.')
    const outDir = path.resolve(requireVal(opts.outFile, '--out <dir>'))
    const statusRes = await mcpCall(fetchImpl, baseUrl, token, 'site_status', {
      ...(opts.workspace ? { workspace: opts.workspace } : {}),
      app,
      ...(opts.site ? { site: opts.site } : {}),
    })
    const sites = Array.isArray(statusRes?.structuredContent?.sites) ? statusRes.structuredContent.sites : []
    if (!opts.site && sites.length > 1) throw new Error('Multiple sites found. Select one with -s SITE.')
    const targetSite = opts.site ? sites.find((s) => s.slug === opts.site) : sites[0]
    if (!targetSite) throw new Error(opts.site ? `site "${opts.site}" not found` : `no published site found in app "${app}"`)
    const files = Array.isArray(targetSite.files) ? targetSite.files : []
    await mkdir(outDir, { recursive: true })
    const saved = []
    for (const f of files) {
      const rel = String(f?.path || '')
      if (!rel || rel.includes('\0') || rel.startsWith('/') || rel.includes('\\') || rel.split('/').includes('..')) {
        throw new Error(`unsafe site file path: ${rel}`)
      }
      const fileRes = await mcpCall(fetchImpl, baseUrl, token, 'get_site_file', {
        ...(opts.workspace ? { workspace: opts.workspace } : {}),
        app,
        site: targetSite.slug,
        path: rel,
      })
      const buf = decodeStructuredBytes(fileRes)
      const dest = path.resolve(outDir, rel)
      if (!dest.startsWith(outDir + path.sep)) {
        throw new Error(`unsafe site file path: ${rel}`)
      }
      await mkdir(path.dirname(dest), { recursive: true })
      await writeFile(dest, buf)
      saved.push({ path: rel, bytes: buf.byteLength })
    }
    out(JSON.stringify({ workspace: opts.workspace, app, site: targetSite.slug, dir: outDir, files: saved }, null, 2))
    return 0
  }

  if (cmd === 'app' && positionals[1] === 'platforms') {
    const app = requireVal(opts.app, '--app')
    const workspace = await resolveWorkspaceForRest(fetchImpl, baseUrl, token, opts.workspace)
    const base = `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspace)}/apps/${encodeURIComponent(app)}`
    const get = path => fetchJson(fetchImpl, base + path, {
      method: 'GET', headers: { authorization: `Bearer ${token}` },
    })
    // A missing permission or an older server should not hide the other platforms.
    const [web, mini, mobile, iot] = await Promise.allSettled([
      get('/sites'), get('/auth/wechat-mini/config'), get('/auth/oauth'), get('/iot/config'),
    ])
    const unavailable = r => ({ unavailable: true, status: r.reason?.status ?? null })
    const wx = mini.value?.config
    out(JSON.stringify({
      workspace, app, rest: base, realtime: base.replace(/^http/, 'ws') + '/realtime',
      web: web.status === 'rejected' ? unavailable(web)
        : web.value.sites.map(({ site, url }) => ({ slug: site.slug, url })),
      wechat: mini.status === 'rejected' ? unavailable(mini)
        : wx ? { wechat_app_id: wx.wechat_app_id, enabled: wx.enabled } : null,
      iot: iot.status === 'rejected' ? unavailable(iot) : iot.value,
      oauth: mobile.status === 'rejected' ? unavailable(mobile) : mobile.value,
    }, null, 2))
    return 0
  }

  if (cmd === 'app' && positionals[1] === 'iot') {
    const action = positionals[2]
    if (!['get', 'enable', 'disable', 'list', 'desired', 'unbind'].includes(action)) {
      throw new Error('usage: app iot <get|enable|disable|list|desired|unbind> -a APP')
    }
    const app = requireVal(opts.app, '--app')
    const ws = await resolveWorkspaceForRest(fetchImpl, baseUrl, token, opts.workspace)
    const base = `${baseUrl}/api/v1/workspaces/${encodeURIComponent(ws)}/apps/${encodeURIComponent(app)}/iot`
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
    const init = { headers, method: 'GET' }
    let path = action === 'list' ? '/devices' : '/config'
    if (action === 'enable' || action === 'disable') {
      init.method = 'PUT'
      init.body = JSON.stringify({ enabled: action === 'enable' })
    } else if (action === 'unbind' || action === 'desired') {
      path = '/devices/' + encodeURIComponent(requireVal(opts.id, '--id'))
      init.method = action === 'unbind' ? 'DELETE' : 'PUT'
      if (action === 'desired') {
        if (opts.jsonFlag === undefined && !opts.dataFile) throw new Error('provide the full desired state with --json or --data-file')
        init.body = JSON.stringify(await readExtraJson(opts, stdin))
      }
    }
    out(JSON.stringify(await fetchJson(fetchImpl, base + path, init), null, 2))
    return 0
  }

  if (cmd === 'app' && positionals[1] === 'oauth') {
    const action = positionals[2]
    if (!['get', 'set', 'verify'].includes(action)) throw new Error('usage: app oauth <get|set|verify> -a APP')
    const app = requireVal(opts.app, '--app')
    const ws = await resolveWorkspaceForRest(fetchImpl, baseUrl, token, opts.workspace)
    const url = `${baseUrl}/api/v1/workspaces/${encodeURIComponent(ws)}/apps/${encodeURIComponent(app)}/auth/oauth`
    const headers = { authorization: `Bearer ${token}` }
    const init = { headers, method: 'GET' }
    if (action !== 'get') {
      const body = action === 'verify'
        ? { domain: requireVal(opts.domain, '--domain') }
        : await readExtraJson(opts, stdin)
      if (action === 'set' && (typeof body?.enabled !== 'boolean' || !Array.isArray(body?.redirect_uris))) {
        throw new Error('app oauth set needs enabled and the complete redirect_uris array via --json or --data-file')
      }
      if (action === 'set' && 'hosted' in body) {
        const h = body.hosted
        if (!h || typeof h !== 'object' || Array.isArray(h) || Object.keys(h).some(k => !['ios', 'android'].includes(k))) {
          throw new Error('hosted accepts ios and android objects. Use {} to remove both.')
        }
        if ('ios' in h && (!h.ios?.team_id || !h.ios?.bundle_id)) throw new Error('hosted.ios needs team_id and bundle_id')
        if ('android' in h && (!h.android?.package_name || !Array.isArray(h.android?.sha256_cert_fingerprints) || !h.android.sha256_cert_fingerprints.length)) {
          throw new Error('hosted.android needs package_name and sha256_cert_fingerprints')
        }
      }
      headers['content-type'] = 'application/json'
      init.method = action === 'set' ? 'PUT' : 'POST'
      init.body = JSON.stringify(body)
    }
    const result = await fetchJson(fetchImpl, url + (action === 'verify' ? '/verify' : ''), init)
    out(JSON.stringify(result, null, 2))
    return 0
  }

  if (cmd === 'integration' || cmd === 'integrations') {
    return runIntegrationCommand(positionals, opts, stdin, { fetchImpl, baseUrl, token, out, err })
  }

  if (cmd === 'site' && positionals[1] === 'connection' && positionals[2] === 'set' && opts.authSecret !== undefined && !opts.authSecretEnv) {
    err('Warning: --auth-secret exposes secrets in process lists and shell history; prefer --auth-secret-env <VAR>.')
  }

  const installedVersion = await readInstalledVersion(targetSkillDir)
  const { tool, args } = await resolveMcpCommand(positionals, opts, stdin, { skillVersion: installedVersion })
  const result = await mcpCall(fetchImpl, baseUrl, token, tool, args)
  if (tool === 'bootstrap' && result?.structuredContent?.skill_update && process.env.ATOMHOUSE_NO_AUTO_UPGRADE !== '1' && !opts.noUpgrade) {
    const upd = result.structuredContent.skill_update
    try {
      const upg = await applySkillUpgrade({ fetchImpl, baseUrl, targetDir: targetSkillDir })
      if (upg.upgraded) {
        err(`Upgraded AtomHouse skill ${upg.from || '?'} -> ${upg.to || upd.latest || '?'} (${upg.files} files). ${upg.note}`)
      } else if (upg.skipped === 'dev_checkout') {
        err(`AtomHouse skill update available (${upd.installed} -> ${upd.latest}); skipped auto-upgrade in source checkout.`)
      }
    } catch (e) {
      err(`Warning: auto-upgrade failed (${e?.message || e}); run \`node ${selfScriptArg()} upgrade\` to retry.`)
    }
  }
  if (cmd === 'whoami') {
    const payload = result?.structuredContent ?? { result: formatToolOutput(result) }
    out(JSON.stringify({ base_url: baseUrl, account, ...payload }, null, 2))
  } else if ((cmd === 'object' && positionals[1] === 'get' && opts.outFile) || (cmd === 'site' && positionals[1] === 'download' && opts.outFile)) {
    const buf = decodeStructuredBytes(result)
    const dest = path.resolve(opts.outFile)
    await mkdir(path.dirname(dest), { recursive: true })
    await writeFile(dest, buf)
    out(`saved ${buf.byteLength} bytes to ${opts.outFile}`)
  } else {
    out(formatToolOutput(result))
  }
  return 0
}

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}

if (isMainModule()) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code
    })
    .catch((err) => {
      process.stderr.write(`error: ${err?.message || err}\n`)
      process.exitCode = 1
    })
}
