import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { detectAgentClientName, parseSkillVersion, RESOURCE_HELP } from '../skill/scripts/atomhouse.mjs'

const exec = promisify(execFile)
const bin = fileURLToPath(new URL('../bin/atomhouse-skill.js', import.meta.url))
const script = 'scripts/atomhouse.mjs'

async function sandbox(t) {
  const home = await mkdtemp(path.join(tmpdir(), "Agent's home "))
  const cwd = path.join(home, 'my project')
  await mkdir(cwd)
  t.after(() => rm(home, { recursive: true, force: true }))
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, ATOMHOUSE_CONFIG_DIR: path.join(home, 'cfg') }
  const run = async (...args) => (await exec(process.execPath, args, { cwd, env, timeout: 15000 })).stdout
  const npm = (...args) => run(bin, ...args)
  return { home, cwd, env, run, npm }
}

test('five global layouts and four project layouts install executable scripts and keep scope', async t => {
  const { home, cwd, npm, run } = await sandbox(t)
  for (const [agent, name, global, project] of [
    ['codex', 'Codex', '.codex', '.agents'],
    ['cursor', 'Cursor', '.cursor', '.cursor'],
    ['claude', 'Claude Code', '.claude', '.claude'],
    ['workbuddy', 'WorkBuddy', '.workbuddy'],
    ['antigravity', 'Antigravity', '.gemini/config', '.agents'],
  ]) {
    const dir = path.join(home, global, 'skills/atomhouse')
    const result = await npm('add', '--target', agent, '--account', 'work')
    assert.ok(result.includes('--account work'))
    assert.ok(result.includes(name))
    const cli = path.join(dir, script)
    assert.equal(detectAgentClientName({ scriptPath: cli, env: {} }), name)
    assert.match(await run(cli, 'site', '--help'), /site upload/)
    if (project) {
      const root = path.join(cwd, project)
      await npm('add', '--target', agent, '--project')
      assert.match(await run(path.join(root, 'skills/atomhouse', script), 'sql', '--help'), /sql /)
      await rm(root, { recursive: true })
    }
  }
  for (const cmd of [...Object.keys(RESOURCE_HELP), 'capabilities', 'upgrade']) {
    assert.ok((await npm(cmd, '--help')).length > 0, cmd)
  }
})

test('add, list and reinstall reuse shared links and SkillHub folders without destroying metadata', async t => {
  const { home, npm } = await sandbox(t)
  const shared = path.join(home, '.agents/skills')
  await npm('add', '--target', 'codex', '--dir', shared)
  const codex = path.join(home, '.codex/skills')
  await mkdir(codex, { recursive: true })
  const linked = path.join(codex, 'atomhouse')
  await symlink(path.join(shared, 'atomhouse'), linked, 'junction')
  assert.match(await npm('list', '--target', 'codex'), /atomhouse/)
  await npm('add', '--target', 'codex', '--force')
  assert.ok((await readdir(codex, { withFileTypes: true }))[0].isSymbolicLink())

  const root = path.join(home, '.workbuddy/skills')
  const market = path.join(root, 'atomhouse__skillhub')
  await npm('add', '--target', 'workbuddy')
  await rename(path.join(root, 'atomhouse'), market)
  const meta = path.join(market, '_skillhub_meta.json')
  await writeFile(meta, JSON.stringify({ version: '0.1.0', owner: 'test' }))
  await assert.rejects(npm('add', '--target', 'workbuddy'), /already exists/)
  await npm('add', '--target', 'workbuddy', '--force')
  assert.deepEqual(await readdir(root), ['atomhouse__skillhub'])
  const version = parseSkillVersion(await readFile(path.join(market, 'SKILL.md'), 'utf8'))
  assert.deepEqual(JSON.parse(await readFile(meta)), { version, owner: 'test' })
  await mkdir(path.join(root, 'atomhouse'))
  await assert.rejects(npm('add', '--target', 'workbuddy', '--force'), /Multiple AtomHouse/)
  await assert.rejects(npm('doctor', '--target', 'workbuddy'), e => JSON.parse(e.stdout).status === 'duplicate_installation')
})

