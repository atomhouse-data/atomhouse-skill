import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { AtomHouseMcp, McpError, McpToolError } from '../src/index.js'

async function withServer(handler, fn) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await fn(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => resolve(JSON.parse(body)))
  })
}

test('tools/list uses bearer auth and returns schemas', async () => {
  await withServer(async (req, res) => {
    assert.equal(req.url, '/api/v1/mcp')
    assert.equal(req.headers.authorization, 'Bearer test-token')
    const rpc = await readBody(req)
    assert.equal(rpc.method, 'tools/list')
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { tools: [{ name: 'bootstrap' }] } }))
  }, async (baseUrl) => {
    const client = new AtomHouseMcp({ baseUrl, token: 'test-token' })
    assert.deepEqual(await client.tools(), [{ name: 'bootstrap' }])
  })
})

test('workspace is injected once and structured content is returned', async () => {
  await withServer(async (req, res) => {
    const rpc = await readBody(req)
    assert.equal(rpc.params.name, 'list_tables')
    assert.equal(rpc.params.arguments.workspace, 'acme')
    assert.equal(rpc.params.arguments.app, 'shop')
    res.end(JSON.stringify({
      jsonrpc: '2.0',
      id: rpc.id,
      result: {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { tables: ['orders'] },
        isError: false,
      },
    }))
  }, async (baseUrl) => {
    const client = new AtomHouseMcp({ baseUrl, token: 'test-token', workspace: 'acme' })
    assert.deepEqual(await client.callStructured('list_tables', { app: 'shop' }), { tables: ['orders'] })
  })
})

test('tool errors become McpToolError unless disabled', async () => {
  await withServer(async (req, res) => {
    const rpc = await readBody(req)
    res.end(JSON.stringify({
      jsonrpc: '2.0',
      id: rpc.id,
      result: {
        content: [{ type: 'text', text: 'name already exists' }],
        structuredContent: { code: 'conflict' },
        isError: true,
      },
    }))
  }, async (baseUrl) => {
    const client = new AtomHouseMcp({ baseUrl, token: 'test-token' })
    await assert.rejects(() => client.call('create_app', { name: 'x' }), McpToolError)
    const result = await client.call('create_app', { name: 'x' }, { throwOnToolError: false })
    assert.equal(result.isError, true)
  })
})

test('JSON-RPC errors carry the server code', async () => {
  await withServer(async (req, res) => {
    const rpc = await readBody(req)
    res.statusCode = 401
    res.end(JSON.stringify({
      jsonrpc: '2.0',
      id: rpc.id,
      error: { code: 'unauthenticated', message: 'authentication required' },
    }))
  }, async (baseUrl) => {
    const client = new AtomHouseMcp({ baseUrl, token: 'bad' })
    await assert.rejects(() => client.tools(), (error) => {
      assert.ok(error instanceof McpError)
      assert.equal(error.code, 'unauthenticated')
      assert.equal(error.status, 401)
      return true
    })
  })
})

test('AtomHouseMcp rejects non-local http:// unless allowInsecureHttp is true', () => {
  assert.throws(
    () => new AtomHouseMcp({ baseUrl: 'http://evil.example.com', token: 't' }),
    /plaintext http:\/\//,
  )
  assert.doesNotThrow(
    () => new AtomHouseMcp({ baseUrl: 'http://127.0.0.1:8080', token: 't' }),
  )
  assert.doesNotThrow(
    () => new AtomHouseMcp({ baseUrl: 'http://evil.example.com', token: 't', allowInsecureHttp: true }).withWorkspace('ws'),
  )
})
