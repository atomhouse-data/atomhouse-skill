import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { resolveTarget, TARGETS, findInstallation, writeGenericEntry } from './targets.js'
import { credentialPath, removeToken, saveAccountBaseUrl, saveToken } from './credentials.js'
import {
  runCli as runBundledCli, shellArg, parseZipEntries, installSkillEntries, resolveBaseUrl,
  detectAgentClientName, validateAccount, RESOURCE_HELP, versionIsNewer,
} from '../skill/scripts/atomhouse.mjs'

const help = `atomhouse-skill — install the AtomHouse skill

Usage:
  npx atomhouse-skill add [--connect] [options]
  npx atomhouse-skill connect [options]
  npx atomhouse-skill list [options]
  npx atomhouse-skill doctor [options]
  npx atomhouse-skill upgrade [--check] [options]
  npx atomhouse-skill capabilities [--json] [options]
  npx atomhouse-skill login [--wait] [options]
  npx atomhouse-skill claim <USER-CODE> [--account NAME]
  npx atomhouse-skill token set [--account NAME]
  npx atomhouse-skill token path [--account NAME]
  npx atomhouse-skill token clear [--account NAME]
  npx atomhouse-skill <whoami|logout|${Object.keys(RESOURCE_HELP).join('|')}> [args]

Options:
  --target NAME   claude (default), antigravity, codex, dsh, cursor, workbuddy, or generic
                  generic needs --dir; the others use their home skills directory
  --project       Project scope for claude, cursor, codex or antigravity
  --account NAME  Use the named profile and ignore ATOMHOUSE_TOKEN
  --json          Structured auth results for connect, login and claim
  --dir PATH      Install into an explicit skills directory
  --base-url URL  Use another AtomHouse instance (e.g. https://atomhouse.cloud)
  --connect       After \`add\`, immediately run \`connect\` (returns summary if signed in, or auth link)
  --force         Update an existing installation in place
  --allow-downgrade  Permit an older version only with --force
  --no-context    Ignore project defaults for this command
  --yes           Accepted for non-interactive scripts
  -h, --help      Show this help

With no --target/--dir, an interactive terminal asks which agent you are installing for.
Non-interactive installs use the detected agent or Claude Code. Scripts should pass --target.
Other filesystem agents: use --target generic --dir /path/to/skills.
Token commands store credentials under ~/.atomhouse_cfg/credentials/, mode 600.

\`doctor\` checks the installed skill, the AtomHouse health endpoint, and whether
the selected credential can read /auth/me. It never prints the token.

The package bundles a default skill, so \`add\` works offline. Use
--base-url https://atomhouse.cloud for the international service, or another
instance URL for a self-hosted one. No token is stored by \`add\`.
After installing, run the printed \`connect\` command to authorize this machine and read the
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
    args.command !== 'upgrade' &&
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
    else if (arg === '--check' && args.command === 'upgrade') args.check = true
    else if (arg === '--wait' && args.command === 'login') args.wait = true
    else if (arg === '--connect' && args.command === 'add') args.connect = true
    else if (arg === '--project') args.project = true
    else if (arg === '--force') args.force = true
    else if (arg === '--allow-downgrade' && ['add', 'upgrade'].includes(args.command)) args.allowDowngrade = true
    else if (arg === '--no-context' && args.command === 'doctor') args.noContext = true
    else if (arg === '--allow-insecure-http') args.allowInsecureHttp = true
    else if (arg === '--yes' || arg === '-y') args.yes = true
    else if (arg === '-h' || arg === '--help') args.command = 'help'
    else throw new Error(`unknown option "${arg}"`)
  }
  if (args.allowDowngrade && !args.force) throw new Error('--allow-downgrade requires --force')
  if (args.account !== undefined) validateAccount(args.account)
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
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('base URL must not contain credentials, a query or a fragment')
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

async function localEntries(dir, prefix = '') {
  const entries = []
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (item.name.startsWith('.')) continue
    const file = path.join(dir, item.name)
    const relPath = prefix + item.name
    if (item.isDirectory()) entries.push(...await localEntries(file, relPath + '/'))
    if (item.isFile()) entries.push({ relPath, data: await readFile(file) })
  }
  return entries
}

async function install({ baseUrl, resolved, force, allowDowngrade }) {
  const target = await findInstallation(resolved)
  if (await stat(target).catch(() => null)) {
    if (!force) throw new Error(`${target} already exists. Use --force to update in place.`)
    const body = await readFile(path.join(target, 'SKILL.md'), 'utf8')
    if (!/^name:\s*atomhouse\s*$/m.test(body)) throw new Error(`Not an AtomHouse installation: ${target}`)
  }
  let entries
  if (baseUrl) {
    const response = await fetch(`${baseUrl}/api/v1/skill.zip`, {
      headers: { accept: 'application/zip' },
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) throw new Error(`download failed: ${response.status} ${response.statusText}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error('the downloaded archive is empty or too large')
    entries = parseZipEntries(bytes)
  } else {
    entries = await localEntries(fileURLToPath(new URL('../skill', import.meta.url)))
  }
  entries.push(...await localEntries(fileURLToPath(new URL('./mcp', import.meta.url)), 'mcp/'))
  const result = await installSkillEntries({ entries, targetDir: target, force, allowDowngrade })
  if (resolved.target === 'generic') await writeGenericEntry(target)
  return { target, ...result }
}