test('authorization survives separate shells, conflicting env, profile selection and preview', async t => {
  const { home, cwd, npm, env, run } = await sandbox(t)
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : {}
    requests.push({ url: req.url, auth: req.headers.authorization, version: req.headers['x-atomhouse-skill-version'], body })
    const data = {
      '/api/v1/auth/device': { device_code: 'private-code', user_code: 'TEST-1234', verification_uri_complete: base + '/app/#/device?code=TEST-1234' },
      '/api/v1/auth/device/token': { status: 'approved', access_token: 'work-token' },
      '/api/v1/auth/me': { user: { id: 1 } },
      '/healthz': {},
      '/api/v1/mcp': { result: { structuredContent: { rows: [[42]] } } },
      '/api/v1/skill.md': '---\nname: atomhouse\nmetadata:\n  version: 0.1.0\n---\n',
    }[req.url]
    res.setHeader('content-type', 'application/json')
    res.end(typeof data === 'string' ? data : JSON.stringify(data))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  env.ATOMHOUSE_TOKEN = 'other-token'
  env.ATOMHOUSE_BASE_URL = 'http://127.0.0.1:1'
  await npm('add', '--target', 'workbuddy')
  const cli = path.join(home, '.workbuddy/skills/atomhouse', script)
  const scope = ['--account', 'work']
  const sql = ['sql', 'SELECT count(*) FROM orders', '-w', 'retail', '-a', 'sales', ...scope]
  await assert.rejects(run(cli, ...sql, '--base-url', base), /connect --base-url .* --account work/)
  assert.equal(requests.length, 0)
  const start = await npm('connect', '--target', 'workbuddy', ...scope, '--base-url', base, '--json')
  assert.doesNotMatch(start, /private-code|other-token/)
  const approval = JSON.parse(start)
  assert.equal(approval.status, 'authorization_required')
  assert.equal(approval.verification_uri_complete, base + '/app/#/device?code=TEST-1234')
  assert.equal(requests[0].body.client_name, 'WorkBuddy')
  assert.equal(requests.length, 1)
  await assert.rejects(npm('claim', 'TEST-1234', '--base-url', base, '--account', 'wrong', '--json'), error => {
    const result = JSON.parse(error.stderr)
    return result.status === 'error' && result.action === 'claim' && /profile mismatch/.test(result.message)
  })
  assert.equal(requests.length, 1)
  const pending = await run(cli, 'doctor', ...scope).catch(e => JSON.parse(e.stdout))
  assert.equal(pending.status, 'approval_pending')
  assert.equal(requests.pop().url, '/healthz')
  const claimed = process.platform === 'win32'
    ? await run(cli, 'claim', approval.user_code, ...scope, '--base-url', base, '--json')
    : (await exec('/bin/sh', ['-c', approval.after_user_confirmation], { cwd, env })).stdout
  assert.deepEqual(JSON.parse(claimed), { status: 'connected', account: 'work', profile: 'work', authenticated: true, base_url: base })
  assert.equal(requests.length, 2)
  assert.equal(requests[1].body.user_code, 'TEST-1234')
  assert.deepEqual(JSON.parse(await npm(...sql)).rows, [[42]])
  assert.equal(requests[2].auth, 'Bearer work-token')
  assert.equal(requests[2].body.params.arguments.workspace, 'retail')
  assert.equal(requests[2].body.params.arguments.app, 'sales')
  const before = requests.length
  const upload = ['site', 'upload', 'index.html', '-s', 'portal', '-w', 'retail', '-a', 'sales', '--content', 'new', '--preview', ...scope]
  await assert.rejects(run(cli, ...upload), /requires --release/)
  await assert.rejects(run(cli, 'site', 'publish', ...scope, '--preview', '--release', 'r1'), /draft/)
  await assert.rejects(run(cli, ...sql, '--account', 'default'), /Conflicting/)
  assert.equal(requests.length, before)
  await run(cli, ...upload, '--release', 'r1')
  assert.equal(requests.at(-1).body.params.arguments.release, 'r1')
  const result = JSON.parse(await npm('doctor', '--target', 'workbuddy', ...scope))
  assert.equal(result.token_source, 'file')
  assert.equal(result.auth_ok, true)
  assert.equal(requests.at(-1).auth, 'Bearer work-token')
  const check = JSON.parse(await npm('upgrade', '--check', '--target', 'workbuddy', ...scope))
  assert.equal(check.latest, '0.1.0')
  assert.equal(check.server_older, true)
  assert.equal(check.installed, result.skill_version)
  for (const request of requests) {
    assert.equal(request.version, request.url === '/api/v1/mcp' ? result.skill_version : undefined, request.url)
  }
})

