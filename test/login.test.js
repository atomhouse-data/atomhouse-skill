import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { test } from 'node:test'

function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/atomhouse-skill.js', ...args], {
      env: { ...process.env, ...env },
      cwd: new URL('..', import.meta.url).pathname,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

test('login prints the browser link, waits for approval, and stores the token', async () => {
  let polls = 0
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d })
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      if (req.url === '/api/v1/auth/device') {
        res.end(JSON.stringify({
          device_code: 'dev-test',
          user_code: 'ABCD-EFGH',
          verification_uri_complete: 'http://example.test/app/#/device?code=ABCD-EFGH',
          expires_in: 60,
        }))
        return
      }
      if (req.url === '/api/v1/auth/device/token') {
        polls += 1
        res.end(JSON.stringify({ status: 'approved', access_token: 'atomhouse_sess_test' }))
        return
      }
      res.statusCode = 404
      res.end('{}')
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'atomhouse-login-'))
  try {
    const { port } = server.address()
    const first = await run(
      ['login', '--base-url', `http://127.0.0.1:${port}`, '--account', 'test'],
      { ATOMHOUSE_CONFIG_DIR: root },
    )
    assert.equal(first.code, 0, first.stderr)
    assert.match(first.stdout, /点击这里打开 AtomHouse 授权/)
    assert.doesNotMatch(first.stdout, /dev-test/)
    assert.equal(polls, 0)
    const result = await run(
      ['login', '--wait', '--base-url', `http://127.0.0.1:${port}`, '--account', 'test'],
      { ATOMHOUSE_CONFIG_DIR: root },
    )
    assert.equal(result.code, 0, result.stderr)
    assert.match(result.stdout, /http:\/\/example\.test\/app\/#\/device\?code=ABCD-EFGH/)
    assert.match(result.stdout, /ABCD-EFGH/)
    assert.doesNotMatch(result.stdout, /atomhouse_sess_test/)
    assert.equal(polls, 1)
    assert.equal(
      await readFile(path.join(root, 'credentials', 'test.token'), 'utf8'),
      'atomhouse_sess_test\n',
    )
  } finally {
    server.close()
    await rm(root, { recursive: true, force: true })
  }
})