/** Sign this machine in with the platform's device flow.
 *
 * The browser does the password/2FA part; this process only prints the link and polls. The
 * token is written to the same private credential file the MCP client reads, never printed.
 */
async function login(args) {
  const { baseUrl } = await resolveBaseUrl(args)
  const account = args.account || 'default'
  const started = await postJson(`${baseUrl}/api/v1/auth/device`, {
    client_name: args.target ? selectedTarget(args).label : detectAgentClientName(),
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

function currentTarget() {
  const client = detectAgentClientName()
  return Object.keys(TARGETS).find(key => TARGETS[key].label === client) || 'claude'
}

function selectedTarget(args) {
  return resolveTarget({ ...args, target: args.target || (args.dir ? 'generic' : currentTarget()) })
}

function scopeArgs(args) {
  return [
    ...(args.baseUrl ? ['--base-url', args.baseUrl] : []),
    ...(args.account ? ['--account', args.account] : []),
    ...(args.allowInsecureHttp ? ['--allow-insecure-http'] : []),
  ]
}

async function delegate(argv, target) {
  // Use the trusted npm implementation with the selected installation's paths and version.
  // Never import JavaScript discovered in a project or update npm's cache as a skill.
  const skillDir = target || (process.env.ATOMHOUSE_SKILL_DIR && path.resolve(process.env.ATOMHOUSE_SKILL_DIR))
  const code = await runBundledCli(argv, { skillDir, commandPrefix: skillDir ? undefined : 'npx atomhouse-skill' })
  if (code) process.exitCode = code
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
  if (args.target || args.dir || args.yes || !process.stdin.isTTY) return selectedTarget(args)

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
  const target = await findInstallation(selectedTarget(args))
  const root = path.dirname(target)
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const skills = []
  for (const entry of entries) {
    if (entry.isDirectory() || (entry.isSymbolicLink() && (await stat(path.join(root, entry.name)).catch(() => null))?.isDirectory())) {
      skills.push(entry.name)
    }
  }
  if (skills.length === 0) console.log(`No skills in ${root}`)
  else console.log(`Skills in ${root}:\n${skills.map(name => '  ' + name).join('\n')}`)
}

const AUTH_COMMANDS = new Set(['connect', 'logout', 'claim', 'whoami', 'capabilities', 'login'])
const RESOURCE_COMMANDS = new Set(['integrations', ...Object.keys(RESOURCE_HELP)])

async function installedSkill(resolved, diagnose = false) {
  let target
  try {
    target = await findInstallation(resolved)
  } catch (error) {
    if (!diagnose || !error.installations) throw error
    console.log(JSON.stringify({ ok: false, status: 'duplicate_installation', next_action: 'select_installation',
      installations: error.installations }))
    process.exitCode = 1
    return
  }
  const body = await readFile(path.join(target, 'SKILL.md'), 'utf8').catch(() => '')
  if (!/^name:\s*atomhouse\s*$/m.test(body)) {
    if (diagnose) console.log(JSON.stringify({ ok: false, installed: false, skill_dir: target,
      status: 'installation_missing', next_action: 'check_installation_path' }))
    else console.error(`Missing AtomHouse SKILL.md in ${target}. Check --target, --project or --dir.`)
    process.exitCode = 1
    return
  }
  return target
}

// Only auth commands can consume these selectors. Resource commands have their own --target and --dir.
async function delegateAuth(argv) {
  const selectors = []
  const command = []
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--project' || /^--(target|dir)=/.test(flag)) selectors.push(flag)
    else if (flag === '--target' || flag === '--dir') {
      if (!argv[i + 1] || argv[i + 1].startsWith('-')) throw new Error(`${flag} needs a value`)
      selectors.push(flag, argv[++i])
    } else command.push(flag)
  }
  if (!selectors.length || command.includes('--help')) return delegate(command)
  const resolved = selectedTarget(parseArgs(['list', ...selectors]))
  const target = await installedSkill(resolved)
  if (!target) return
  if (resolved.target !== 'generic' && !command.some(arg => /^--client(=|$)/.test(arg))) {
    command.push('--client', resolved.label)
  }
  return delegate(command, target)
}

export async function main(argv) {
  if (RESOURCE_COMMANDS.has(argv[0])) return delegate(argv)
  if (AUTH_COMMANDS.has(argv[0]) && !(argv[0] === 'login' && argv.includes('--wait'))) return delegateAuth(argv)
  const args = parseArgs(argv)
  if (args.command === 'help') {
    console.log(help)
    return
  }
  if (args.command === 'login') return login(args)
  if (args.command === 'token') {
    const account = args.account || 'default'
    if (args.subcommand === 'path') {
      console.log(credentialPath(account))
    } else if (args.subcommand === 'clear') {
      await removeToken({ account })
      console.log(`Removed ${credentialPath(account)}`)
    } else if (args.subcommand === 'set') {
      if (args.account && process.stdin.isTTY) throw new Error('Pipe the selected profile token via stdin')
      const token = (!args.account && process.env.ATOMHOUSE_TOKEN) || await readStdin()
      if (!token.trim()) throw new Error('Provide a non-empty token on stdin')
      const { baseUrl } = await resolveBaseUrl(args)
      const file = await saveToken(token, { account })
      await saveAccountBaseUrl(account, baseUrl)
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
  if (['doctor', 'upgrade'].includes(args.command)) {
    const resolved = selectedTarget(args)
    const target = await installedSkill(resolved, args.command === 'doctor')
    if (!target) return
    await delegate([args.command, ...scopeArgs(args), ...(args.check ? ['--check'] : []), ...(args.force ? ['--force'] : []),
      ...(args.allowDowngrade ? ['--allow-downgrade'] : []), ...(args.noContext ? ['--no-context'] : [])], target)
    if (args.command === 'upgrade' && !args.check && resolved.target === 'generic') await writeGenericEntry(target)
    return
  }
  const resolved = await chooseTarget(args)
  if (!resolved) return
  const { target, from, to } = await install({ baseUrl: chooseBaseUrl(args), resolved, force: args.force, allowDowngrade: args.allowDowngrade })
  console.log(`Installed ${path.basename(target)} ${from ? from + ' -> ' : ''}${to} into ${target}`)
  if (args.baseUrl) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    if (versionIsNewer(pkg.version, to)) console.warn(`The selected server supplied ${to}, older than this installer (${pkg.version}). Check installed command support before use.`)
  }
  console.log('Restart your agent or reload skills.')
  const client = resolved.target === 'generic' ? [] : ['--client', resolved.label]
  const connectArgs = ['connect', ...scopeArgs(args), ...client]
  if (args.connect) return delegate(connectArgs, target)
  const script = path.join(target, 'scripts', 'atomhouse.mjs')
  const command = parts => ['node', script, ...parts].map(shellArg).join(' ')
  console.log('Next:')
  console.log('  1. ' + command(connectArgs))
  console.log('  2. ' + command(['doctor', ...scopeArgs(args)]))
  console.log(`  3. Follow ${path.join(target, 'SKILL.md')}`)
}
