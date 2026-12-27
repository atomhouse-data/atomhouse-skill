import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { unzipSync } from 'fflate'
import { resolveTarget, targetNames, writeGenericEntry } from './targets.js'
import { credentialPath, readAccountOrigin, readToken, removeToken, saveAccountBaseUrl, saveToken } from './credentials.js'
import { runCli as runBundledCli } from '../skill/scripts/atomhouse.mjs'

const help = `atomhouse-skill — install the AtomHouse skill

Usage:
  npx atomhouse-skill add [--connect] [options]
  npx atomhouse-skill connect [options]
  npx atomhouse-skill doctor [options]
  npx atomhouse-skill login [--wait] [options]
  npx atomhouse-skill claim <USER-CODE> [--account NAME]
  npx atomhouse-skill token set [--account NAME]
  npx atomhouse-skill token path [--account NAME]
  npx atomhouse-skill token clear [--account NAME]
  npx atomhouse-skill <whoami|workspace|app|table|sql|object|site|fn|release> [args]

Options:
  --target NAME   claude (default), antigravity, codex, dsh, cursor, workbuddy, or generic
                  generic needs --dir; the others use their home skills directory
  --project       Install into the project skills directory (./.claude/skills or ./.agents/skills)
  --dir PATH      Install into an explicit skills directory
  --base-url URL  Use another AtomHouse instance (e.g. https://atomhouse.cloud)
  --connect       After \`add\`, immediately run \`connect\` (returns summary if signed in, or auth link)
  --force         Replace an existing skill directory
  --yes           Accepted for non-interactive scripts
  -h, --help      Show this help

With no --target/--dir, an interactive terminal asks which agent you are installing for.
Non-interactive installs and --yes default to --target claude; scripts should pass --target.
Other filesystem agents: use --target generic --dir /path/to/skills.
Token commands store credentials under ~/.atomhouse_cfg/credentials/, mode 600.

\`doctor\` checks the installed skill, the AtomHouse health endpoint, and whether
$ATOMHOUSE_TOKEN can read /auth/me. It never prints the token.

The package bundles a default skill, so \`add\` works offline. Use
--base-url https://atomhouse.cloud for the international service, or another
instance URL for a self-hosted one. No token is stored by \`add\`.
After installing, run \`login\` once to authorize this machine and read the
installed INSTALL.md for the next steps.`

export function skillsDir({ project = false, dir } = {}) {
  if (dir) return path.resolve(dir)
  const root = project
    ? path.join(process.cwd(), '.claude')
    : process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude')
  return path.join(root, 'skills')
}

export function parseArgs(argv) {
  const args = { command: argv[0] || 'add', force: false, yes: false, project: false, allowInsecureHttp: false }
  if (args.command === '-h' || args.command === '--help' || args.command === 'help') {
    args.command = 'help'
    return args
  }
  if (
    args.command !== 'add' &&
    args.command !== 'list' &&
    args.command !== 'doctor' &&
    args.command !== 'token' &&
    args.command !== 'login'
  ) {
    throw new Error(`unknown command "${args.command}"; try \`npx atomhouse-skill --help\``)
  }
  if (args.command === 'token') {
    args.subcommand = argv[1] || 'path'
    argv = [argv[0], ...argv.slice(2)]
  }
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    const take = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`)
      return argv[++i]
    }
    if (arg === '--base-url') args.baseUrl = take()
    else if (arg.startsWith('--base-url=')) args.baseUrl = arg.slice('--base-url='.length)
    else if (arg === '--target') args.target = take()
    else if (arg.startsWith('--target=')) args.target = arg.slice('--target='.length)
    else if (arg === '--dir') args.dir = take()
    else if (arg.startsWith('--dir=')) args.dir = arg.slice('--dir='.length)
    else if (arg === '--account') args.account = take()
    else if (arg.startsWith('--account=')) args.account = arg.slice('--account='.length)
    else if (arg === '--wait' && args.command === 'login') args.wait = true
    else if (arg === '--connect' && args.command === 'add') args.connect = true
    else if (arg === '--project') args.project = true
    else if (arg === '--force') args.force = true
    else if (arg === '--allow-insecure-http') args.allowInsecureHttp = true
    else if (arg === '--yes' || arg === '-y') args.yes = true
    else if (arg === '-h' || arg === '--help') args.command = 'help'
    else throw new Error(`unknown option "${arg}"`)
  }
  return args
}

export function validateBaseUrl(raw, { allowInsecureHttp = false } = {}) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`not a URL: ${raw}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('base URL must be http:// or https://')
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname.toLowerCase())
  if (url.protocol === 'http:' && !isLoopback && !allowInsecureHttp) {
    throw new Error(`refusing plaintext http:// for non-local host "${url.hostname}" (use https:// or --allow-insecure-http)`)
  }
  if (url.username || url.password) {
    throw new Error('base URL must not contain credentials')
  }
  url.pathname = url.pathname.replace(/\/+$/, '')
  return url.toString().replace(/\/$/, '')
}

