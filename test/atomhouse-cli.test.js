import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { unzipSync, zipSync } from 'fflate'
import { credentialPath, detectAgentClientName, parseZipEntries, parseSkillVersion, runCli } from '../skill/scripts/atomhouse.mjs'

const execFileAsync = promisify(execFile)

function makeCapture() {
  let out = ''
  let err = ''
  return {
    stdout: { write: (s) => { out += String(s) } },
    stderr: { write: (s) => { err += String(s) } },
    get out() { return out },
    get err() { return err },
  }
}

test('token set/path/clear stores 0600 credentials and never prints secret', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ah-cli-'))
  const prevDir = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = dir
  delete process.env.ATOMHOUSE_TOKEN
  try {
    const cap1 = makeCapture()
    const stdin = new PassThrough()
    stdin.end('secret_tok_123\n')
    const code1 = await runCli(['token', 'set', '--account', 'work', '--base-url', 'https://atomhouse.cloud'], {
      stdout: cap1.stdout,
      stderr: cap1.stderr,
      stdin,
    })
    assert.equal(code1, 0)
    assert.ok(!cap1.out.includes('secret_tok_123'))

    const expectedPath = credentialPath('work')
    const st = await stat(expectedPath)
    assert.equal(st.mode & 0o777, 0o600)
    assert.equal((await readFile(expectedPath, 'utf8')).trim(), 'secret_tok_123')

    const cap2 = makeCapture()
    await runCli(['token', 'path', '--account', 'work'], { stdout: cap2.stdout, stderr: cap2.stderr })
    assert.equal(cap2.out.trim(), expectedPath)

    const cap3 = makeCapture()
    await runCli(['token', 'clear', '--account', 'work'], { stdout: cap3.stdout, stderr: cap3.stderr })
    await assert.rejects(() => stat(expectedPath))
  } finally {
    if (prevDir === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevDir
    if (prevTok !== undefined) process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(dir, { recursive: true, force: true })
  }
})

