import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { resolveTarget, withoutFrontmatter } from '../src/targets.js'
import { configRoot, credentialPath, readToken, removeToken, saveToken } from '../src/credentials.js'
import { configRoot as cliConfigRoot, credentialPath as cliCredentialPath } from '../skill/scripts/atomhouse.mjs'

test('the default target is Claude and resolves to its skills directory', () => {
  assert.equal(resolveTarget({}).target, 'claude')
  assert.equal(resolveTarget({ project: true }).root, path.join(process.cwd(), '.claude', 'skills'))
})

test('generic requires an explicit directory', () => {
  assert.throws(() => resolveTarget({ target: 'generic' }), /needs --dir/)
  assert.equal(resolveTarget({ target: 'generic', dir: '/tmp/skills' }).root, '/tmp/skills')
  assert.throws(() => resolveTarget({ target: 'unknown' }), /unknown target/)
})

test('frontmatter is removed for generic agents', () => {
  assert.equal(withoutFrontmatter('---\nname: x\n---\n\n# Body\n'), '# Body\n')
  assert.equal(withoutFrontmatter('# Body\n'), '# Body\n')
})

test('tokens are stored outside the skill directory with owner-only permissions', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'atomhouse-credentials-'))
  const old = process.env.ATOMHOUSE_CONFIG_DIR
  process.env.ATOMHOUSE_CONFIG_DIR = root
  try {
    const file = await saveToken(' secret-token \n', { account: 'me@example.com' })
    assert.equal(file, credentialPath('me@example.com'))
    assert.equal(await readToken({ account: 'me@example.com' }), 'secret-token')
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    await removeToken({ account: 'me@example.com' })
    assert.equal(await readToken({ account: 'me@example.com' }), '')
  } finally {
    if (old === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = old
    await rm(root, { recursive: true, force: true })
  }
})

test('agent targets resolve to their home skills directories', () => {
  const old = {}
  for (const key of ['ANTIGRAVITY_HOME', 'CODEX_HOME', 'DSH_HOME', 'CURSOR_HOME', 'WORKBUDDY_HOME']) {
    old[key] = process.env[key]
    process.env[key] = `/tmp/${key.toLowerCase()}`
  }
  try {
    assert.equal(resolveTarget({ target: 'antigravity' }).root, '/tmp/antigravity_home/skills')
    assert.equal(resolveTarget({ target: 'codex' }).root, '/tmp/codex_home/skills')
    assert.equal(resolveTarget({ target: 'dsh' }).root, '/tmp/dsh_home/skills')
    assert.equal(resolveTarget({ target: 'cursor' }).root, '/tmp/cursor_home/skills')
    assert.equal(resolveTarget({ target: 'workbuddy' }).root, '/tmp/workbuddy_home/skills')
  } finally {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test('antigravity resolves default global and project-local skills directories', () => {
  const old = process.env.ANTIGRAVITY_HOME
  delete process.env.ANTIGRAVITY_HOME
  try {
    assert.equal(
      resolveTarget({ target: 'antigravity' }).root,
      path.join(homedir(), '.gemini', 'config', 'skills'),
    )
    assert.equal(
      resolveTarget({ target: 'antigravity', project: true }).root,
      path.join(process.cwd(), '.agents', 'skills'),
    )
    assert.equal(resolveTarget({ target: 'codex', project: true }).root, path.resolve('.agents/skills'))
    assert.equal(resolveTarget({ target: 'cursor', project: true }).root, path.resolve('.cursor/skills'))
    assert.throws(() => resolveTarget({ target: 'workbuddy', project: true }), /--project/)
  } finally {
    if (old === undefined) delete process.env.ANTIGRAVITY_HOME
    else process.env.ANTIGRAVITY_HOME = old
  }
})

test('configRoot defaults to ~/.atomhouse_cfg when ATOMHOUSE_CONFIG_DIR is unset', () => {
  const old = process.env.ATOMHOUSE_CONFIG_DIR
  delete process.env.ATOMHOUSE_CONFIG_DIR
  try {
    const expected = path.join(homedir(), '.atomhouse_cfg')
    assert.equal(configRoot(), expected)
    assert.equal(cliConfigRoot(), expected)
  } finally {
    if (old === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = old
  }
})

test('credentialPath sanitizes leading dots so accounts cannot create hidden dotfiles', () => {
  for (const fn of [credentialPath, cliCredentialPath]) {
    assert.equal(path.basename(fn('..')), '__.token')
    assert.equal(path.basename(fn('.hidden')), '_hidden.token')
    assert.equal(path.basename(fn('me@example.com')), 'me@example.com.token')
  }
})