function safeEntries(files) {
  const names = Object.keys(files)
  if (names.length === 0) throw new Error('the archive is empty')
  const normalized = names.map((name) => {
    if (name.includes('\\') || name.includes('\0')) throw new Error(`unsafe archive entry: ${name}`)
    const parts = name.split('/')
    if (parts.some((part) => part === '..' || part === '')) {
      throw new Error(`unsafe archive entry: ${name}`)
    }
    return name
  })
  const roots = new Set(normalized.map((name) => name.split('/')[0]))
  if (roots.size !== 1) throw new Error('the archive must contain exactly one skill folder')
  const [root] = roots
  if (!root || !normalized.includes(`${root}/SKILL.md`)) {
    throw new Error('the archive does not contain SKILL.md')
  }
  return { root, names: normalized }
}

export function extractSkill(files) {
  const { root, names } = safeEntries(files)
  return { name: root, files: names.map((name) => [name, files[name]]) }
}

/** Put the executable MCP client beside the markdown skill. A skill that documents JS calls
 * should carry the implementation, otherwise an offline install has only prose. */
async function installClient(target) {
  const source = fileURLToPath(new URL('../src/mcp', import.meta.url))
  await cp(source, path.join(target, 'mcp'), { recursive: true })
}

async function install({ baseUrl, targetRoot, force, targetKind }) {
  const bundled = fileURLToPath(new URL('../skill', import.meta.url))
  if (!baseUrl) {
    const target = path.join(targetRoot, 'atomhouse')
    if ((await stat(target).catch(() => null)) && !force) {
      throw new Error(`${target} already exists; pass --force to replace it`)
    }
    await rm(target, { recursive: true, force: true })
    await mkdir(targetRoot, { recursive: true })
    await cp(bundled, target, { recursive: true })
    await installClient(target)
    if (targetKind === 'generic') await writeGenericEntry(target)
    return target
  }
  const response = await fetch(`${baseUrl}/api/v1/skill.zip`, {
    headers: { accept: 'application/zip' },
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) {
    throw new Error(`download failed: ${response.status} ${response.statusText}`)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > 20 * 1024 * 1024) {
    throw new Error('the downloaded archive is empty or too large')
  }
  const archive = unzipSync(bytes)
  const skill = extractSkill(archive)
  const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
  let totalBytes = 0
  for (const [, body] of skill.files) {
    totalBytes += body?.byteLength ?? 0
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('the downloaded archive exceeds maximum uncompressed size (50 MiB)')
    }
  }
  const target = path.join(targetRoot, skill.name)
  if ((await stat(target).catch(() => null)) && !force) {
    throw new Error(`${target} already exists; pass --force to replace it`)
  }
  await rm(target, { recursive: true, force: true })
  const resolvedRoot = path.resolve(targetRoot)
  for (const [entry, body] of skill.files) {
    const destination = path.resolve(resolvedRoot, entry)
    if (!destination.startsWith(resolvedRoot + path.sep)) {
      throw new Error(`unsafe archive entry: ${entry}`)
    }
    await mkdir(path.dirname(destination), { recursive: true })
    await writeFile(destination, body, { mode: 0o644 })
  }
  await installClient(target)
  if (targetKind === 'generic') await writeGenericEntry(target)
  return target
}

/** Sign this machine in with the platform's device flow.
 *
 * The browser does the password/2FA part; this process only prints the link and polls. The
 * token is written to the same private credential file the MCP client reads, never printed.
 */