test('version blocks and proxy errors stop the operation without starting login or downloading a skill', async t => {
  const { home, env, npm, run } = await sandbox(t)
  await npm('add', '--target', 'codex')
  const cli = path.join(home, '.codex/skills/atomhouse', script)
  const version = parseSkillVersion(await readFile(path.resolve(cli, '../../SKILL.md'), 'utf8'))
  const credentials = path.join(env.ATOMHOUSE_CONFIG_DIR, 'credentials')
  await mkdir(credentials, { recursive: true })
  await writeFile(path.join(credentials, 'work.token'), 'saved-session')
  const requests = []
  let response
  const server = createServer((req, res) => {
    requests.push([req.url, req.headers['x-atomhouse-skill-version'], req.headers.authorization])
    res.writeHead(response.status, { 'content-type': 'application/json' })
    res.end(typeof response.body === 'string' ? response.body : JSON.stringify(response.body))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const scope = ['--base-url', 'http://127.0.0.1:' + server.address().port, '--account', 'work']
  const block = { code: 'SKILL_UPGRADE_REQUIRED', minimum: '1.2.3', command: 'untrusted', message: '401 invalid token' }
  const connect = () => run(cli, 'connect', '--json', ...scope)
  for (response of [
    { status: 426, body: block },
    { status: 200, body: { error: { code: -32001, message: block.message, data: block } } },
    { status: 200, body: { result: { structuredContent: block } } },
  ]) {
    await assert.rejects(connect(), e => {
      const data = JSON.parse(e.stderr)
      assert.equal(data.code, block.code)
      assert.equal(data.manual_only, true)
      assert.match(data.message, /1\.2\.3/)
      assert.doesNotMatch(e.stderr, /untrusted|invalid token/)
      return e.stdout === ''
    })
  }
  response = { status: 403, body: { error: { message: 'Unauthorized to view 401 records' } } }
  await assert.rejects(connect(), /MCP error \(403\)/)
  response = { status: 502, body: '<html>401 proxy problem</html>' }
  await assert.rejects(connect(), /MCP error \(502\)/)
  response = { status: 200, body: {} }
  await assert.rejects(connect(), /Missing MCP result/)
  response = { status: 426, body: { error: block } }
  await assert.rejects(run(cli, 'app', 'iot', 'get', '-a', 'sales', '-w', 'team', ...scope), /SKILL_UPGRADE_REQUIRED/)
  assert.deepEqual(requests, [
    ...Array(6).fill(['/api/v1/mcp', version, 'Bearer saved-session']),
    ['/api/v1/workspaces/team/apps/sales/iot/config', version, 'Bearer saved-session'],
  ])
  assert.equal(await readFile(path.join(credentials, 'work.token'), 'utf8'), 'saved-session')
})

test('Codex with CODEX_HOME still sees an existing shared installation and refuses forced downgrades', async t => {
  const { home, env, npm, run } = await sandbox(t)
  const shared = path.join(home, '.agents/skills')
  env.CODEX_HOME = path.join(home, '.codex')
  await npm('add', '--target', 'codex', '--dir', shared)
  assert.match(await npm('list', '--target', 'codex'), /atomhouse/)
  await assert.rejects(npm('add', '--target', 'codex'), /already exists/)
  const dir = path.join(shared, 'atomhouse')
  const file = path.join(dir, 'SKILL.md')
  const original = await readFile(file, 'utf8')
  const newer = original.replace(parseSkillVersion(original), '99.0.0')
  await writeFile(file, newer)
  await assert.rejects(npm('add', '--target', 'codex', '--force'), /--allow-downgrade/)
  assert.equal(await readFile(file, 'utf8'), newer)
  assert.match(await npm('add', '--target', 'codex', '--force', '--allow-downgrade'), /99\.0\.0/)
  assert.equal(await readFile(file, 'utf8'), original)
  assert.match(await run(path.join(dir, script), 'release', '--help'), /release preview/)
})

test('local context and review helpers preserve profile and scope without persisting a draft', async t => {
  const { home, cwd, env, npm, run } = await sandbox(t)
  const calls = []
  const drafts = [{ id: 'release-123', version: 2, status: 'draft' }]
  const sites = [{ slug: 'portal', enabled: true, url: 'https://example.test/site/team/portal/' }]
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const { name, arguments: args } = raw ? JSON.parse(raw).params : {}
    calls.push({ name, args, auth: req.headers.authorization })
    const data = {
      bootstrap: { account: { id: 'user1' }, total_apps: 1, detail: 'summary', next: 'Call bootstrap' },
      list_releases: { releases: drafts }, site_status: { sites },
      review_release: { blockers: [], draft_schema: {}, changes: { sites: {} } },
      query: { rows: [[42]] },
    }[name]
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ result: { structuredContent: data } }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  sites[0].url = base + '/site/team/portal/'
  await npm('add', '--target', 'codex')
  const cli = path.join(home, '.codex/skills/atomhouse', script)
  const missing = await run(cli, 'doctor', '--account', 'work', '--base-url', base).catch(e => e.stdout)
  assert.equal(JSON.parse(missing).status, 'login_required')
  assert.equal(JSON.parse(missing).next_action, 'connect')
  const init = ['context', 'init', '--account', 'work', '--base-url', base, '-w', 'team', '-a', 'sales', '-s', 'portal']
  await npm(...init)
  const saved = JSON.parse(await run(cli, 'context', 'show'))
  assert.equal(saved.profile, 'work')
  assert.equal(saved.app, 'sales')
  assert.deepEqual(await readdir(cwd), [])
  await mkdir(path.join(env.ATOMHOUSE_CONFIG_DIR, 'credentials'), { recursive: true })
  await writeFile(path.join(env.ATOMHOUSE_CONFIG_DIR, 'credentials/work.token'), 'profile-secret')
  env.ATOMHOUSE_TOKEN = 'wrong'
  const identity = JSON.parse(await npm('whoami'))
  assert.equal(identity.profile, 'work')
  assert.equal(identity.account.id, 'user1')
  assert.equal(identity.user.id, 'user1')
  assert.doesNotMatch(identity.next, /bootstrap/)
  await npm('sql', 'SELECT 42')
  assert.equal(calls.at(-1).auth, 'Bearer profile-secret')
  assert.deepEqual(calls.at(-1).args, { workspace: 'team', app: 'sales', sql: 'SELECT 42' })
  const before = calls.length
  await assert.rejects(npm('sql', 'SELECT 1', '--account', 'other'), /context/i)
  await assert.rejects(npm('sql', 'SELECT 1', '--base-url', 'https://unknown.example'), /context/i)
  await assert.rejects(npm('sql', 'SELECT 1', '-w', 'other'), /app/)
  await assert.rejects(npm('context', 'init', '--account', 'work', '-w', 'x', '-a', 'y', '--release', 'r1'), /draft|release/)
  assert.equal(calls.length, before)
  await npm('sql', 'SELECT 42', '-a', 'another')
  assert.equal(calls.at(-1).args.app, 'another')
  assert.equal(JSON.parse(await npm('release', 'current')).draft.id, 'release-123')
  const preview = JSON.parse(await npm('release', 'preview'))
  assert.equal(new URL(preview.preview_url).searchParams.get('__preview'), 'release-123')
  assert.equal(JSON.parse(await npm('release', 'diff', 'release-123')).release.version, 2)
  await assert.rejects(npm('release', 'preview', 'wrong-id'), /draft/i)
  await assert.rejects(npm('release', 'preview', '-s', 'missing'), /site/i)
  assert.ok(!calls.some(c => /create|promote|discard|upload/.test(c.name)))
  sites[0].url = 'https://separate.example/'
  const external = JSON.parse(await npm('release', 'preview', '--release', 'release-123'))
  assert.equal(external.preview_url, null)
  assert.equal(external.next_action, 'open_console_preview')
  await assert.rejects(npm('release', 'diff', 'release-123', '--release', 'different'), /Conflicting/)
  drafts.length = 0
  await assert.rejects(npm('release', 'preview'), /draft/i)
  assert.equal(JSON.parse(await npm('release', 'current')).draft, null)
  await npm('sql', 'SELECT 42', '--no-context', '--base-url', base, '-w', 'another', '-a', 'other')
  assert.equal(calls.at(-1).args.workspace, 'another')
  assert.equal(calls.at(-1).auth, 'Bearer wrong')
  await npm('context', 'clear')
  assert.equal(JSON.parse(await npm('context', 'show')).configured, false)
})
