import path from 'node:path'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'

/**
 * Credentials live outside the skill directory.
 *
 * A skill directory is commonly synced, backed up, or committed to a dotfiles repo. The
 * token belongs in a dedicated config directory with owner-only permissions instead.
 */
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

export async function readAccountOrigin(account = 'default') {
  try {
    const raw = await readFile(configJsonPath(), 'utf8')
    const cfg = JSON.parse(raw)
    const entry = cfg?.accounts?.[account]
    if (entry?.origin) return entry.origin
    if (entry?.baseUrl) return new URL(entry.baseUrl).origin
    return undefined
  } catch {
    return undefined
  }
}

export async function saveAccountBaseUrl(account = 'default', baseUrl) {
  const origin = new URL(baseUrl).origin
  let cfg = {}
  try {
    const raw = await readFile(configJsonPath(), 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') cfg = parsed
  } catch {
    cfg = {}
  }
  if (!cfg.accounts || typeof cfg.accounts !== 'object') cfg.accounts = {}
  cfg.accounts[account] = { ...(cfg.accounts[account] || {}), baseUrl, origin }
  await mkdir(configRoot(), { recursive: true, mode: 0o700 })
  await chmod(configRoot(), 0o700).catch(() => {})
  await writeFile(configJsonPath(), JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
  await chmod(configJsonPath(), 0o600).catch(() => {})
}

export async function saveToken(token, { account = 'default' } = {}) {
  const value = String(token || '').trim()
  if (!value) throw new Error('token is empty')
  const file = credentialPath(account)
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  await chmod(path.dirname(file), 0o700)
  await writeFile(file, value + '\n', { mode: 0o600 })
  await chmod(file, 0o600)
  return file
}

export async function readToken({ account, file } = {}) {
  if (!account && !file && process.env.ATOMHOUSE_TOKEN) return process.env.ATOMHOUSE_TOKEN.trim()
  const target = file ? path.resolve(file) : credentialPath(account)
  try {
    return (await readFile(target, 'utf8')).trim()
  } catch {
    return ''
  }
}

export async function removeToken({ account = 'default' } = {}) {
  await rm(credentialPath(account), { force: true })
}