async function login(args) {
  const baseUrl = validateBaseUrl(args.baseUrl || 'https://atomhouse.cn', { allowInsecureHttp: args.allowInsecureHttp })
  const account = args.account || 'default'
  const started = await postJson(`${baseUrl}/api/v1/auth/device`, {
    client_name: 'atomhouse-skill',
  })
  const deviceCode = started.device_code
  if (!deviceCode) throw new Error('the instance did not return a device code')
  console.log('')
  console.log('Open AtomHouse authorization / 点击这里打开 AtomHouse 授权')
  console.log(`  ${started.verification_uri_complete}`)
  console.log('')
  console.log(`Code, if you are reading this on another device: ${started.user_code}`)
  console.log('')
  const expires = Number(started.expires_in) > 0 ? Number(started.expires_in) : 600
  const deadline = Date.now() + expires * 1000
  while (Date.now() < deadline) {
    const poll = await postJson(`${baseUrl}/api/v1/auth/device/token`, {
      device_code: deviceCode,
      wait_seconds: 25,
    })
    if (poll.status === 'approved') {
      if (!poll.access_token) throw new Error('approval returned no access token')
      const file = await saveToken(poll.access_token, { account })
      await saveAccountBaseUrl(account, baseUrl)
      console.log(`Signed in. Token saved to ${file} (mode 600).`)
      return
    }
    if (poll.status === 'denied') throw new Error('the sign-in was denied')
    if (poll.status === 'expired') throw new Error('the sign-in code expired; run login again')
    if (poll.status === 'consumed') throw new Error('the sign-in code was already used; run login again')
    if (poll.status !== 'pending') throw new Error(`unexpected sign-in status: ${poll.status}`)
  }
  throw new Error('the sign-in timed out; run login again')
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  })
  const text = await response.text()
  let parsed
  try {
    parsed = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(`AtomHouse returned non-JSON (${response.status})`)
  }
  if (!response.ok) {
    throw new Error(parsed?.error?.message || `AtomHouse request failed (${response.status})`)
  }
  return parsed
}

async function doctor(args) {
  const resolved = resolveTarget({ target: args.target || 'claude', project: args.project, dir: args.dir })
  const root = resolved.root
  const target = path.join(root, 'atomhouse')
  const skillFile = path.join(target, 'SKILL.md')
  const baseUrl = args.baseUrl ? validateBaseUrl(args.baseUrl, { allowInsecureHttp: args.allowInsecureHttp }) : 'https://atomhouse.cn'
  let failed = false
  const check = (ok, message) => {
    console.log(`${ok ? '✓' : '✗'} ${message}`)
    if (!ok) failed = true
  }
  try {
    const body = await readFile(skillFile, 'utf8')
    const name = body.match(/^name:\s*(\S+)/m)?.[1]
    check(name === 'atomhouse', `skill installed at ${skillFile}`)
  } catch {
    check(false, `no skill at ${skillFile}; run: npx atomhouse-skill add`)
  }
  try {
    const health = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(15_000) })
    check(health.ok, `${baseUrl}/healthz`)
  } catch (error) {
    check(false, `${baseUrl}/healthz: ${error.message}`)
  }
  const account = args.account || 'default'
  const token = await readToken({ account })
  if (!token) {
    console.log('• No token found; run: npx atomhouse-skill login')
  } else {
    const savedOrigin = await readAccountOrigin(account)
    const targetOrigin = new URL(baseUrl).origin
    if (!process.env.ATOMHOUSE_TOKEN && savedOrigin && savedOrigin !== targetOrigin) {
      check(false, `stored token for account "${account}" is bound to ${savedOrigin}, not ${targetOrigin}`)
    } else {
      try {
        const me = await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15_000),
        })
        check(me.ok, me.ok ? 'token accepted; account identity confirmed' : 'token rejected; obtain a new one')
      } catch (error) {
        check(false, `auth check failed: ${error.message}`)
      }
    }
  }
  if (failed) process.exitCode = 1
}

function chooseBaseUrl(args) {
  return args.baseUrl ? validateBaseUrl(args.baseUrl, { allowInsecureHttp: args.allowInsecureHttp }) : ''
}

const MCP_ONLY_CONFIG = `{
  "mcpServers": {
    "atomhouse": {
      "url": "https://atomhouse.cn/api/v1/mcp",
      "headers": {
        "Authorization": "Bearer \${ATOMHOUSE_TOKEN}"
      }
    }
  }
}`

