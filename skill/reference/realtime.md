# Realtime updates and collaboration

| Need | Use | Recovery |
|---|---|---|
| Persistent orders, messages or inventory | Write through the [runtime API](rest-api.md), then subscribe to an authorized table | Fetch the current rows after reconnecting |
| Presence, cursor position or game state | Join an in-memory room | Rejoin and reconcile its latest state |
| Restricted rows or columns | Refresh authorized REST reads | Keep policies intact |
| A paired device's desired state | [Device state and control](smart-devices.md#state-and-control) | Renew the device session and reconcile state |

Use the app socket below for a signed-in Web session. A native app or Mini Program uses its own authenticated transport. Keep tokens out of URLs. Close the socket on logout and discard stale private state.

## Live Updates over WebSocket

```js
const ws = new WebSocket(
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/workspaces/${WS}/apps/${APP}/realtime`
)
ws.onopen = () => ws.send(JSON.stringify({ op: 'subscribe', app: APP, table: 'messages', filter: { room_id: 7 } }))
// Server sends: {op:'subscribed',subscription}, {op:'snapshot',rows}, {op:'change',event:{event_id,table,event,before,after}}
// Deduplicate by event_id; re-fetch snapshot on reconnect. Tables with row/column policies cannot subscribe.
```

The snapshot contains row objects. REST row responses are positional arrays. For a filtered view, a change can move a row **out** of the filter without notifying that subscription. If correctness depends on removals, subscribe to the authorized unfiltered table and refresh the scoped view on change. Coalesce rapid refreshes. Never treat a filter as a permission boundary.

On reconnect, subscribe again and reconcile with a fresh read. Ignore events for obsolete subscriptions. To stop one subscription send `{op: "unsubscribe", subscription: id}` with the ID from `subscribed`. Do not retry an authorization error indefinitely.

## High-Frequency Realtime Rooms (Games / Collaboration)

For 10-60Hz multiplayer state (player positions, inputs, cursors, live reactions) **do not write every frame to DuckDB**. Use in-memory rooms on the same WebSocket connection and only persist match results / leaderboards via REST or `fn`:

```js
// On a newly created socket, register both listeners before it opens.
const room = 'match-42' // 1–64 characters in [A-Za-z0-9_:-]
const sendRoom = (op, fields = {}) => ws.send(JSON.stringify({ op, room, ...fields }))
ws.addEventListener('open', () => sendRoom('room_join', { app: APP, meta: { name: 'Alice' } }))
ws.addEventListener('message', ({ data }) => {
  const msg = JSON.parse(data)
  if (msg.room !== room) return
  if (msg.op === 'room_joined') {
    // Restore msg.members and msg.state before sending any updates.
    sendRoom('room_broadcast', { event: 'pos', payload: { x: 120, y: 80 } })
  }
  // Handle room_presence, room_message and room_state in the UI.
})
// When leaving a joined room, call sendRoom('room_leave').
```

Broadcasts go to other members by default (`include_self: true` echoes back). Keep payloads within 4 KB and the rate within 60 messages/s sustained, 120 burst. For shared state, use `sendRoom('room_state', { patch: { phase: 'playing' } })` after joining. A null value deletes a key, `replace: true` replaces the state, and the total limit is 32 KB. Reconcile incoming `state` and `version` on updates and rejoin.

Room names and display names do not prove identity. Keep secrets and private records out of room messages. Verify with two sessions, disconnect one, and confirm the remaining session receives presence changes. Check durable results through the app API after rejoining.