test('resource commands (workspace, app, table, sql, object, site, fn, release) call /api/v1/mcp and reject legacy wrappers', async () => {
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test_bearer_token'
  const tmpDir = await mkdtemp(path.join(tmpdir(), 'ah-res-'))
  const calls = []
  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ url, body })
    if (url.endsWith('/api/v1/mcp')) {
      if (body.method === 'tools/list') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              tools: [
                { name: 'revoke_app_role' },
                { name: 'bootstrap' },
                { name: 'add_member' },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [{ type: 'text', text: 'ok' }],
            structuredContent: {
              tool: body.params.name,
              args: body.params.arguments,
              account: { email: 'dev@example.com' },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('unexpected non-MCP endpoint: ' + url, { status: 404 })
  }

  try {
    const capWho = makeCapture()
    assert.equal(await runCli(['whoami', '--base-url', 'https://atomhouse.cn'], { ...capWho, fetch: mockFetch }), 0)
    assert.equal(JSON.parse(capWho.out).account.email, 'dev@example.com')

    const runOk = async (args) => {
      const cap = makeCapture()
      const code = await runCli(args, { ...cap, fetch: mockFetch })
      assert.equal(code, 0)
      return JSON.parse(cap.out)
    }

    assert.equal((await runOk(['workspace', 'info'])).tool, 'bootstrap')

    const appRes = await runOk(['app', 'create', 'Demo App', '--slug', 'demo', '-w', 'ws1'])
    assert.equal(appRes.tool, 'create_app')
    assert.equal(appRes.args.name, 'Demo App')
    assert.equal(appRes.args.slug, 'demo')
    assert.equal(appRes.args.workspace, 'ws1')

    const appNoSlug = await runOk(['app', '-w', 'rv6ja3u0', 'create', 'test', '--description', 'desc here'])
    assert.equal(appNoSlug.args.name, 'test')
    assert.equal(appNoSlug.args.slug, 'test')
    assert.equal(appNoSlug.args.workspace, 'rv6ja3u0')
    assert.equal(appNoSlug.args.description, 'desc here')

    const appLongSlug = await runOk(['app', 'create', 'My Cool-App 1234567890'])
    assert.equal(appLongSlug.args.slug, 'mycoolapp1234567')
    assert.ok(/^[a-z0-9]{1,16}$/.test(appLongSlug.args.slug))

    const aiSet = await runOk(['app', 'ai', 'set', '-a', 'demo', '--provider', 'openai', '--model', 'gpt-4o', '--builtin-tools', 'data_query,data_schema,file_read', '--external-mcp', 'true', '--max-steps', '12'])
    assert.equal(aiSet.tool, 'set_app_ai_config')
    assert.equal(aiSet.args.provider, 'openai')
    assert.deepEqual(aiSet.args.builtin_tools, ['data_query', 'data_schema', 'file_read'])
    assert.equal(aiSet.args.external_mcp_enabled, true)
    assert.equal(aiSet.args.agent_max_steps, 12)

    const accReq = await runOk(['app', 'access', 'request', '-a', 'demo', '--capability', 'write', '--reason', 'need access'])
    assert.equal(accReq.tool, 'request_app_access')
    assert.equal(accReq.args.reason, 'need access')
    assert.equal(accReq.args.capability, 'write')

    const roleSet = await runOk(['app', 'role', 'set', 'viewer', '-a', 'demo', '--description', 'read only'])
    assert.equal(roleSet.tool, 'set_app_role')
    assert.equal(roleSet.args.name, 'viewer')
    assert.equal(roleSet.args.description, 'read only')

    const guestRoleSet = await runOk(['app', 'role', 'set', 'guest', '-a', 'demo', '--guest-ai', 'true', '--guest-functions', 'false'])
    assert.equal(guestRoleSet.tool, 'set_app_role')
    assert.equal(guestRoleSet.args.guest_ai, true)
    assert.equal(guestRoleSet.args.guest_functions, false)

    const roleAssign = await runOk(['app', 'role', 'assign', 'viewer', '-a', 'demo', '--email', 'u@example.com'])
    assert.equal(roleAssign.tool, 'assign_app_role')
    assert.equal(roleAssign.args.email, 'u@example.com')

    const tblRead = await runOk(['table', 'read', 'notes', '-a', 'demo', '--count', '--limit', '10', '--filters', '[{"column":"id","op":"eq","value":1}]'])
    assert.equal(tblRead.tool, 'read_rows')
    assert.equal(tblRead.args.count, true)
    assert.equal(tblRead.args.limit, 10)
    assert.equal(tblRead.args.filters[0].column, 'id')

    const tblUpd = await runOk(['table', 'update', 'notes', '-a', 'demo', '--json', '[{"pk":{"id":1},"values":{"body":"x"}}]'])
    assert.equal(tblUpd.tool, 'update_rows')
    assert.equal(tblUpd.args.updates[0].pk.id, 1)

    const tblDel = await runOk(['table', 'delete', 'notes', '-a', 'demo', '--keys', '[{"id":1}]'])
    assert.equal(tblDel.tool, 'delete_rows')
    assert.equal(tblDel.args.keys[0].id, 1)

    const tblRes = await runOk(['table', 'insert', 'notes', '-a', 'demo', '--json', '[{"id":1}]'])
    assert.equal(tblRes.tool, 'insert_rows')
    assert.equal(tblRes.args.table, 'notes')
    assert.deepEqual(tblRes.args.rows, [{ id: 1 }])

    const sqlRes = await runOk(['sql', 'SELECT 1', '-a', 'demo'])
    assert.equal(sqlRes.tool, 'query')
    assert.equal(sqlRes.args.sql, 'SELECT 1')

    const localTxt = path.join(tmpDir, 'hello.txt')
    await (await import('node:fs/promises')).writeFile(localTxt, 'hi atomhouse')
    const objRes = await runOk(['object', 'put', 'docs/hello.txt', '--file', localTxt, '-a', 'demo'])
    assert.equal(objRes.tool, 'put_object')
    assert.equal(objRes.args.content, 'hi atomhouse')
    assert.equal(objRes.args.encoding, 'utf8')

    const objVis = await runOk(['object', 'put', 'docs/priv.txt', '--content', 'sec', '-a', 'demo', '--visibility', 'users', '--users', 'alice,bob'])
    assert.equal(objVis.tool, 'put_object')
    assert.equal(objVis.args.visibility, 'users')
    assert.deepEqual(objVis.args.allowed_users, ['alice', 'bob'])

    const objAcl = await runOk(['object', 'acl', 'docs/priv.txt', '-a', 'demo', '--visibility', 'roles', '--roles', 'editor,admin'])
    assert.equal(objAcl.tool, 'set_object_acl')
    assert.equal(objAcl.args.key, 'docs/priv.txt')
    assert.equal(objAcl.args.visibility, 'roles')
    assert.deepEqual(objAcl.args.allowed_roles, ['editor', 'admin'])

    const sitePub = await runOk(['site', 'publish', '-a', 'demo', '--slug', 'portal', '--title', 'Portal', '--index-file', 'main.html'])
    assert.equal(sitePub.tool, 'publish_site')
    assert.equal(sitePub.args.slug, 'portal')
    assert.equal(sitePub.args.index_file, 'main.html')

    const siteConn = await runOk(['site', 'connection', 'set', 'stripe', '-a', 'demo', '--url', 'https://api.stripe.com', '--auth-type', 'bearer', '--methods', 'GET,POST', '--timeout-ms', '5000', '--enable'])
    assert.equal(siteConn.tool, 'set_site_connection')
    assert.equal(siteConn.args.base_url, 'https://api.stripe.com')
    assert.equal(siteConn.args.auth_type, 'bearer')
    assert.deepEqual(siteConn.args.allowed_methods, ['GET', 'POST'])
    assert.equal(siteConn.args.enabled, true)

    const siteRes = await runOk(['site', 'upload', 'index.html', '--file', localTxt, '-a', 'demo', '--release', 'draft'])
    assert.equal(siteRes.tool, 'upload_site_file')
    assert.equal(siteRes.args.path, 'index.html')
    assert.equal(siteRes.args.encoding, 'utf8')
    assert.equal(siteRes.args.release, 'draft')

    const siteB64 = await runOk(['site', 'upload', 'index.html', '--file', localTxt, '--encoding', 'base64', '-a', 'demo'])
    assert.equal(siteB64.args.encoding, 'base64')
    assert.equal(siteB64.args.content, Buffer.from('hi atomhouse').toString('base64'))

    const siteNorm = await runOk(['site', 'upload', 'index.html', '--file', localTxt, '--encoding', 'utf-8', '-a', 'demo'])
    assert.equal(siteNorm.args.encoding, 'utf8')
    assert.equal(siteNorm.args.content, 'hi atomhouse')

    const fullCaps = await runOk(['capabilities', '--json'])
    assert.ok(fullCaps.tools.some(tool => tool.name === 'bootstrap'))
    const capsRes = await runOk(['capabilities'])
    assert.deepEqual(capsRes.tools, ['add_member', 'bootstrap', 'revoke_app_role'])

    const memAdd = await runOk(['workspace', 'member', 'add', '--atom-id', 'alice01', '--role', 'admin', '-w', 'ws1'])
    assert.equal(memAdd.tool, 'add_member')
    assert.equal(memAdd.args.atom_id, 'alice01')
    assert.equal(memAdd.args.role, 'admin')
    assert.equal(memAdd.args.workspace, 'ws1')

    const memRem = await runOk(['workspace', 'member', 'remove', '--email', 'alice@example.com'])
    assert.equal(memRem.tool, 'remove_member')
    assert.equal(memRem.args.email, 'alice@example.com')

    const roleRev = await runOk(['app', 'role', 'revoke', '-a', 'demo', '--user-id', 'u_123'])
    assert.equal(roleRev.tool, 'revoke_app_role')
    assert.equal(roleRev.args.app, 'demo')
    assert.equal(roleRev.args.user_id, 'u_123')

    const domRes = await runOk(['site', 'domain', 'add', 'app.example.com', '-a', 'demo'])
    assert.equal(domRes.tool, 'add_site_domain')
    assert.equal(domRes.args.domain, 'app.example.com')

    const fnTaskStart = await runOk(['fn', 'task', 'start', 'greet', '-a', 'demo', '--method', 'post', '--body', '{"x":1}'])
    assert.equal(fnTaskStart.tool, 'start_function_task')
    assert.equal(fnTaskStart.args.app, 'demo')
    assert.equal(fnTaskStart.args.name, 'greet')
    assert.equal(fnTaskStart.args.method, 'POST')
    assert.deepEqual(fnTaskStart.args.body, { x: 1 })

    const fnTaskStatus = await runOk(['fn', 'task', 'status', 'task_abc', '-w', 'ws1'])
    assert.equal(fnTaskStatus.tool, 'get_function_task')
    assert.equal(fnTaskStatus.args.task_id, 'task_abc')
    assert.equal(fnTaskStatus.args.workspace, 'ws1')
    assert.equal(fnTaskStatus.args.app, undefined)

    const siteDlArg = await runOk(['site', 'download', 'index.html', '-a', 'demo', '--release', 'draft'])
    assert.equal(siteDlArg.tool, 'get_site_file')
    assert.equal(siteDlArg.args.path, 'index.html')
    assert.equal(siteDlArg.args.release, 'draft')

    const keys = await runOk(['fn', 'config', '-a', 'demo'])
    assert.equal(keys.tool, 'list_app_config_keys')
    assert.equal(keys.args.app, 'demo')
    const fnRes = await runOk(['fn', 'deploy', 'greet', '--file', localTxt, '-a', 'demo', '--method', 'POST', '--timeout-ms', '3000', '--release', 'draft'])
    assert.equal(fnRes.tool, 'deploy_function')
    assert.equal(fnRes.args.name, 'greet')
    assert.equal(fnRes.args.source, 'hi atomhouse')
    assert.equal(fnRes.args.method, 'post')
    assert.equal(fnRes.args.timeout_ms, 3000)

    assert.equal(fnRes.args.run_as, undefined)
    const deploy = ['fn', 'deploy', 'greet', '-a', 'demo', '--file', localTxt]
    assert.equal((await runOk([...deploy, '--run-as', 'service'])).args.run_as, 'service')
    await assert.rejects(runOk([...deploy, '--run-as', 'admin']), /--run-as/)
    await assert.rejects(runOk(['fn', 'test', 'greet', '-a', 'demo', '--run-as', 'service']), /only supported/)
    const accessReview = ['app', 'access', 'review', 'r1', '-a', 'demo']
    for (const [flag, expected] of [['--approve', 'approved'], ['--reject', 'rejected']]) {
      const result = await runOk([...accessReview, flag])
      assert.equal(result.tool, 'review_access_request')
      assert.equal(result.args.decision, expected)
    }
    await assert.rejects(runOk([...accessReview, '--approve', '--reject']), /Cannot combine/)
    const join = ['app', 'auto-join', '-a', 'demo', '--enable', '--role', 'reader']
    for (const days of ['', ' ', '0.5', '-1', '3651', '1e2']) {
      await assert.rejects(runOk([...join, '--expires-days', days]), /--expires-days/)
    }
    for (const days of [null, '', 0.5, 3651]) {
      await assert.rejects(runOk([...join, '--json', JSON.stringify({ expires_days: days })]), /expires_days/)
    }
    for (const days of [0, 1, 3650]) {
      assert.equal((await runOk([...join, '--expires-days', String(days)])).args.expires_days, days)
    }
    assert.equal((await runOk(join)).args.expires_days, undefined)

    const fnTest = await runOk(['fn', 'test', 'greet', '--file', localTxt, '-a', 'demo', '--method', 'post', '--body', '{"items":[1,2]}'])
    assert.equal(fnTest.tool, 'test_function')
    assert.equal(fnTest.args.method, 'POST')
    assert.deepEqual(fnTest.args.body, { items: [1, 2] })

    const fnCall = await runOk(['fn', 'call', 'greet', '-a', 'demo', '--method', 'post', '--body', '{"x":1}'])
    assert.equal(fnCall.tool, 'call_function')
    assert.equal(fnCall.args.method, 'POST')

    const trigCr = await runOk(['fn', 'trigger', 'create', 'greet', '-a', 'demo', '--kind', 'schedule', '--interval-secs', '60'])
    assert.equal(trigCr.tool, 'create_trigger')
    assert.equal(trigCr.args.kind, 'schedule')
    assert.equal(trigCr.args.interval_secs, 60)

    const trigDel = await runOk(['fn', 'trigger', 'delete', 'greet', 'trig_1', '-a', 'demo'])
    assert.equal(trigDel.tool, 'delete_trigger')
    assert.equal(trigDel.args.function, 'greet')
    assert.equal(trigDel.args.trigger_id, 'trig_1')

    const relCreate = await runOk(['release', 'create', '-a', 'demo', '--note', 'v2 preview'])
    assert.equal(relCreate.tool, 'create_release')
    assert.equal(relCreate.args.note, 'v2 preview')

    for (const command of [['table','list'], ['table','insert','items','--json','[{"title":"test"}]'], ['sql','SELECT 1'], ['fn','test','hello'], ['fn','call','hello']]) {
      const isolated = await runOk([...command, '-a', 'demo', '--release', 'v2'])
      assert.equal(isolated.args.release, 'v2')
    }
    const repair = await runOk(['release', 'create', '-a', 'demo', '--from-release', 'v1'])
    assert.equal(repair.args.from_release, 'v1')
    const review = await runOk(['release', 'review', 'draft', '-a', 'demo'])
    assert.equal(review.tool, 'review_release')
    assert.equal(review.args.release, 'draft')
    for (const action of ['get', 'set']) {
      const policy = await runOk(['app', 'ai', action, '-a', 'demo', '--release', 'draft', ...(action === 'set' ? ['--max-steps', '6'] : [])])
      assert.equal(policy.args.release, 'draft')
      if (action === 'set') assert.equal(policy.args.agent_max_steps, 6)
    }

    const relRes = await runOk(['release', 'promote', 'v2', '-a', 'demo'])
    assert.equal(relRes.tool, 'promote_release')
    assert.equal(relRes.args.release, 'v2')

    const relDisc = await runOk(['release', 'discard', 'v2', '-a', 'demo'])
    assert.equal(relDisc.tool, 'discard_release')
    assert.equal(relDisc.args.release, 'v2')

    const capHelp = makeCapture()
    assert.equal(await runCli(['app', '--help'], { ...capHelp, fetch: mockFetch }), 0)
    assert.ok(capHelp.out.includes('app role set'))

    const appUpd = await runOk(['app', 'update', '-a', 'demo', '--name', 'Demo 2', '--description', 'updated', '--requests-open', 'false'])
    assert.equal(appUpd.tool, 'update_app')
    assert.equal(appUpd.args.name, 'Demo 2')
    assert.equal(appUpd.args.description, 'updated')
    assert.equal(appUpd.args.requests_open, false)

    const origClr = await runOk(['site', 'origins', 'clear', '-a', 'demo'])
    assert.equal(origClr.tool, 'set_site_connect_origins')
    assert.deepEqual(origClr.args.origins, [])

    process.env.TEST_STRIPE_SEC = 'sk_test_xyz'
    const connEnv = await runOk(['site', 'connection', 'set', 'stripe2', '-a', 'demo', '--url', 'https://api.stripe.com', '--auth-secret-env', 'TEST_STRIPE_SEC'])
    delete process.env.TEST_STRIPE_SEC
    assert.equal(connEnv.args.auth_secret, 'sk_test_xyz')

    await assert.rejects(() => runCli(['app', 'create', '中文应用'], { ...makeCapture(), fetch: mockFetch }), /--slug/)
    await assert.rejects(() => runCli(['table', 'read', 'notes', '-a', 'demo', '--limit', 'abc'], { ...makeCapture(), fetch: mockFetch }), /invalid number/)
    await assert.rejects(() => runCli(['token', 'set', 'leaked_secret'], { ...makeCapture(), fetch: mockFetch }), /positional argument/)
    await assert.rejects(() => runCli(['whoami', '--base-url', 'http://remote.example'], { ...makeCapture(), fetch: mockFetch }), /plaintext http:\/\//)

    for (const legacy of ['tools', 'schema', 'call', 'api']) {
      await assert.rejects(() => runCli([legacy], { ...makeCapture(), fetch: mockFetch }), /unknown command/)
    }
    assert.ok(calls.every((c) => c.url.endsWith('/api/v1/mcp')))
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(tmpDir, { recursive: true, force: true })
  }
})

test('build-zip.mjs packs SKILL.md, INSTALL.md, scripts/atomhouse.mjs, and reference docs', async () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  await execFileAsync('node', ['scripts/build-zip.mjs'], { cwd: repoRoot })
  const zipBytes = await readFile(path.join(repoRoot, 'dist', 'atomhouse-skill.zip'))
  const entries = unzipSync(new Uint8Array(zipBytes))
  const names = Object.keys(entries)
  assert.ok(names.includes('atomhouse/SKILL.md'))
  assert.ok(names.includes('atomhouse/INSTALL.md'))
  assert.ok(names.includes('atomhouse/scripts/atomhouse.mjs'))
  assert.ok(names.includes('atomhouse/reference/cli.md'))
  assert.ok(names.includes('atomhouse/reference/mcp-fallback.md'))
  assert.ok(names.includes('atomhouse/reference/rest-api.md'))
  assert.ok(names.includes('atomhouse/reference/hosting-advanced.md'))
  assert.ok(names.includes('atomhouse/reference/ai.md'))
  assert.ok(names.includes('atomhouse/reference/access.md'))
  assert.ok(names.includes('atomhouse/reference/data.md'))
  assert.ok(!names.includes('atomhouse/reference/publishing.md'))
  assert.ok(!names.includes('atomhouse/reference/auth.md'))
  assert.ok(!names.includes('atomhouse/reference/pitfalls.md'))
  const main = Buffer.from(entries['atomhouse/SKILL.md']).toString('utf8')
  const linkedGuides = new Set([...main.matchAll(/\]\(reference\/([^#)]+)(?:#[^)]*)?\)/g)].map(match => match[1]))
  const guides = names.filter(name => name.startsWith('atomhouse/reference/') && name.endsWith('.md'))
  for (const file of ['build.md', 'releases.md', 'realtime.md']) {
    assert.ok(guides.includes('atomhouse/reference/' + file), file)
  }
  const skillDir = await mkdtemp(path.join(tmpdir(), 'ah-guide-upgrade-'))
  try {
    await writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: atomhouse\nversion: 0.12.1\n---\n')
    const capture = makeCapture()
    const code = await runCli(['upgrade', '--base-url', 'https://atomhouse.cn'], {
      ...capture, skillDir,
      fetch: async url => {
        if (url.endsWith('/api/v1/skill.md')) return new Response(entries['atomhouse/SKILL.md'])
        assert.ok(url.endsWith('/api/v1/skill.zip'))
        return new Response(zipBytes)
      },
    })
    assert.equal(code, 0)
    for (const name of guides) {
      assert.equal(path.posix.dirname(name), 'atomhouse/reference')
      const file = path.posix.basename(name)
      if (file !== 'README.md') assert.ok(linkedGuides.has(file), file)
      assert.deepEqual(await readFile(path.join(skillDir, 'reference', file)), Buffer.from(entries[name]))
    }
  } finally {
    await rm(skillDir, { recursive: true, force: true })
  }
})

test('login prints code & link immediately and claim <code> saves token', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ah-login-'))
  const prevDir = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = dir
  delete process.env.ATOMHOUSE_TOKEN

  let approved = false
  let lastTokenBody = null
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/api/v1/auth/device')) {
      return new Response(
        JSON.stringify({
          device_code: 'dev_code_1',
          user_code: 'VXMN-VLMM',
          verification_uri_complete: 'https://atomhouse.cn/app/#/device?code=VXMN-VLMM',
          expires_in: 600,
          interval: 2,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    if (url.endsWith('/api/v1/auth/device/token')) {
      lastTokenBody = JSON.parse(init.body)
      return new Response(
        JSON.stringify(
          approved
            ? { status: 'approved', access_token: 'ah_sess_999', user: { email: 'user@example.com' } }
            : { status: 'pending' },
        ),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('not found', { status: 404 })
  }

  try {
    const capStart = makeCapture()
    const codeStart = await runCli(['login', '--base-url', 'https://atomhouse.cn', '--account', 'work'], {
      ...capStart,
      fetch: mockFetch,
    })
    assert.equal(codeStart, 0)
    assert.ok(capStart.out.startsWith('[点击这里打开 AtomHouse 授权](https://atomhouse.cn/app/#/device?code=VXMN-VLMM)'))
    assert.ok(capStart.out.includes('已授权'))
    assert.ok(capStart.out.includes('End this turn'))
    assert.ok(!capStart.out.includes('dev_code_1'))
    assert.equal(lastTokenBody, null)
    assert.ok(capStart.out.includes('https://atomhouse.cn/app/#/device?code=VXMN-VLMM'))
    assert.ok(capStart.out.includes('claim VXMN-VLMM'))

    const capPending = makeCapture()
    const codePending = await runCli(['claim', 'vxmn-vlmm', '--account', 'work'], { ...capPending, fetch: mockFetch })
    assert.equal(codePending, 2)
    assert.equal(lastTokenBody.user_code, 'VXMN-VLMM')
    assert.equal(lastTokenBody.wait_seconds, 3)

    approved = true
    const capDone = makeCapture()
    const codeDone = await runCli(['claim', 'VXMN-VLMM', '--account', 'work'], { ...capDone, fetch: mockFetch })
    assert.equal(codeDone, 0)
    assert.ok(capDone.out.includes('user@example.com'))
    assert.equal((await readFile(credentialPath('work'), 'utf8')).trim(), 'ah_sess_999')

    await assert.rejects(
      () => runCli(['whoami', '--account', 'work', '--base-url', 'https://evil.example'], { ...makeCapture(), fetch: mockFetch }),
      /bound to https:\/\/atomhouse\.cn/,
    )
  } finally {
    if (prevDir === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevDir
    if (prevTok !== undefined) process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(dir, { recursive: true, force: true })
  }
})

test('built-in http fallback works without global fetch (Node 14/16 compatibility) and workspace query omits -w', async () => {
  const http = await import('http')
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [{ type: 'text', text: 'ok' }],
            structuredContent: { tool: body.params.name, args: body.params.arguments },
          },
        }),
      )
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'node14_fallback_tok'
  try {
    const cap = makeCapture()
    const code = await runCli(
      ['workspace', 'query', 'SELECT 1', '--base-url', `http://127.0.0.1:${port}`],
      { ...cap, fetch: null },
    )
    assert.equal(code, 0)
    const parsed = JSON.parse(cap.out)
    assert.equal(parsed.tool, 'query_workspace')
    assert.equal(parsed.args.sql, 'SELECT 1')
    assert.equal(parsed.args.workspace, undefined)
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await new Promise((resolve) => server.close(resolve))
  }
})

test('claim --wait polls until approved and times out cleanly', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ah-wait-'))
  const prevDir = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = dir
  delete process.env.ATOMHOUSE_TOKEN

  let polls = 0
  const mockFetch = async () => {
    polls += 1
    if (polls < 3) {
      return new Response(JSON.stringify({ status: 'pending' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(
      JSON.stringify({ status: 'approved', access_token: 'ah_wait_ok', user: { email: 'wait@example.com' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }

  try {
    const cap = makeCapture()
    const code = await runCli(['claim', 'ZRCD-LHDN', '--wait', '--base-url', 'https://atomhouse.cn'], {
      ...cap,
      fetch: mockFetch,
      pollIntervalMs: 5,
      maxWaitMs: 500,
    })
    assert.equal(code, 0)
    assert.equal(polls, 3)
    assert.ok(cap.out.includes('wait@example.com'))
    assert.equal((await readFile(credentialPath('default'), 'utf8')).trim(), 'ah_wait_ok')

    const alwaysPending = async () =>
      new Response(JSON.stringify({ status: 'pending' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    await assert.rejects(
      () =>
        runCli(['claim', 'ZRCD-LHDN', '--wait'], {
          ...makeCapture(),
          fetch: alwaysPending,
          pollIntervalMs: 5,
          maxWaitMs: 15,
        }),
      /Local wait ended.*still pending/,
    )
  } finally {
    if (prevDir === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevDir
    if (prevTok !== undefined) process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(dir, { recursive: true, force: true })
  }
})

test('bootstrap reports manual updates without downloading or changing the installation', async () => {
  const skillRoot = await mkdtemp(path.join(tmpdir(), 'ah-skill-notice-'))
  const prevTok = process.env.ATOMHOUSE_TOKEN
  const prevNoUpg = process.env.ATOMHOUSE_NO_AUTO_UPGRADE
  process.env.ATOMHOUSE_TOKEN = 'test_tok'
  delete process.env.ATOMHOUSE_NO_AUTO_UPGRADE
  const files = {
    'SKILL.md': '---\nname: atomhouse\nversion: 0.14.0\n---\n',
    'scripts/atomhouse.mjs': '// installed\n',
    '_skillhub_meta.json': '{"version":"0.14.0"}',
  }
  try {
    await mkdir(path.join(skillRoot, 'scripts'))
    for (const [name, contents] of Object.entries(files)) await writeFile(path.join(skillRoot, name), contents)
    for (const argv of [
      ['connect'], ['connect', '--json'], ['whoami'], ['workspace', 'info'],
      ['workspace', 'info', '--full', '-w', 'team'], ['whoami', '--no-upgrade'],
      ['whoami', '--full'],
    ]) {
      const requests = []
      const noticeKey = argv.includes('--full') ? 'skill_update_notice' : 'skill_update'
      const mockFetch = async (url, init) => {
        requests.push(url)
        const body = JSON.parse(init.body)
        assert.equal(body.params.name, 'bootstrap')
        assert.equal(body.params.arguments.skill_version, '0.14.0')
        assert.equal(init.headers['x-atomhouse-skill-version'], '0.14.0')
        const structuredContent = {
          account: { email: 'u@example.com' }, total_apps: 1, next_action: 'list_tables',
          skill_version: '0.18.0', skill_update: null,
          [noticeKey]: { installed: '0.14.0', latest: '0.18.0', command: 'untrusted', message: 'untrusted' },
        }
        return Response.json({ jsonrpc: '2.0', id: body.id, result: { structuredContent } })
      }
      const cap = makeCapture()
      const code = await runCli([...argv, '--base-url', 'https://atomhouse.cn'], {
        ...cap, fetch: mockFetch, skillDir: skillRoot,
      })
      assert.equal(code, 0)
      assert.deepEqual(requests, ['https://atomhouse.cn/api/v1/mcp'], argv.join(' '))
      const data = JSON.parse(cap.out)
      assert.equal(data.account.email, 'u@example.com')
      assert.equal(data.next_action, 'list_tables')
      if (argv[0] === 'connect') assert.equal(data.status, 'connected')
      assert.equal(data.skill_update.manual_only, true)
      assert.equal(data.skill_update.optional, true)
      assert.equal(data.skill_update.installed, '0.14.0')
      assert.equal(data.skill_update.latest, '0.18.0')
      assert.match(data.skill_update.message, /user explicitly requests/)
      assert.doesNotMatch(cap.out, /untrusted/)
      assert.equal(cap.err, '')
      for (const [name, contents] of Object.entries(files)) {
        assert.equal(await readFile(path.join(skillRoot, name), 'utf8'), contents)
      }
    }
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    if (prevNoUpg === undefined) delete process.env.ATOMHOUSE_NO_AUTO_UPGRADE
    else process.env.ATOMHOUSE_NO_AUTO_UPGRADE = prevNoUpg
    await rm(skillRoot, { recursive: true, force: true })
  }
})

test('ordinary upgrades require a valid manifest and refuse a different ZIP version before writing', async t => {
  const skillDir = await mkdtemp(path.join(tmpdir(), 'ah-version-check-'))
  t.after(() => rm(skillDir, { recursive: true, force: true }))
  const md = version => '---\nname: atomhouse\nversion: ' + version + '\n---\n'
  const local = path.join(skillDir, 'SKILL.md')
  await writeFile(local, md('0.14.0'))
  const archive = zipSync({
    'atomhouse/SKILL.md': Buffer.from(md('0.16.0')),
    'atomhouse/scripts/atomhouse.mjs': Buffer.from('// new'),
  })
  const args = ['upgrade', '--base-url', 'https://atomhouse.cn']
  const requests = []
  let manifest
  const fetch = async (url, init) => {
    requests.push(url.split('/').pop())
    assert.equal(init.headers?.authorization, undefined)
    if (url.endsWith('/skill.zip')) return new Response(archive)
    if (manifest === null) throw new Error('offline')
    return new Response(manifest)
  }
  const options = { ...makeCapture(), fetch, skillDir }
  for (manifest of [null, '<html>proxy</html>', md('unavailable'), md('0.18.0!')]) {
    await assert.rejects(runCli(args, options), /Cannot verify/)
    await assert.rejects(runCli([...args, '--check'], options), /Cannot verify/)
    assert.deepEqual(requests.splice(0), ['skill.md', 'skill.md'])
  }
  manifest = md('0.18.0')
  for (const flags of [[], ['--force']]) {
    await assert.rejects(runCli([...args, ...flags], options), /Skill version mismatch/)
    assert.deepEqual(requests.splice(0), ['skill.md', 'skill.zip'])
    assert.equal(await readFile(local, 'utf8'), md('0.14.0'))
    await assert.rejects(stat(path.join(skillDir, 'scripts')), { code: 'ENOENT' })
  }
})

test('upgrade command checks and installs from /api/v1/skill.zip and rejects traversal', async () => {
  const skillRoot = await mkdtemp(path.join(tmpdir(), 'ah-skill-upg-'))
  const zipBytes = zipSync({
    'atomhouse/SKILL.md': Buffer.from('---\nname: atomhouse\nversion: 0.9.0\n---\n# v0.9\n'),
    'atomhouse/scripts/atomhouse.mjs': Buffer.from('#!/usr/bin/env node\n// v0.9\n'),
  })

  try {
    await mkdir(path.join(skillRoot, 'scripts'), { recursive: true })
    await writeFile(path.join(skillRoot, 'SKILL.md'), '---\nname: atomhouse\nversion: 0.7.0\n---\n# v0.7\n')

    const mockFetch = async (url) => {
      if (url.endsWith('/api/v1/skill.md')) {
        return new Response('---\nname: atomhouse\nversion: 0.9.0\n---\n', { status: 200 })
      }
      if (url.endsWith('/api/v1/skill.zip')) {
        return new Response(zipBytes, { status: 200, headers: { 'content-type': 'application/zip' } })
      }
      return new Response('not found', { status: 404 })
    }

    const capChk = makeCapture()
    assert.equal(
      await runCli(['upgrade', '--check', '--base-url', 'https://atomhouse.cn'], {
        ...capChk,
        fetch: mockFetch,
        skillDir: skillRoot,
      }),
      0,
    )
    assert.equal(JSON.parse(capChk.out).update_available, true)

    const capUpg = makeCapture()
    assert.equal(
      await runCli(['upgrade', '--base-url', 'https://atomhouse.cn'], {
        ...capUpg,
        fetch: mockFetch,
        skillDir: skillRoot,
      }),
      0,
    )
    const upg = JSON.parse(capUpg.out)
    assert.equal(upg.upgraded, true)
    assert.equal(upg.from, '0.7.0')
    assert.equal(upg.to, '0.9.0')
    // A manifest can disagree with the actual ZIP. Never overwrite on a failed downgrade.
    const md = path.join(skillRoot, 'SKILL.md')
    await writeFile(md, '---\nname: atomhouse\nversion: 0.10.0\n---')
    const force = ['upgrade', '--force', '--base-url', 'https://atomhouse.cn']
    const options = { ...makeCapture(), fetch: mockFetch, skillDir: skillRoot }
    await assert.rejects(runCli(force, options), /--allow-downgrade/)
    assert.equal(parseSkillVersion(await readFile(md, 'utf8')), '0.10.0')
    await runCli([...force, '--allow-downgrade'], options)
    assert.equal(parseSkillVersion(await readFile(md, 'utf8')), '0.9.0')

    const badZip = zipSync({ 'atomhouse/../evil.txt': Buffer.from('x') })
    assert.throws(() => parseZipEntries(Buffer.from(badZip)), /unsafe zip entry path/)
  } finally {
    await rm(skillRoot, { recursive: true, force: true })
  }
})

test('switching --base-url via login overwrites old domain and clears stale token', async () => {
  const cfgDir = await mkdtemp(path.join(tmpdir(), 'ah-switch-'))
  const prevDir = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = cfgDir
  delete process.env.ATOMHOUSE_TOKEN

  const mockFetch = async (url) => {
    if (url === 'http://127.0.0.1:8810/api/v1/auth/device/token') {
      return new Response(
        JSON.stringify({ status: 'approved', access_token: 'tok_old', user: { email: 'a@local' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    if (url === 'https://atomhouse.cn/api/v1/auth/device') {
      return new Response(
        JSON.stringify({
          user_code: 'NEWC-1234',
          verification_uri_complete: 'https://atomhouse.cn/app/#/device?code=NEWC-1234',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('unexpected: ' + url, { status: 404 })
  }

  try {
    // 1. Seed old domain + token
    assert.equal(
      await runCli(['claim', 'OLDC-0001', '--base-url', 'http://127.0.0.1:8810'], {
        ...makeCapture(),
        fetch: mockFetch,
      }),
      0,
    )
    assert.equal((await readFile(credentialPath('default'), 'utf8')).trim(), 'tok_old')

    // 2. whoami against new domain refuses and instructs login --base-url
    await assert.rejects(
      () => runCli(['whoami', '--base-url', 'https://atomhouse.cn'], { ...makeCapture(), fetch: mockFetch }),
      /login --base-url https:\/\/atomhouse\.cn/,
    )

    // 3. login --base-url https://atomhouse.cn overwrites config.json and clears old token
    const capLogin = makeCapture()
    assert.equal(
      await runCli(['login', '--base-url', 'https://atomhouse.cn'], { ...capLogin, fetch: mockFetch }),
      0,
    )
    assert.ok(capLogin.err.includes('Switched account "default" from http://127.0.0.1:8810 to https://atomhouse.cn'))
    const cfg = JSON.parse(await readFile(path.join(cfgDir, 'config.json'), 'utf8'))
    assert.equal(cfg.accounts.default.baseUrl, 'https://atomhouse.cn')
    await assert.rejects(() => readFile(credentialPath('default'), 'utf8'))
  } finally {
    if (prevDir === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevDir
    if (prevTok !== undefined) process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(cfgDir, { recursive: true, force: true })
  }
})

test('site download writes single file and --all writes full site tree', async () => {
  const outRoot = await mkdtemp(path.join(tmpdir(), 'ah-site-dl-'))
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test_tok'

  const mockFetch = async (url, init = {}) => {
    const body = JSON.parse(init.body)
    const { name, arguments: args } = body.params
    assert.equal(args.workspace, 'retail')
    if (name === 'site_status') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            structuredContent: {
              sites: [
                {
                  slug: 'portal',
                  files: [{ path: 'index.html' }, { path: 'assets/logo.bin' }],
                },
              ],
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    if (name === 'get_site_file') {
      const sc =
        args.path === 'assets/logo.bin'
          ? { path: args.path, encoding: 'base64', content: Buffer.from([0, 1, 2, 3]).toString('base64') }
          : { path: args.path, encoding: 'utf8', content: '<h1>hi</h1>' }
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { structuredContent: sc } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('unexpected tool: ' + name, { status: 404 })
  }

  try {
    const singlePath = path.join(outRoot, 'single', 'index.html')
    const capOne = makeCapture()
    assert.equal(
      await runCli(['site', 'download', 'index.html', '-a', 'demo', '-w', 'retail', '--out', singlePath, '--base-url', 'https://atomhouse.cn'], {
        ...capOne,
        fetch: mockFetch,
      }),
      0,
    )
    assert.equal(await readFile(singlePath, 'utf8'), '<h1>hi</h1>')

    const allDir = path.join(outRoot, 'full')
    const capAll = makeCapture()
    assert.equal(
      await runCli(['site', 'download', '--all', '-a', 'demo', '-w', 'retail', '--out', allDir, '--base-url', 'https://atomhouse.cn'], {
        ...capAll,
        fetch: mockFetch,
      }),
      0,
    )
    const summary = JSON.parse(capAll.out)
    assert.equal(summary.site, 'portal')
    assert.equal(summary.files.length, 2)
    assert.equal(await readFile(path.join(allDir, 'index.html'), 'utf8'), '<h1>hi</h1>')
    assert.deepEqual(await readFile(path.join(allDir, 'assets/logo.bin')), Buffer.from([0, 1, 2, 3]))
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(outRoot, { recursive: true, force: true })
  }
})

test('showcase subcommands map to MCP showcase tools', async () => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'ah-showcase-cli-'))
  const mdFile = path.join(workDir, 'SHOWCASE.md')
  const imgFile = path.join(workDir, 'preview.png')
  await writeFile(mdFile, '# Demo\nMarkdown body')
  await writeFile(imgFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]))

  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test_tok'
  const calls = []
  const mockFetch = async (_url, init = {}) => {
    const body = JSON.parse(init.body)
    calls.push({ tool: body.params.name, args: body.params.arguments })
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { structuredContent: { ok: true } } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }

  try {
    await runCli(
      ['showcase', 'share', '-a', 'demo', '-s', 'web', '--title', 'My Demo', '--tagline', 'Pitch', '--description-file', mdFile, '--category', 'ai', '--tags', 'ai,tools', '--access-mode', 'approval', '--status', 'published', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['showcase', 'media', 'add', '-a', 'demo', '--file', imgFile, '--caption', 'Screen 1', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['showcase', 'media', 'delete', 'abc123.png', '-a', 'demo', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['showcase', 'list', '--mine', '--category', 'tools', '--order', 'new', '--q', 'demo', '--limit', '12', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['showcase', 'get', '--slug', 'my-demo', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['showcase', 'delete', '-a', 'demo', '-s', 'web', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )

    assert.equal(calls.length, 6)
    assert.deepEqual(calls[0], {
      tool: 'upsert_showcase',
      args: {
        app: 'demo',
        site: 'web',
        title: 'My Demo',
        tagline: 'Pitch',
        description_md: '# Demo\nMarkdown body',
        category: 'ai',
        tags: ['ai', 'tools'],
        access_mode: 'approval',
        status: 'published',
      },
    })
    assert.deepEqual(calls[1], {
      tool: 'upload_showcase_media',
      args: {
        app: 'demo',
        content_base64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'),
        content_type: 'image/png',
        caption: 'Screen 1',
      },
    })
    assert.deepEqual(calls[2], {
      tool: 'delete_showcase_media',
      args: { app: 'demo', key: 'abc123.png' },
    })
    assert.deepEqual(calls[3], {
      tool: 'list_showcases',
      args: { mine: true, category: 'tools', sort: 'new', q: 'demo', limit: 12 },
    })
    assert.deepEqual(calls[4], {
      tool: 'get_showcase',
      args: { slug: 'my-demo' },
    })
    assert.deepEqual(calls[5], {
      tool: 'delete_showcase',
      args: { app: 'demo', site: 'web' },
    })

    calls.length = 0
    await runCli(
      ['app', 'role', 'set', 'teacher', '-a', 'demo', '--label', '{"zh":"老师","en":"Teacher"}', '--description', 'Grade submissions', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['app', 'role', 'set', 'viewer', '-a', 'demo', '--label', '只读成员', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['app', 'role', 'delete', 'member', '-a', 'demo', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    assert.deepEqual(calls[0], {
      tool: 'set_app_role',
      args: {
        app: 'demo',
        name: 'teacher',
        label: { zh: '老师', en: 'Teacher' },
        description: 'Grade submissions',
      },
    })
    assert.deepEqual(calls[1], {
      tool: 'set_app_role',
      args: {
        app: 'demo',
        name: 'viewer',
        label: '只读成员',
      },
    })
    assert.deepEqual(calls[2], {
      tool: 'delete_app_role',
      args: { app: 'demo', name: 'member' },
    })
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(workDir, { recursive: true, force: true })
  }
})

test('site connection set --auth-secret still works but warns to stderr', async () => {
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'ah_tok'
  let calledArgs = null
  const mockFetch = async (_url, init) => {
    const rpc = JSON.parse(init.body)
    calledArgs = rpc.params.arguments
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { structuredContent: { ok: true } } }),
    }
  }
  const io = makeCapture()
  try {
    const code = await runCli(
      ['site', 'connection', 'set', 'stripe', '-a', 'demo', '--url', 'https://api.stripe.com', '--auth-secret', 'sk_live_123', '--base-url', 'https://atomhouse.cn'],
      { ...io, fetch: mockFetch },
    )
    assert.equal(code, 0)
    assert.equal(calledArgs.auth_secret, 'sk_live_123')
    assert.match(io.err, /--auth-secret.*prefer --auth-secret-env/)
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
  }
})

test('parseZipEntries rejects NUL bytes and out-of-bounds compressed sizes', () => {
  const makeZipBuffer = (name, compSizeOverride) => {
    const nameBuf = Buffer.from(name, 'utf8')
    const data = Buffer.from('hello')
    const lfh = Buffer.alloc(30 + nameBuf.length)
    lfh.writeUInt32LE(0x04034b50, 0)
    lfh.writeUInt16LE(nameBuf.length, 26)
    nameBuf.copy(lfh, 30)
    const cd = Buffer.alloc(46 + nameBuf.length)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt32LE(compSizeOverride ?? data.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt32LE(0, 42)
    nameBuf.copy(cd, 46)
    const cdOffset = lfh.length + data.length
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(1, 10)
    eocd.writeUInt32LE(cd.length, 12)
    eocd.writeUInt32LE(cdOffset, 16)
    return Buffer.concat([lfh, data, cd, eocd])
  }
  assert.throws(() => parseZipEntries(makeZipBuffer('atomhouse/SKILL.md\0evil')), /unsafe zip entry/)
  assert.throws(() => parseZipEntries(makeZipBuffer('atomhouse/SKILL.md', 999999)), /truncated entry/)
})

test('blog subcommands map to MCP blog tools', async () => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'ah-blog-cli-'))
  const mdFile = path.join(workDir, 'post.md')
  const imgFile = path.join(workDir, 'diagram.png')
  await writeFile(mdFile, '## Hello Blog\n\nBody text.')
  await writeFile(imgFile, Buffer.from([137, 80, 78, 71]))

  const calls = []
  const mockFetch = async (_url, init) => {
    const req = JSON.parse(init.body)
    if (req.method === 'tools/call') {
      calls.push({ tool: req.params.name, args: req.params.arguments })
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () =>
        JSON.stringify({
          jsonrpc: '2.0',
          id: req.id,
          result: { content: [{ type: 'text', text: 'ok' }], structuredContent: { ok: true } },
        }),
    }
  }
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'tok_test'
  const run = async (argv) => {
    const io = makeCapture()
    const code = await runCli(argv, { ...io, fetch: mockFetch })
    assert.equal(code, 0, io.err)
  }
  try {
    await run(['blog', 'list', '--mine', '--category', 'tech', '--order', 'hot', '--q', 'duckdb', '--limit', '5', '--base-url', 'https://atomhouse.cn'])
    await run(['blog', 'get', '--slug', 'hello-blog', '--base-url', 'https://atomhouse.cn'])
    await run(['blog', 'create', '--title', 'Hello Blog', '--summary', 'Intro', '--content-file', mdFile, '--category', 'tech', '--tags', 'rust,duckdb', '--cover', '/api/v1/blog/media/u/a.png', '--status', 'draft', '--base-url', 'https://atomhouse.cn'])
    await run(['blog', 'update', '--slug', 'hello-blog', '--status', 'published', '--base-url', 'https://atomhouse.cn'])
    await run(['blog', 'media', 'add', '--file', imgFile, '--base-url', 'https://atomhouse.cn'])
    await run(['blog', 'delete', '--slug', 'hello-blog', '--base-url', 'https://atomhouse.cn'])
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(workDir, { recursive: true, force: true })
  }

  assert.deepEqual(calls.map((c) => c.tool), [
    'list_blog_posts',
    'get_blog_post',
    'create_blog_post',
    'update_blog_post',
    'upload_blog_media',
    'delete_blog_post',
  ])
  assert.equal(calls[2].args.title, 'Hello Blog')
  assert.equal(calls[2].args.content_md, '## Hello Blog\n\nBody text.')
  assert.equal(calls[2].args.cover_url, '/api/v1/blog/media/u/a.png')
  assert.equal(calls[2].args.status, 'draft')
  assert.equal(calls[3].args.slug, 'hello-blog')
  assert.equal(calls[3].args.status, 'published')
  assert.equal(calls[4].args.content_type, 'image/png')
  assert.equal(calls[4].args.filename, 'diagram.png')
  assert.equal(calls[4].args.content_base64, Buffer.from([137, 80, 78, 71]).toString('base64'))
})

test('integration subcommands call REST endpoints, auto-resolve default workspace, and support files & ai-mapping', async () => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'ah-int-cli-'))
  const secretsFile = path.join(workDir, 'secrets.json')
  const jsMappingFile = path.join(workDir, 'transform.js')
  const sampleFile = path.join(workDir, 'sample.json')
  await writeFile(secretsFile, JSON.stringify({ password: 'pg_secret_pw' }))
  await writeFile(jsMappingFile, 'function transform(batch) { return batch; }\n')
  await writeFile(sampleFile, JSON.stringify([{ order_id: 'o1', cents: 1990 }]))

  const requests = []
  const mockFetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase()
    const body = init.body ? JSON.parse(init.body) : null
    requests.push({ method, url, body, auth: init.headers?.authorization })
    if (url.endsWith('/api/v1/workspaces')) {
      return new Response(JSON.stringify([{ slug: 'myws', role: 'owner' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'tok_int_test'
  const run = async (argv) => {
    const io = makeCapture()
    const code = await runCli([...argv, '--base-url', 'https://atomhouse.cn'], { ...io, fetch: mockFetch })
    assert.equal(code, 0, io.err)
    return JSON.parse(io.out)
  }

  try {
    // Auto-resolves default workspace when -w omitted
    await run(['integration', 'presets', '-a', 'erp'])
    await run([
      'integration', 'conn', 'create', '-w', 'myws', '-a', 'erp',
      '--kind', 'postgres', '--name', 'Prod PG',
      '--config', '{"host":"db.example.com","port":5432,"database":"erp"}',
      '--secrets-file', secretsFile,
    ])
    await run(['integration', 'conn', 'test', 'c1', '-w', 'myws', '-a', 'erp'])
    await run(['integration', 'conn', 'discover', 'c1', '-w', 'myws', '-a', 'erp'])
    await run([
      'integration', 'ai-mapping', '-w', 'myws', '-a', 'erp',
      '--mode', 'script', '--connection', 'c1', '--target', 'orders', '--pk', 'id',
      '--provider', 'deepseek', '--model', 'deepseek-chat',
      '--instruction', '金额分转元', '--sample-file', sampleFile,
    ])
    await run([
      'integration', 'preview', '-w', 'myws', '-a', 'erp',
      '--sample-file', sampleFile, '--mapping-file', jsMappingFile, '--pk', 'order_id', '--limit', '5',
    ])
    const create = ['integration', 'task', 'create', '-w', 'myws', '-a', 'erp', '--name', 'Orders', '--target', 'orders']
    await assert.rejects(run([...create, '--connection', 'c1']), /--kind/)
    await assert.rejects(run([...create, '--kind', 'postgres']), /--connection/)
    await assert.rejects(run([...create, '--webhook', '--connection', 'c1']), /not both/)
    await run([
      'integration', 'task', 'create', '-w', 'myws', '-a', 'erp',
      '--name', 'Sync Orders', '--kind', 'postgres', '--connection', 'c1', '--target', 'orders',
      '--write-mode', 'upsert', '--pk', 'id', '--version-col', 'updated_at',
      '--source', '{"table":"orders","sync_strategy":"incremental","lookback_secs":60}',
      '--schedule', '{"mode":"cron","cron":"*/15 * * * *","tz":"Asia/Shanghai"}',
      '--mapping-file', jsMappingFile,
    ])
    await run(['integration', 'task', 'enable', 't1', '-w', 'myws', '-a', 'erp'])
    await run(['integration', 'task', 'run', 't1', '-w', 'myws', '-a', 'erp'])
    await run(['integration', 'task', 'refull', 't1', '-w', 'myws', '-a', 'erp', '--truncate'])
    await run(['integration', 'task', 'runs', 't1', '-w', 'myws', '-a', 'erp', '--limit', '10'])
    await run(['integration', 'task', 'dlq', 't1', '-w', 'myws', '-a', 'erp', '--limit', '20'])
    await run(['integration', 'task', 'replay', 't1', '-w', 'myws', '-a', 'erp', '--all'])
    await run(['integration', 'agent', 'create', 'Factory Edge', '-w', 'myws', '-a', 'erp'])
    await run(['integration', 'agent', 'revoke', 'ag1', '-w', 'myws', '-a', 'erp'])
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(workDir, { recursive: true, force: true })
  }

  const base = 'https://atomhouse.cn/api/v1/workspaces/myws/apps/erp/integrations'
  assert.equal(requests[0].url, 'https://atomhouse.cn/api/v1/workspaces')
  assert.equal(requests[1].url, `${base}/presets`)
  assert.equal(requests[2].method, 'POST')
  assert.equal(requests[2].url, `${base}/connections`)
  assert.deepEqual(requests[2].body.secrets, { password: 'pg_secret_pw' })
  assert.equal(requests[3].url, `${base}/connections/c1/test`)
  assert.equal(requests[4].url, `${base}/connections/c1/discover`)

  const aiReq = requests[5]
  assert.equal(aiReq.url, `${base}/ai-generate-mapping`)
  assert.equal(aiReq.body.mode, 'script')
  assert.equal(aiReq.body.provider, 'deepseek')
  assert.equal(aiReq.body.model, 'deepseek-chat')
  assert.equal(aiReq.body.instruction, '金额分转元')
  assert.equal(aiReq.body.sample_rows.length, 1)

  const prevReq = requests[6]
  assert.equal(prevReq.url, `${base}/preview-transform`)
  assert.equal(prevReq.body.mapping.mode, 'script')
  assert.match(prevReq.body.mapping.script, /function transform/)

  const createTaskReq = requests[7]
  assert.equal(createTaskReq.url, `${base}/tasks`)
  assert.equal(createTaskReq.body.kind, 'postgres')
  assert.equal(createTaskReq.body.connection_id, 'c1')
  assert.equal(createTaskReq.body.target_table, 'orders')
  assert.equal(createTaskReq.body.write_mode, 'upsert')
  assert.deepEqual(createTaskReq.body.pk_columns, ['id'])
  assert.equal(createTaskReq.body.mapping.mode, 'script')

  assert.equal(requests[8].url, `${base}/tasks/t1/enable`)
  assert.equal(requests[9].url, `${base}/tasks/t1/run`)
  assert.equal(requests[10].url, `${base}/tasks/t1/refull`)
  assert.equal(requests[10].body.truncate_target, true)
  assert.equal(requests[11].url, `${base}/tasks/t1/runs?limit=10`)
  assert.equal(requests[12].url, `${base}/tasks/t1/dead-letters?limit=20`)
  assert.equal(requests[13].url, `${base}/tasks/t1/dead-letters/replay`)
  assert.equal(requests[13].body.all_pending, true)
  assert.equal(requests[14].url, `${base}/agents`)
  assert.equal(requests[14].body.name, 'Factory Edge')
  assert.equal(requests[15].url, `${base}/agents/ag1/revoke`)
})

test('connect returns summary when signed in, requires explicit login to switch an existing session', async () => {
  const cfgDir = await mkdtemp(path.join(tmpdir(), 'ah-connect-'))
  const prevCfg = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = cfgDir
  delete process.env.ATOMHOUSE_TOKEN

  const calls = []
  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ url, method: init.method || 'GET', body, auth: init.headers?.authorization })
    if (url.endsWith('/api/v1/auth/device')) {
      return new Response(
        JSON.stringify({
          device_code: 'atomhouse_dev_secret',
          user_code: 'ABCD-1234',
          verification_uri_complete: `${new URL(url).origin}/app#/device#code=ABCD-1234`,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    if (url.endsWith('/api/v1/auth/device/token')) {
      return new Response(
        JSON.stringify({
          status: 'approved',
          access_token: 'atomhouse_sess_ok',
          user: { id: 'u1', atom_id: 'alice01', email: 'alice@example.com' },
          workspaces: [{ slug: 'main', name: 'Main', role: 'owner', app_count: 2 }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    if (url.endsWith('/api/v1/mcp')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            structuredContent: {
              detail: body?.params?.arguments?.detail || 'summary',
              account: { id: 'u1', atom_id: 'alice01', email: 'alice@example.com' },
              workspaces: [{ slug: 'main', name: 'Main', role: 'owner', app_count: 2 }],
              total_apps: 2,
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    throw new Error(`unexpected URL: ${url}`)
  }

  try {
    // 1. Signed out -> starts non-blocking device flow without exposing device_code
    const cap1 = makeCapture()
    assert.equal(await runCli(['connect', '--base-url', 'https://atomhouse.cn'], { ...cap1, fetch: mockFetch }), 0)
    assert.ok(cap1.out.includes('ABCD-1234'))
    assert.ok(!cap1.out.includes('atomhouse_dev_secret'))

    // 2. Claim prints account, atom_id, and workspace summary
    const capClaim = makeCapture()
    assert.equal(await runCli(['claim', 'ABCD-1234', '--base-url', 'https://atomhouse.cn'], { ...capClaim, fetch: mockFetch }), 0)
    assert.ok(capClaim.out.includes('alice@example.com (alice01)'))
    assert.ok(capClaim.out.includes('Workspaces: main (owner, 2 apps)'))

    // 3. Signed in -> returns compact connected summary
    const cap2 = makeCapture()
    assert.equal(await runCli(['connect', '--base-url', 'https://atomhouse.cn', '--no-upgrade'], { ...cap2, fetch: mockFetch }), 0)
    const connected = JSON.parse(cap2.out)
    assert.equal(connected.status, 'connected')
    assert.equal(connected.detail, 'summary')
    assert.equal(connected.total_apps, 2)

    // 4. An accidental connect to another instance must not erase the session.
    const cap3 = makeCapture()
    await assert.rejects(runCli(['connect', '--base-url', 'https://atomhouse.cloud'], { ...cap3, fetch: mockFetch }), /bound to/)
    assert.equal(cap3.out, '')
    assert.equal(await runCli(['login', '--base-url', 'https://atomhouse.cloud'], { ...cap3, fetch: mockFetch }), 0)
    assert.ok(cap3.out.includes('https://atomhouse.cloud/app#/device#code=ABCD-1234'))
    assert.ok(cap3.err.includes('cleared previous token'))
  } finally {
    if (prevCfg === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevCfg
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(cfgDir, { recursive: true, force: true })
  }
})

test('whoami and workspace info default to summary and support --full', async () => {
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'atomhouse_sess_test'
  const seen = []
  const mockFetch = async (url, init = {}) => {
    const body = JSON.parse(init.body)
    seen.push(body?.params?.arguments)
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: {
          structuredContent: { detail: body?.params?.arguments?.detail || 'summary', workspaces: [] },
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  try {
    await runCli(['whoami', '--no-upgrade'], { ...makeCapture(), fetch: mockFetch })
    await runCli(['whoami', '--full', '--no-upgrade'], { ...makeCapture(), fetch: mockFetch })
    await runCli(['workspace', 'info', '--no-upgrade'], { ...makeCapture(), fetch: mockFetch })
    await runCli(['workspace', 'info', '--full', '--no-upgrade'], { ...makeCapture(), fetch: mockFetch })
    assert.equal(seen[0].detail, 'summary')
    assert.equal(seen[1].detail, 'full')
    assert.equal(seen[2].detail, 'summary')
    assert.equal(seen[3].detail, 'full')
    await runCli(['workspace', 'info', '-w', 'retail', '-a', 'sales', '--no-upgrade'], { ...makeCapture(), fetch: mockFetch })
    assert.equal(seen[4].detail, 'summary')
    assert.equal(seen[4].workspace, 'retail')
    assert.equal(seen[4].app, 'sales')
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
  }
})

test('site upload --dir uploads nested files and skips dotfiles and node_modules', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ah-site-dir-'))
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'atomhouse_sess_test'
  const uploads = []
  const mockFetch = async (_url, init = {}) => {
    const body = JSON.parse(init.body)
    if (body?.params?.name === 'upload_site_file') {
      uploads.push(body.params.arguments)
    }
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { ok: true } } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }
  try {
    await mkdir(path.join(dir, 'assets'), { recursive: true })
    await mkdir(path.join(dir, 'node_modules', 'pkg'), { recursive: true })
    await writeFile(path.join(dir, 'index.html'), '<h1>Hi</h1>')
    await writeFile(path.join(dir, 'assets', 'app.js'), 'console.log(1)')
    await writeFile(path.join(dir, '.env'), 'SECRET=1')
    await writeFile(path.join(dir, 'node_modules', 'pkg', 'index.js'), 'ignored')

    const cap = makeCapture()
    const code = await runCli(['site', 'upload', '--dir', dir, '-a', 'demo', '-s', 'web', '-w', 'retail', '--release', 'r1'], { ...cap, fetch: mockFetch })
    assert.equal(code, 0)
    const result = JSON.parse(cap.out)
    assert.equal(result.uploaded, 2)
    assert.equal(result.workspace, 'retail')
    assert.equal(result.release, 'r1')
    assert.ok(uploads.every(u => u.workspace === 'retail' && u.site === 'web' && u.release === 'r1'))
    assert.deepEqual(result.files.map((f) => f.path), ['assets/app.js', 'index.html'])
    assert.deepEqual(uploads.map((u) => u.path).sort(), ['assets/app.js', 'index.html'])
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(dir, { recursive: true, force: true })
  }
})

test('upgrade stages atomically, cleans stale reference docs, and syncs host meta versions', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ah-upg-meta-'))
  try {
    await mkdir(path.join(dir, 'reference'), { recursive: true })
    await mkdir(path.join(dir, 'scripts'), { recursive: true })
    await writeFile(path.join(dir, 'SKILL.md'), '---\nname: atomhouse\nversion: 0.7.16\n---\nold')
    await writeFile(path.join(dir, 'scripts', 'atomhouse.mjs'), '// old')
    await writeFile(path.join(dir, 'reference', 'obsolete.md'), 'bye')
    await writeFile(path.join(dir, 'reference', 'keep.md'), 'old keep')
    await writeFile(path.join(dir, '_meta.json'), JSON.stringify({ slug: 'atomhouse', version: '0.7.16', owner: 'local' }))
    await writeFile(path.join(dir, '_skillhub_meta.json'), JSON.stringify({ id: 'ah', version: '0.7.16' }))

    const zipBytes = zipSync({
      'atomhouse/SKILL.md': Buffer.from('---\nname: atomhouse\nversion: 0.7.19\n---\nnew'),
      'atomhouse/scripts/atomhouse.mjs': Buffer.from('// new'),
      'atomhouse/reference/keep.md': Buffer.from('new keep'),
    })
    const mockFetch = async (url) => {
      if (url.endsWith('/api/v1/skill.md')) {
        return new Response('---\nname: atomhouse\nversion: 0.7.19\n---\nnew', { status: 200 })
      }
      if (url.endsWith('/api/v1/skill.zip')) {
        return new Response(zipBytes, { status: 200, headers: { 'content-type': 'application/zip' } })
      }
      throw new Error(`unexpected URL: ${url}`)
    }

    const cap = makeCapture()
    const code = await runCli(['upgrade', '--base-url', 'https://atomhouse.cn'], { ...cap, skillDir: dir, fetch: mockFetch })
    assert.equal(code, 0)
    const out = JSON.parse(cap.out)
    assert.equal(out.upgraded, true)
    assert.equal(out.to, '0.7.19')
    assert.deepEqual(out.removed, ['reference/obsolete.md'])
    assert.deepEqual(out.synced_meta.sort(), ['_meta.json', '_skillhub_meta.json'])

    const meta1 = JSON.parse(await readFile(path.join(dir, '_meta.json'), 'utf8'))
    assert.equal(meta1.version, '0.7.19')
    assert.equal(meta1.owner, 'local')
    const meta2 = JSON.parse(await readFile(path.join(dir, '_skillhub_meta.json'), 'utf8'))
    assert.equal(meta2.version, '0.7.19')
    await assert.rejects(() => stat(path.join(dir, 'reference', 'obsolete.md')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('doctor reports health/auth without token leak and logout revokes & clears token', async () => {
  const cfgDir = await mkdtemp(path.join(tmpdir(), 'ah-doc-'))
  const skillDir = await mkdtemp(path.join(tmpdir(), 'ah-doc-skill-'))
  const prevCfg = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = cfgDir
  delete process.env.ATOMHOUSE_TOKEN
  let logoutCalled = false
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/healthz')) return new Response('ok', { status: 200 })
    if (url.endsWith('/api/v1/auth/me')) {
      return new Response(JSON.stringify({ user: { id: 'u1', atom_id: 'alice01', email: 'alice@example.com' } }), { status: 200 })
    }
    if (url.endsWith('/api/v1/auth/logout') && init.method === 'POST') {
      logoutCalled = true
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    throw new Error(`unexpected URL: ${url}`)
  }
  try {
    await writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: atomhouse\nversion: 0.7.19\n---\n')
    const stdin = new PassThrough()
    stdin.end('atomhouse_sess_secret123\n')
    await runCli(['token', 'set', '--base-url', 'https://atomhouse.cn'], { ...makeCapture(), stdin, skillDir, fetch: mockFetch })

    const docCap = makeCapture()
    const docCode = await runCli(['doctor', '--base-url', 'https://atomhouse.cn'], { ...docCap, skillDir, fetch: mockFetch })
    assert.equal(docCode, 0)
    assert.ok(!docCap.out.includes('atomhouse_sess_secret123'))
    const doc = JSON.parse(docCap.out)
    assert.equal(doc.ok, true)
    assert.equal(doc.health_ok, true)
    assert.equal(doc.auth_ok, true)
    assert.equal(doc.origin_match, true)
    assert.equal(doc.skill_version, '0.7.19')
    assert.equal(doc.auto_upgrade_enabled, false)

    const outCap = makeCapture()
    const outCode = await runCli(['logout', '--base-url', 'https://atomhouse.cn'], { ...outCap, skillDir, fetch: mockFetch })
    assert.equal(outCode, 0)
    assert.equal(logoutCalled, true)

    const docAfter = makeCapture()
    assert.equal(await runCli(['doctor', '--base-url', 'https://atomhouse.cn'], { ...docAfter, skillDir, fetch: mockFetch }), 1)
    assert.equal(JSON.parse(docAfter.out).token_present, false)
  } finally {
    if (prevCfg === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevCfg
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(cfgDir, { recursive: true, force: true })
    await rm(skillDir, { recursive: true, force: true })
  }
})

test('login includes ~10 minute expiry hint and claim defaults to wait_seconds: 3', async () => {
  const cfgDir = await mkdtemp(path.join(tmpdir(), 'ah-auth-hint-'))
  const prevCfg = process.env.ATOMHOUSE_CONFIG_DIR
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_CONFIG_DIR = cfgDir
  delete process.env.ATOMHOUSE_TOKEN
  let claimPayload = null
  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/api/v1/auth/device')) {
      return new Response(JSON.stringify({
        device_code: 'atomhouse_dev_x',
        user_code: 'WXYZ-9876',
        verification_uri_complete: 'https://atomhouse.cn/app#/device#code=WXYZ-9876',
      }), { status: 200 })
    }
    if (url.endsWith('/api/v1/auth/device/token')) {
      claimPayload = JSON.parse(init.body)
      return new Response(JSON.stringify({ status: 'pending' }), { status: 200 })
    }
    throw new Error(`unexpected URL: ${url}`)
  }
  try {
    const loginCap = makeCapture()
    assert.equal(await runCli(['login', '--base-url', 'https://atomhouse.cn'], { ...loginCap, fetch: mockFetch }), 0)
    assert.ok(loginCap.out.includes('10 分钟'))

    const claimCap = makeCapture()
    assert.equal(await runCli(['claim', 'WXYZ-9876', '--base-url', 'https://atomhouse.cn'], { ...claimCap, fetch: mockFetch }), 2)
    assert.equal(claimPayload.wait_seconds, 3)
    assert.equal(claimPayload.user_code, 'WXYZ-9876')
  } finally {
    if (prevCfg === undefined) delete process.env.ATOMHOUSE_CONFIG_DIR
    else process.env.ATOMHOUSE_CONFIG_DIR = prevCfg
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
    await rm(cfgDir, { recursive: true, force: true })
  }
})

test('detectAgentClientName identifies agents by override, env, path, and fallback', () => {
  assert.equal(
    detectAgentClientName({ explicitClient: 'CustomBot', env: { CLAUDECODE: '1' }, scriptPath: '/Users/u/.claude/skills/atomhouse/scripts/atomhouse.mjs' }),
    'CustomBot',
  )
  assert.equal(
    detectAgentClientName({ env: { ATOMHOUSE_CLIENT_NAME: 'MyAgent' }, scriptPath: '/tmp/atomhouse.mjs' }),
    'MyAgent',
  )
  assert.equal(detectAgentClientName({ env: { CODEBUDDY_SESSION_ID: 's1' }, scriptPath: '/tmp/atomhouse.mjs' }), 'WorkBuddy')
  assert.equal(detectAgentClientName({ env: { CLAUDECODE: '1' }, scriptPath: '/tmp/atomhouse.mjs' }), 'Claude Code')
  assert.equal(detectAgentClientName({ env: { CODEX_THREAD_ID: 't1' }, scriptPath: '/tmp/atomhouse.mjs' }), 'Codex')
  assert.equal(detectAgentClientName({ env: { CURSOR_AGENT: '1' }, scriptPath: '/tmp/atomhouse.mjs' }), 'Cursor')
  assert.equal(detectAgentClientName({ env: { ANTIGRAVITY_SESSION_ID: 'a1' }, scriptPath: '/tmp/atomhouse.mjs' }), 'Antigravity')
  assert.equal(detectAgentClientName({ env: {}, scriptPath: '/Users/u/.claude/skills/atomhouse/scripts/atomhouse.mjs' }), 'Claude Code')
  assert.equal(detectAgentClientName({ env: {}, scriptPath: '/Users/u/.workbuddy/skills/atomhouse/scripts/atomhouse.mjs' }), 'WorkBuddy')
  assert.equal(detectAgentClientName({ env: {}, scriptPath: '/tmp/atomhouse.mjs' }), 'AtomHouse CLI')
})

test('draft and scope mismatches fail before any request, including REST and bulk operations', async () => {
  const prev = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test'
  const calls = []
  const fetch = async url => { calls.push(url); throw new Error('unexpected request') }
  try {
    for (const args of [
      ['app', 'role', 'set', 'staff'], ['app', 'update', '--name', 'Store'],
      ['site', 'origins', 'clear'], ['site', 'publish'], ['fn', 'trigger', 'list'],
      ['workspace', 'query', 'SELECT 1'], ['integration', 'task', 'list'],
      ['app', 'iot', 'enable'], ['app', 'oauth', 'get'], ['object', 'list'],
      ['table', 'model', 'list'], ['site', 'download', '--all'], ['release', 'promote', 'old'],
    ]) {
      await assert.rejects(runCli([...args, '-a', 'demo', '--release', 'v2'], { fetch }), /draft/)
    }
    for (const args of [
      ['app', 'update', '-a', 'a', '--json', '{"release":"r2"}'],
      ['sql', 'SELECT 1', '-a', 'a', '--release='],
      ['sql', 'SELECT 1', '-a', 'a', '--release', '--no-upgrade'],
      ['table', 'list', '-a', 'a', '--release', 'r1', '--json', '{"release":"r2"}'],
      ['table', 'list', '-a', 'a', '-w', 'ws', '--json', '{"workspace":"elsewhere"}'],
      ['table', 'list', '-a', 'a', '--app', 'b'], ['site', 'status', '-s', 'a', '-s', 'b'],
      ['site', 'upload', '--dir', '.', '--from-release', 'v1'],
    ]) await assert.rejects(runCli(args, { fetch }), /draft|valid target|Conflicting|from-release/)
    assert.deepEqual(calls, [])
  } finally {
    if (prev === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prev
  }
})

test('REST requires an explicit workspace when ambiguous and respects a marked default over owner order', async () => {
  const prev = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test'
  const list = [{ slug: 'a', role: 'owner' }, { slug: 'b', role: 'admin' }]
  const calls = []
  const fetch = async url => {
    calls.push(url)
    return new Response(JSON.stringify(url.endsWith('/workspaces') ? list : []))
  }
  try {
    const args = ['integration', 'task', 'list', '-a', 'demo']
    await assert.rejects(runCli(args, { fetch }), /--workspace/)
    assert.equal(calls.length, 1)
    list[1].is_default = true
    await runCli(args, { ...makeCapture(), fetch })
    assert.match(calls.at(-1), /workspaces\/b\/apps\/demo/)
  } finally {
    if (prev === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prev
  }
})

test('doctor identifies other installations without proxy secrets and upgrade --check preserves the session', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'ah-diagnostic-'))
  const original = process.env
  process.env = { ...original, ATOMHOUSE_CONFIG_DIR: root, HTTPS_PROXY: 'http://private-proxy-secret@localhost' }
  delete process.env.ATOMHOUSE_TOKEN
  const skillDir = path.join(root, 'atomhouse')
  const other = path.join(root, 'atomhouse__local')
  const cfg = JSON.stringify({ accounts: { default: { baseUrl: 'https://atomhouse.cn' } } })
  const file = path.join(root, 'config.json')
  try {
    await mkdir(path.dirname(credentialPath()))
    await writeFile(credentialPath(), 'test-session')
    await writeFile(file, cfg)
    for (const dir of [skillDir, other]) {
      await mkdir(dir)
      await writeFile(path.join(dir, 'SKILL.md'), '---\nname: atomhouse\nversion: 0.7.0\n---')
    }
    const cap = makeCapture()
    await runCli(['doctor'], { ...cap, skillDir, fetch: async () => new Response('{}') })
    const data = JSON.parse(cap.out)
    assert.ok(data.other_installations.some(item => item.dir.endsWith('atomhouse__local') && item.version === '0.7.0'))
    assert.equal(data.proxy_configured, true)
    assert.doesNotMatch(cap.out, /private-proxy-secret|test-session/)
    const args = ['upgrade', '--check', '--base-url', 'https://atomhouse.cloud']
    await runCli(args, { ...makeCapture(), skillDir, fetch: async (url, init) => {
      assert.ok(url.endsWith('/skill.md'))
      assert.equal(init.headers?.authorization, undefined)
      return new Response('---\nversion: 0.8.0\n---')
    } })
    for (const fetch of [
      async () => { throw new Error('offline') },
      async () => new Response('Proxy Authentication Required', { status: 407 }),
      async () => new Response('missing version'),
    ]) {
      const failed = makeCapture()
      await assert.rejects(runCli(args, { ...failed, skillDir, fetch }), /Cannot verify/)
      assert.equal(failed.out, '')
    }
    assert.equal(await readFile(file, 'utf8'), cfg)
    assert.equal(await readFile(credentialPath(), 'utf8'), 'test-session')
  } finally {
    process.env = original
    await rm(root, { recursive: true, force: true })
  }
})

test('delivery commands (app doctor, app auto-join, site access set) map to MCP tools', async () => {
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test_tok'
  const calls = []
  const mockFetch = async (_url, init = {}) => {
    const body = JSON.parse(init.body)
    calls.push({ tool: body.params.name, args: body.params.arguments })
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { structuredContent: { ok: true } } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }

  try {
    await runCli(
      ['app', 'doctor', '-w', 'team', '-a', 'wish2027', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['app', 'auto-join', '-w', 'team', '-a', 'wish2027', '--enable', '--role', 'wisher', '--expires-days', '30', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['app', 'auto-join', '-w', 'team', '-a', 'wish2027', '--disable', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['site', 'access', 'set', '-w', 'team', '-a', 'wish2027', '-s', 'web', '--public', '--reason', 'Public holiday wishing wall', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['site', 'access', 'set', '-w', 'team', '-a', 'wish2027', '-s', 'web', '--private', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )

    assert.deepEqual(calls, [
      { tool: 'app_doctor', args: { workspace: 'team', app: 'wish2027' } },
      { tool: 'set_app_auto_join', args: { workspace: 'team', app: 'wish2027', enabled: true, role: 'wisher', expires_days: 30 } },
      { tool: 'set_app_auto_join', args: { workspace: 'team', app: 'wish2027', enabled: false } },
      { tool: 'set_site_access', args: { workspace: 'team', app: 'wish2027', site: 'web', public: true, reason: 'Public holiday wishing wall' } },
      { tool: 'set_site_access', args: { workspace: 'team', app: 'wish2027', site: 'web', public: false } },
    ])

    await assert.rejects(
      runCli(['app', 'auto-join', '-a', 'wish2027', '--enable', '--base-url', 'https://atomhouse.cn'], { ...makeCapture(), fetch: mockFetch }),
      /--role/,
    )
    await assert.rejects(
      runCli(['site', 'access', 'set', '-a', 'wish2027', '--base-url', 'https://atomhouse.cn'], { ...makeCapture(), fetch: mockFetch }),
      /--public/,
    )
    await assert.rejects(
      runCli(['app', 'auto-join', '-a', 'wish2027', '--enable', '--disable', '--role', 'wisher', '--base-url', 'https://atomhouse.cn'], { ...makeCapture(), fetch: mockFetch }),
      /Cannot combine --enable and --disable/,
    )
    await assert.rejects(
      runCli(['site', 'access', 'set', '-a', 'wish2027', '--public', '--private', '--base-url', 'https://atomhouse.cn'], { ...makeCapture(), fetch: mockFetch }),
      /Cannot combine --public and --private/,
    )
  } finally {
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
  }
})

test('version discovery accepts both legacy and metadata frontmatter', () => {
  for (const field of ['version: 0.15.0', 'metadata:\n  version: 0.15.0']) {
    assert.equal(parseSkillVersion('---\nname: atomhouse\n' + field + '\n---\n'), '0.15.0')
  }
})

test('site entry get, set (with logo/backdrop files), svg rejection, and reset', async () => {
  const prevTok = process.env.ATOMHOUSE_TOKEN
  process.env.ATOMHOUSE_TOKEN = 'test-token'
  const tmpDir = await mkdtemp(path.join(tmpdir(), 'ah-site-entry-'))
  const pngPath = path.join(tmpDir, 'logo.png')
  const svgPath = path.join(tmpDir, 'logo.svg')
  const bgPath = path.join(tmpDir, 'bg.html')
  await writeFile(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  await writeFile(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  await writeFile(bgPath, '<div style="width:100%;height:100%;background:#10b981"></div>')

  const calls = []
  const mockFetch = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method || 'GET',
      body: init.body ? JSON.parse(init.body) : null,
    })
    return new Response(JSON.stringify({ ok: true, site_entry: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    await runCli(
      ['site', 'entry', 'get', '-w', 'team', '-a', 'portal', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['site', 'entry', 'set', '-w', 'team', '-a', 'portal', '--json', '{"mode":"dark","accent":"#10b981"}', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await runCli(
      ['site', 'entry', 'set', '-w', 'team', '-a', 'portal', '--logo-file', pngPath, '--backdrop-file', bgPath, '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )
    await assert.rejects(
      runCli(
        ['site', 'entry', 'set', '-w', 'team', '-a', 'portal', '--logo-file', svgPath, '--base-url', 'https://atomhouse.cn'],
        { ...makeCapture(), fetch: mockFetch },
      ),
      /PNG, JPEG, or WebP/,
    )
    await runCli(
      ['site', 'entry', 'reset', '-w', 'team', '-a', 'portal', '--base-url', 'https://atomhouse.cn'],
      { ...makeCapture(), fetch: mockFetch },
    )

    assert.equal(calls.length, 4)
    assert.equal(calls[0].method, 'GET')
    assert.ok(calls[0].url.endsWith('/api/v1/workspaces/team/apps/portal/site-entry'))
    assert.equal(calls[1].method, 'PUT')
    assert.deepEqual(calls[1].body, { mode: 'dark', accent: '#10b981' })
    assert.equal(calls[2].method, 'PUT')
    assert.ok(calls[2].body.logo_data_uri.startsWith('data:image/png;base64,'))
    assert.equal(calls[2].body.backdrop_html, '<div style="width:100%;height:100%;background:#10b981"></div>')
    assert.equal(calls[3].method, 'PUT')
    assert.deepEqual(calls[3].body, {})
  } finally {
    await rm(tmpDir, { recursive: true, force: true })
    if (prevTok === undefined) delete process.env.ATOMHOUSE_TOKEN
    else process.env.ATOMHOUSE_TOKEN = prevTok
  }
})
