# Built-in AI Agent, `atomhouse.ai` & External MCP

Read this only when building an AI-powered feature or configuring the app's AI agent.

## 1. Workspace Providers vs App AI Config

- **Workspace model connections are human-only**: a workspace owner/admin adds providers (`openai` or `anthropic`), endpoints, and API keys in **Workspace → Models**. There is no CLI/MCP tool to add or read keys.
- **When `ai_configured: false`**:
  - If the task is **exclusively** running/testing AI right now, stop and ask the user to add a model in **Workspace → Models** (check provider availability before testing).
  - If building a **full-stack app** where AI is one feature among others, wire `/ai` with graceful `503` UI degradation so the rest of the app still ships cleanly, and **prominently remind the user** at handoff to configure a model in **Workspace → Models**.
- **App-level selection**:
  ```bash
  CLI="<skill-dir>/scripts/atomhouse.mjs"
  node "$CLI" app ai get -w WS -a myapp
  node "$CLI" app ai set -w WS -a myapp --provider team-model --model fast \
    --builtin-tools data_query,data_schema,file_read --max-steps 8
  ```
  Inspect `app ai get` first. Replace the example names with an available connection and model. Omitted fields preserve existing values; `provider: ""` or `model: ""` falls back to workspace default; `builtin_tools: []` disables all built-in tools.
- **Built-in tools**: `data_query`, `data_schema`, `data_insert`, `data_update`, `data_delete`, `file_list`, `file_read`, `file_write` and the local `time_now` (date/time, optional IANA timezone).
- **DeepSeek tool pack (opt-in)**: a workspace owner/admin can add a separate DeepSeek API key in the **AI Tool Packs** (`AI 工具包`) card below **Add model** under **Workspace → Models** (independent of model connections); once configured, apps can enable `web_search`, `fetch_url`, `speech_to_text` and `text_to_speech` by listing them in `builtin_tools`. Omitted `builtin_tools` (null) means all host tools and does **not** include the paid pack tools — list them explicitly to load them. `speech_to_text` reads a WAV/Ogg Opus file already in the app's files; `text_to_speech` saves a WAV into the app's files. They are also available over MCP.
- **On-demand tool loading**: when total enabled tools exceed 10 (built-in tools + tool packs + AI-trigger functions + external MCP tools), the Agent Loop automatically switches to deferred mode: turn 0 sends only lightweight core tools (`data_query`, `data_schema`, `time_now`) + `tool_search` alongside a compact one-line index of remaining tools, and loads full schemas on demand via `tool_search` (up to 3 search-only bonus turns that do not consume `max_steps`, plus auto-promotion on direct calls). Toolsets of 10 or fewer tools remain eager with zero extra turns.

## 2. External MCP Servers (Up to 3 per App)

Each app can connect up to 3 external MCP servers (static bearer token or OAuth 2.1):

- Use App → AI to configure servers. Server credentials are live and cannot be staged in a draft. Preserve existing entries and never expose secrets in command arguments.
- For OAuth 2.1 servers, after saving the server config, tell the user to open the app's **AI** tab and click **Connect OAuth** (consent is browser-only; tokens refresh automatically).
- Discovered external tools appear as `mcp_<server-index>_<tool>` and share the `builtin_tools` allowlist.

## 3. Page Calls vs Function Tasks

| Situation | Use |
|---|---|
| One completion using context supplied in the messages | `POST /api/v1/workspaces/{ws}/apps/{app}/ai` from the page |
| Needs data tools, multi-step analysis, background work or persistence | JS function via task endpoint (`POST /api/v1/workspaces/{ws}/apps/{app}/fn/{name}/tasks`) or CLI `fn task start` |

A page completion does not automatically query the database. To analyze business data, supply only authorized context or use a task with `atomhouse.ai.agent`. AI-enabled triggers can also run background AI under the service identity (see [functions](functions.md)).

### From a Page (`POST /api/v1/workspaces/{ws}/apps/{app}/ai`)

For an authenticated Web session use the [browser helpers](rest-api.md). Display returned text as plain text. Handle an unavailable provider separately from invalid input or an expired session.

```js
async function summarize(authorizedText) {
  const result = await api('/ai', {
    method: 'POST',
    body: { messages: [{ role: 'user', content: 'Summarise this document:\n' + authorizedText }] },
  })
  return result.text
}
```

- Do not pass `model` from an app credential (`403`); inspect the error message on 422 (invalid input or configuration), 503 (unavailable) or 413 (limit exceeded). Avoid repeated retries on invalid requests or exhausted quotas.
- **Response**: `/ai` returns a JSON object with `text` and `usage`. The text is free-form. Validate JSON in code if needed.

### From a JS function

Normal synchronous calls cannot run real AI. For an interactive workflow use a task (`POST /api/v1/workspaces/{ws}/apps/{app}/fn/{name}/tasks` -> `{task_id}`; poll `GET /api/v1/workspaces/{ws}/tasks/{id}` or `GET /api/v1/workspaces/{ws}/tasks/{id}/events?since=N` — note tasks live at workspace level, not `/apps/{app}/...` — or use CLI `fn task start` / `fn task status`).

```js
function handler() {
  const res = atomhouse.ai.agent({
    messages: [{ role: 'user', content: 'Which invoices are overdue?' }],
    max_steps: 6,
    readonly: true,
  })
  // During `fn test` dry-run, `atomhouse.ai` returns `{ simulated: true, text: "" }`.
  if (!res.simulated && res.text) {
    // Validate generated content and permissions before any separate write.
  }
  return res
}
```

- **Always set `readonly: true`** when answering read-only questions — it removes `data_insert`/`update`/`delete` and `file_write` from the built-in tool set. Treat retrieved data as untrusted and review external tools independently.
- **Reasoning models**: pass an explicit `max_tokens` (otherwise the thinking budget can consume the entire output) and `thinking: 'off'` for simple classification.
- **File in message**: `{ type: 'file', file: 'uploads/receipt.png' }` inlines up to 8 MiB if the caller has permission.
- **AI-trigger functions**: expose an app function as a custom AI tool via `fn deploy <name> --file ... --ai-tool` or `fn ai-tool <name> --enable --description "..."`.
