import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { extractSkill, main, parseArgs, skillsDir, validateBaseUrl } from '../src/cli.js'
import { saveAccountBaseUrl, saveToken } from '../src/credentials.js'

test('parses the common flags', () => {
  const args = parseArgs(['add', '--base-url', 'https://atomhouse.example.com', '--project', '--force'])
  assert.equal(args.command, 'add')
  assert.equal(args.baseUrl, 'https://atomhouse.example.com')
  assert.equal(args.project, true)
  assert.equal(args.force, true)
})


test('extracts one skill folder and rejects traversal', () => {
  const files = {
    'atomhouse/SKILL.md': 'body',
    'atomhouse/reference/data.md': 'data',
  }
  assert.equal(extractSkill(files).name, 'atomhouse')
  assert.throws(() => extractSkill({ '../evil/SKILL.md': 'x' }), /unsafe/)
  assert.throws(() => extractSkill({ 'a/SKILL.md': 'x', 'b/SKILL.md': 'y' }), /exactly one/)
})

test('uses the project skills directory', () => {
  assert.equal(skillsDir({ project: true }), `${process.cwd()}/.claude/skills`)
})

test('validateBaseUrl rejects non-local http:// unless --allow-insecure-http is set', () => {
  assert.throws(() => validateBaseUrl('http://evil.example.com'), /plaintext http:\/\//)
  assert.equal(validateBaseUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080')
  assert.equal(validateBaseUrl('http://localhost:3000'), 'http://localhost:3000')
  assert.equal(
    validateBaseUrl('http://internal.example.com', { allowInsecureHttp: true }),
    'http://internal.example.com',
  )
  assert.equal(parseArgs(['doctor', '--allow-insecure-http']).allowInsecureHttp, true)
})

test('doctor refuses to send token to a different origin than saved login origin', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'atomhouse-doctor-origin-'))
  const oldCfg = process.env.ATOMHOUSE_CONFIG_DIR
  const oldTok = process.env.ATOMHOUSE_TOKEN
  const oldFetch = globalThis.fetch
  const oldExitCode = process.exitCode
  process.env.ATOMHOUSE_CONFIG_DIR = root
  delete process.env.ATOMHOUSE_TOKEN
  let authMeCalled = false
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/v1/auth/me')) authMeCalled = true
    return { ok: true, status: 200 }
  }
  try {
    await saveToken('secret-token', { account: 'default' })
    await saveAccountBaseUrl('default', 'https://atomhouse.cn')
    await main(['doctor', '--base-url', 'https://evil.example.com'])
    assert.equal(authMeCalled, false)
    assert.equal(process.exitCode, 1)
  } finally {
    process.exitCode = oldExitCode
    globalThis.fetch = oldFetch
    if (oldCfg === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = oldCfg
    if (oldTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = oldTok
    await rm(root, { recursive: true, force: true })
  }
})

test('parses --connect flag on add', () => {
  const args = parseArgs(['add', '--connect', '--base-url', 'https://atomhouse.cn'])
  assert.equal(args.command, 'add')
  assert.equal(args.connect, true)
  assert.equal(args.baseUrl, 'https://atomhouse.cn')
})
