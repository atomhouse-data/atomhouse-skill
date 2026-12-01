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
  return process.env.ATOMHOUSE_CONFIG_DIR ||
    path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'atomhouse')
}

export function credentialPath(account = 'default') {
  const safe = String(account).replace(/[^a-zA-Z0-9._@-]/g, '_')
  return path.join(configRoot(), 'credentials', `${safe}.token`)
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

export async function readToken({ account = 'default', file } = {}) {
  if (process.env.ATOMHOUSE_TOKEN) return process.env.ATOMHOUSE_TOKEN.trim()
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
