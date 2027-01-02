// Explicit integration test. No existing instance, home directory or account is used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const serverPath = process.env.ATOMHOUSE_TEST_SERVER || path.resolve(root, '../pdata/target/debug/atomhouse')
const pkg = JSON.parse(await readFile(path.join(root, 'package.json')))

test('fresh server ZIP, real database and private website keep the reviewed draft isolated', { timeout: 90000 }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'AtomHouse server trial '))
  const env = { PATH: process.env.PATH, HOME: dir, USERPROFILE: dir, ATOMHOUSE_CONFIG_DIR: path.join(dir, 'cfg') }
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const bind = '127.0.0.1:' + socket.address().port
  const base = 'http://' + bind
  await new Promise(resolve => socket.close(resolve))
  const child = spawn(serverPath, ['serve', '--disable-integrator'], {
    cwd: dir, stdio: 'ignore', env: {
      ...env, ATOMHOUSE_PUBLIC_URL: base, ATOMHOUSE_BIND: bind, ATOMHOUSE_DATA_DIR: path.join(dir, 'db'),
      ATOMHOUSE_ENFORCE_PLANS: '0', ATOMHOUSE_ALLOW_REGISTRATION: '1', ATOMHOUSE_CAPTCHA: '0',
    },
  })
  const closed = new Promise(resolve => child.once('close', resolve))
  t.after(async () => {
    if (child.exitCode === null && child.pid) child.kill('SIGTERM')
    await closed
    await rm(dir, { recursive: true, force: true })
  })
  await once(child, 'spawn')
  let ready = false
  for (let i = 0; i < 120 && child.exitCode === null; i++) {
    if ((await fetch(base + '/healthz').catch(() => null))?.ok) { ready = true; break }
    await delay(100)
  }
  assert.ok(ready && child.exitCode === null, 'test server did not start')
  const run = async (...args) => (await exec(process.execPath, args, { cwd: dir, env, timeout: 15000 })).stdout
  await run(path.join(root, 'bin/atomhouse-skill.js'), 'add', '--target', 'codex', '--base-url', base)
  const cli = path.join(dir, '.codex/skills/atomhouse/scripts/atomhouse.mjs')
  const call = async (...args) => JSON.parse(await run(cli, ...args))
  const check = await call('upgrade', '--check')
  assert.equal(check.installed, pkg.version, 'rebuild the server after syncing its embedded skill')
  assert.equal(check.latest, pkg.version)
  const post = async (route, body, token) => {
    const resp = await fetch(base + '/api/v1/' + route, {
      method: 'POST', redirect: 'error', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    })
    assert.ok(resp.ok, route + ' returned ' + resp.status)
    return resp.json()
  }
  const { access_token: token } = await post('auth/register', {
    email: 'local@example.com', display_name: 'Test', password: 'Ab1!' + randomUUID(),
  })
  assert.ok(token)
  await post('workspaces', { slug: 'retail', name: 'Retail' }, token)
  // 0.14.0 treats any truthy skill_update as authorization to install.
  const legacy = await post('mcp', {
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'bootstrap', arguments: { skill_version: '0.14.0' } },
  }, token)
  const info = legacy.result.structuredContent
  assert.equal(info.skill_update, null)
  assert.equal(info.skill_update_notice.manual_only, true)
  assert.equal(info.skill_update_notice.latest, pkg.version)
  const saved = spawnSync(process.execPath, [cli, 'token', 'set', '--account', 'work'], { input: token, env, cwd: dir })
  assert.equal(saved.status, 0)
  const signedIn = await call('connect', '--account', 'work')
  assert.equal(signedIn.skill_update, null)
  assert.equal(signedIn.profile, 'work')
  assert.equal(signedIn.user.email, 'local@example.com')
  await call('app', 'create', 'Sales', '-w', 'retail', '--slug', 'sales', '--account', 'work', '--json', JSON.stringify({
    tables: [{ name: 'orders', columns: [{ name: 'amount', type: 'INTEGER', nullable: false }], primary_key: ['amount'] }],
  }))
  await call('context', 'init', '--account', 'work', '-w', 'retail', '-a', 'sales', '-s', 'portal')
  assert.equal((await call('doctor')).status, 'ready')
  await call('table', 'insert', 'orders', '--json', '[{"amount":120},{"amount":230},{"amount":50}]')
  await call('site', 'publish', '--slug', 'portal', '--title', 'Demo', '--index-file', 'index.html')
  const upload = ['site', 'upload', 'index.html', '--content']
  const { url } = await call(...upload, '<h1>Original</h1>')
  const { release } = await call('release', 'create', '--note', 'Only preview the title')
  const draft = ['--preview', '--release', release.id]
  const query = ['sql', 'SELECT count(*), sum(amount) FROM orders']
  assert.equal((await call('release', 'current')).draft.id, release.id)
  await assert.rejects(call(...upload, '<h1>Unscoped</h1>', '--preview'), /requires --release/)
  await call(...upload, '<h1>Preview</h1>', ...draft)
  await call('table', 'insert', 'orders', '--json', '[{"amount":999}]', ...draft)
  assert.deepEqual((await call(...query)).rows[0].map(Number), [3, 400])
  assert.deepEqual((await call(...query, ...draft)).rows[0].map(Number), [1, 999])
  const diff = await call('release', 'diff', release.id)
  assert.deepEqual(diff.changes.sites.modified, ['portal/index.html'])
  const { preview_url: preview } = await call('release', 'preview', release.id)
  assert.equal(new URL(preview).searchParams.get('__preview'), release.id)
  const get = (link, cookie) => {
    assert.equal(new URL(link).origin, base)
    return fetch(link, { redirect: 'manual', headers: { authorization: 'Bearer ' + token, ...(cookie ? { cookie } : {}) } })
  }
  const first = await get(preview)
  assert.equal(first.status, 303)
  const cookie = first.headers.get('set-cookie').split(';')[0]
  const next = new URL(first.headers.get('location'), base)
  assert.match(await (await get(next, cookie)).text(), /<h1>Preview<\/h1>/)
  assert.match(await (await get(url)).text(), /<h1>Original<\/h1>/)
  await call('context', 'clear')
})
