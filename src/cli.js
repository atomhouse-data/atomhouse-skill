import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { unzipSync } from 'fflate'

const choices = {
  global: 'https://atomhouse.cloud',
  cn: 'https://atomhouse.cn',
}

const help = `atomhouse-skill — install the AtomHouse skill

Usage:
  npx atomhouse-skill add [options]

Options:
  --base-url URL       AtomHouse instance, e.g. https://atomhouse.cloud
  --profile cn|global  Shortcut for atomhouse.cn or atomhouse.cloud
  --project            Install into ./.claude/skills instead of ~/.claude/skills
  --dir PATH           Install into an explicit skills directory
  --force              Replace an existing skill directory
  --yes                Do not ask for confirmation
  -h, --help           Show this help

The skill is downloaded from <base-url>/api/v1/skill.zip. No token is stored by
this command; the installed skill explains how to obtain and secure one.`

export function skillsDir({ project = false, dir } = {}) {
  if (dir) return path.resolve(dir)
  const root = project
    ? path.join(process.cwd(), '.claude')
    : process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude')
  return path.join(root, 'skills')
}

export function parseArgs(argv) {
  const args = { command: argv[0] || 'add', force: false, yes: false, project: false }
  if (args.command === '-h' || args.command === '--help' || args.command === 'help') {
    args.command = 'help'
    return args
  }
  if (args.command !== 'add' && args.command !== 'list') {
    throw new Error(`unknown command "${args.command}"; try \`npx atomhouse-skill --help\``)
  }
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    const take = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`)
      return argv[++i]
    }
    if (arg === '--base-url') args.baseUrl = take()
    else if (arg.startsWith('--base-url=')) args.baseUrl = arg.slice('--base-url='.length)
    else if (arg === '--profile') args.profile = take()
    else if (arg.startsWith('--profile=')) args.profile = arg.slice('--profile='.length)
    else if (arg === '--dir') args.dir = take()
    else if (arg.startsWith('--dir=')) args.dir = arg.slice('--dir='.length)
    else if (arg === '--project') args.project = true
    else if (arg === '--force') args.force = true
    else if (arg === '--yes' || arg === '-y') args.yes = true
    else if (arg === '-h' || arg === '--help') args.command = 'help'
    else throw new Error(`unknown option "${arg}"`)
  }
  if (args.profile && !(args.profile in choices)) {
    throw new Error('--profile must be cn or global')
  }
  return args
}

function validateBaseUrl(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`not a URL: ${raw}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('base URL must be http:// or https://')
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

async function install({ baseUrl, targetRoot, force }) {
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
  const target = path.join(targetRoot, skill.name)
  if ((await stat(target).catch(() => null)) && !force) {
    throw new Error(`${target} already exists; pass --force to replace it`)
  }
  await rm(target, { recursive: true, force: true })
  for (const [entry, body] of skill.files) {
    const destination = path.join(targetRoot, entry)
    await mkdir(path.dirname(destination), { recursive: true })
    await writeFile(destination, body, { mode: 0o644 })
  }
  return target
}

async function chooseBaseUrl(args) {
  if (args.baseUrl) return validateBaseUrl(args.baseUrl)
  if (args.profile) return choices[args.profile]
  if (!input.isTTY) {
    throw new Error('pass --base-url (or --profile cn|global) when not running interactively')
  }
  const rl = createInterface({ input, output })
  try {
    const answer = (await rl.question(
      'Which AtomHouse?\n  1) AtomHouse Cloud (global) https://atomhouse.cloud\n  2) AtomHouse Cloud (China) https://atomhouse.cn\n  3) Self-hosted\n> ',
    )).trim()
    if (answer === '1' || answer === '') return choices.global
    if (answer === '2') return choices.cn
    if (answer === '3') {
      const url = (await rl.question('Base URL (https://…): ')).trim()
      return validateBaseUrl(url)
    }
    throw new Error('choose 1, 2 or 3')
  } finally {
    rl.close()
  }
}

async function list(args) {
  const root = skillsDir(args)
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const skills = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  if (skills.length === 0) console.log(`No skills in ${root}`)
  else console.log(`Skills in ${root}:\n${skills.map((name) => `  ${name}`).join('\n')}`)
}

export async function main(argv) {
  const args = parseArgs(argv)
  if (args.command === 'help') {
    console.log(help)
    return
  }
  if (args.command === 'list') {
    await list(args)
    return
  }
  const baseUrl = await chooseBaseUrl(args)
  const targetRoot = skillsDir(args)
  if (!args.yes && input.isTTY) {
    const rl = createInterface({ input, output })
    try {
      const answer = await rl.question(`Install the skill from ${baseUrl} into ${targetRoot}? [Y/n] `)
      if (answer.trim().toLowerCase() === 'n') {
        console.log('Nothing installed.')
        return
      }
    } finally {
      rl.close()
    }
  }
  const target = await install({ baseUrl, targetRoot, force: args.force })
  console.log(`Installed ${path.basename(target)} into ${target}`)
  console.log('Restart your agent or reload skills; the skill explains how to authenticate.')
}