async function chooseTarget(args) {
  if (args.target || args.dir) {
    return resolveTarget({
      target: args.target || (args.dir ? 'generic' : 'claude'),
      project: args.project,
      dir: args.dir,
    })
  }
  // A CI job or an agent-launched subprocess has no terminal. Keep the historical default
  // rather than hanging on a prompt; scripts should say --target explicitly.
  if (args.yes || !process.stdin.isTTY) return resolveTarget({ target: 'claude' })

  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    console.log('\nWhich agent are you installing AtomHouse for?')
    console.log('  1. Claude Code')
    console.log('  2. Antigravity')
    console.log('  3. Codex')
    console.log('  4. DeepSeek Harness')
    console.log('  5. Cursor')
    console.log('  6. WorkBuddy')
    console.log('  7. Another filesystem agent (choose a skills directory)')
    console.log('  8. MCP-only (print the connection config, install no files)')
    console.log('  0. Cancel')
    const answer = (await rl.question('Choice [1]: ')).trim() || '1'
    if (answer === '0') return null
    if (answer === '8') {
      console.log('\nAdd this to your agent\'s MCP configuration:\n')
      console.log(MCP_ONLY_CONFIG)
      console.log('\nCreate a token with the device flow in SKILL.md, then set ATOMHOUSE_TOKEN.')
      return null
    }
    if (answer === '7') {
      const dir = (await rl.question('Skills directory (the parent that will contain atomhouse/): ')).trim()
      if (!dir) throw new Error('a skills directory is required')
      return resolveTarget({ target: 'generic', dir })
    }
    const targets = {
      '1': 'claude',
      '2': 'antigravity',
      '3': 'codex',
      '4': 'dsh',
      '5': 'cursor',
      '6': 'workbuddy',
    }
    const target = targets[answer]
    if (!target) throw new Error(`unknown choice "${answer}"`)
    return resolveTarget({ target, project: args.project })
  } finally {
    rl.close()
  }
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let body = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => { body += chunk })
    process.stdin.on('end', () => resolve(body))
    process.stdin.on('error', reject)
  })
}

async function list(args) {
  const root = resolveTarget({ target: args.target || 'claude', project: args.project, dir: args.dir }).root
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const skills = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  if (skills.length === 0) console.log(`No skills in ${root}`)
  else console.log(`Skills in ${root}:\n${skills.map((name) => `  ${name}`).join('\n')}`)
}

const DELEGATED_CLI_COMMANDS = new Set([
  'connect',
  'logout',
  'claim',
  'whoami',
  'workspace',
  'app',
  'table',
  'sql',
  'object',
  'site',
  'fn',
  'release',
])

export async function main(argv) {
  if (argv[0] && DELEGATED_CLI_COMMANDS.has(argv[0])) {
    const code = await runBundledCli(argv)
    if (code && !process.exitCode) process.exitCode = code
    return
  }
  const args = parseArgs(argv)
  if (args.command === 'help') {
    console.log(help)
    return
  }
  if (args.command === 'login') {
    // Captured stdout often reaches chat only after the command exits.
    if (!args.wait && !process.stdout.isTTY) {
      await runBundledCli(argv)
      return
    }
    await login(args)
    return
  }
  if (args.command === 'token') {
    const account = args.account || 'default'
    if (args.subcommand === 'path') {
      console.log(credentialPath(account))
    } else if (args.subcommand === 'clear') {
      await removeToken({ account })
      console.log(`Removed ${credentialPath(account)}`)
    } else if (args.subcommand === 'set') {
      const token = process.env.ATOMHOUSE_TOKEN || await readStdin()
      if (!token.trim()) throw new Error('paste a token on stdin or set ATOMHOUSE_TOKEN')
      const file = await saveToken(token, { account })
      console.log(`Saved ${file} (mode 600)`)
    } else {
      throw new Error('token needs one of: set, path, clear')
    }
    return
  }
  if (args.command === 'list') {
    await list(args)
    return
  }
  if (args.command === 'doctor') {
    await doctor(args)
    return
  }
  const resolved = await chooseTarget(args)
  if (!resolved) return
  const baseUrl = chooseBaseUrl(args)
  const targetRoot = resolved.root
  const target = await install({
    baseUrl,
    targetRoot,
    force: args.force,
    targetKind: resolved.target,
  })
  const skillFile = path.join(target, 'SKILL.md')
  if (!(await stat(skillFile).catch(() => null))) {
    throw new Error(`installation did not produce ${skillFile}`)
  }
  console.log(`Installed ${path.basename(target)} into ${target}`)
  console.log('Restart your agent or reload skills.')
  if (args.connect) {
    console.log('')
    const connectArgs = ['connect']
    if (baseUrl) connectArgs.push('--base-url', baseUrl)
    if (args.account) connectArgs.push('--account', args.account)
    const code = await runBundledCli(connectArgs)
    if (code && !process.exitCode) process.exitCode = code
    return
  }
  console.log('')
  console.log('Next:')
  console.log('  1. Sign in once so this machine can reach AtomHouse:')
  console.log(`     npx atomhouse-skill login${baseUrl ? ` --base-url ${baseUrl}` : ''}`)
  console.log(`  2. Read the installed guide: ${path.join(target, 'INSTALL.md')}`)
  console.log(`     The full usage guide is: ${path.join(target, 'SKILL.md')}`)
  console.log('  3. Ask your agent to use the installed AtomHouse skill.')
  console.log('Check the installation with: npx atomhouse-skill doctor')
}
