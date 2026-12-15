/**
 * A small MCP client for AtomHouse.
 *
 * AtomHouse speaks MCP over one JSON-RPC endpoint. The skill documents the tools; this module
 * makes the calls part of the package instead of asking every agent to re-implement curl.
 * It deliberately has no transport dependency: Node 18's global fetch is enough.
 */

export class McpError extends Error {
  constructor(message, { code = 'mcp_error', status = 0, data = null, cause = null } = {}) {
    super(message)
    this.name = 'McpError'
    this.code = code
    this.status = status
    this.data = data
    if (cause) this.cause = cause
  }
}

/** A tool returned `isError: true`; the text and structured payload are on the error. */
export class McpToolError extends McpError {
  constructor(message, result) {
    super(message, { code: 'tool_error', data: result })
    this.name = 'McpToolError'
    this.result = result
  }
}

const DEFAULT_BASE_URL = 'https://atomhouse.cn'

function endpointFor(baseUrl) {
  return `${baseUrl.replace(/\/+$/, '')}/api/v1/mcp`
}

function textFromResult(result) {
  const content = Array.isArray(result?.content) ? result.content : []
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
}

export class AtomHouseMcp {
  #baseUrl
  #token
  #fetch
  #timeoutMs
  #workspace
  #allowInsecureHttp
  #nextId = 1

  constructor({
    baseUrl = DEFAULT_BASE_URL,
    token = process.env.ATOMHOUSE_TOKEN,
    fetch: fetchImpl = globalThis.fetch,
    timeoutMs = 60_000,
    workspace,
    allowInsecureHttp = false,
  } = {}) {
    if (!baseUrl) throw new Error('baseUrl is required')
    let parsedUrl
    try {
      parsedUrl = new URL(baseUrl)
    } catch {
      throw new Error(`not a URL: ${baseUrl}`)
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('baseUrl must be http:// or https://')
    }
    const isLoopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsedUrl.hostname.toLowerCase())
    if (parsedUrl.protocol === 'http:' && !isLoopback && !allowInsecureHttp) {
      throw new Error(`refusing plaintext http:// for non-local host "${parsedUrl.hostname}" (use https:// or allowInsecureHttp: true)`)
    }
    if (!token) {
      throw new McpError(
        'an AtomHouse token is required; set ATOMHOUSE_TOKEN or pass { token }',
        { code: 'unauthenticated' },
      )
    }
    if (typeof fetchImpl !== 'function') {
      throw new Error('this Node version has no fetch; use Node 18 or pass { fetch }')
    }
    this.#baseUrl = baseUrl
    this.#token = token
    this.#fetch = fetchImpl
    this.#timeoutMs = timeoutMs
    this.#workspace = workspace
    this.#allowInsecureHttp = allowInsecureHttp
  }

  get endpoint() {
    return endpointFor(this.#baseUrl)
  }

  get workspace() {
    return this.#workspace
  }

  withWorkspace(workspace) {
    return new AtomHouseMcp({
      baseUrl: this.#baseUrl,
      token: this.#token,
      fetch: this.#fetch,
      timeoutMs: this.#timeoutMs,
      workspace,
      allowInsecureHttp: this.#allowInsecureHttp,
    })
  }

  async #rpc(method, params = {}) {
    const id = this.#nextId++
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs)
    let response
    try {
      response = await this.#fetch(this.endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.#token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: controller.signal,
      })
    } catch (error) {
      throw new McpError(
        error?.name === 'AbortError'
          ? `MCP request timed out after ${this.#timeoutMs}ms`
          : `MCP request failed: ${error?.message ?? error}`,
        { code: 'transport_error', cause: error },
      )
    } finally {
      clearTimeout(timer)
    }

    const raw = await response.text()
    let body
    try {
      body = raw ? JSON.parse(raw) : null
    } catch (error) {
      throw new McpError(
        `MCP returned non-JSON (${response.status}): ${raw.slice(0, 300)}`,
        { code: 'bad_response', status: response.status, cause: error },
      )
    }
    if (!response.ok) {
      const message = body?.error?.message || body?.message || `MCP request failed (${response.status})`
      throw new McpError(message, {
        code: body?.error?.code || 'http_error',
        status: response.status,
        data: body,
      })
    }
    if (body?.error) {
      throw new McpError(body.error.message || 'MCP error', {
        code: body.error.code || 'rpc_error',
        data: body.error.data ?? null,
      })
    }
    return body?.result
  }

  /** MCP handshake. AtomHouse does not require it, but clients that speak MCP usually do. */
  async initialize({ clientName = 'atomhouse-skill', clientVersion = '0.1.7' } = {}) {
    return this.#rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: clientName, version: clientVersion },
    })
  }

  /** All tools and their input schemas. */
  async tools() {
    const result = await this.#rpc('tools/list')
    return result?.tools ?? []
  }

  /**
   * Call one tool.
   *
   * `workspace` is merged into the arguments unless the caller already set it. That mirrors
   * AtomHouse's rule: the workspace is an argument on each call, not part of the credential.
   */
  async call(name, args = {}, { workspace = this.#workspace, throwOnToolError = true } = {}) {
    if (!name || typeof name !== 'string') throw new Error('tool name is required')
    const arguments_ = { ...args }
    if (workspace && arguments_.workspace === undefined) arguments_.workspace = workspace
    const result = await this.#rpc('tools/call', { name, arguments: arguments_ })
    if (result?.isError && throwOnToolError) {
      throw new McpToolError(textFromResult(result) || 'the tool returned an error', result)
    }
    return result
  }

  /** Return just the structured payload of a tool call. */
  async callStructured(name, args = {}, options = {}) {
    const result = await this.call(name, args, options)
    return result?.structuredContent ?? result
  }

  /** `bootstrap` is account-level; it is the one call that does not need a workspace. */
  async bootstrap({ workspace } = {}) {
    return this.callStructured('bootstrap', workspace ? { workspace } : {})
  }
}

export { textFromResult }
