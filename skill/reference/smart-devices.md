# Smart devices with AtomHouse

Use one existing workspace and app. No mobile app, Web site or OAuth domain is required. An app manager enables pairing. The person with the device needs an active account, workspace membership and an app role. Pairing uses the AtomHouse console. Agent authorization at /api/v1/auth/device is a separate flow.

## Manage devices

The console and Node.js CLI work without Python. For real hardware, enable access below and follow the [firmware protocol](#firmware-protocol). Do not install demo dependencies during Skill setup or routine device management.

Set `CLI="<skill-dir>/scripts/atomhouse.mjs"`. Open App settings → Connected platforms → Smart devices or use the management CLI on a trusted development machine.

```sh
node "$CLI" app iot get -w home -a lights
node "$CLI" app iot enable -w home -a lights
```

## Optional Python lamp demo

If you have no hardware, [smart-device.py](../scripts/smart-device.py) acts as a lamp on a trusted computer or Raspberry Pi. It pairs with its own device key and prints state changes. Only this example needs Python 3 and the packages below. Run it from a separate working directory with the absolute CLI path set above. Replace the HTTPS origin, workspace and app with your own.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install cryptography requests qrcode websocket-client
.venv/bin/python "$(dirname "$CLI")/smart-device.py" https://atomhouse.cn home lights
```

Scan the terminal QR code with a phone, sign in on the trusted AtomHouse site and check the app and code before confirming. Alternatively open /app/#/pair and type the eight characters. Only approve a device in your possession. The displayed name is supplied by the device. Keep the device online until it claims the binding. On the account tokens page, open My smart devices to inspect, control or unpair it.

```sh
node "$CLI" app iot list -w home -a lights
node "$CLI" app iot desired -w home -a lights --id DEVICE_ID --json '{"on":true}'
```

The demo uses WebSocket snapshots and reconnects automatically. Add `--once` to sync over HTTPS with bounded retries and exit. The demo simulates a lamp in the terminal. It prints a state change and reports it back. Use Ctrl+C to stop. Restart with the same arguments to reauthenticate. The demo keeps its key and device ID in ~/.atomhouse-lamp.json with mode 0600. Use a distinct --identity path per device. If pairing was interrupted before approval, retry with a fresh identity after the old request expires. If already bound, preserve the key until unpaired.

## Firmware protocol

For the relative HTTPS routes below, prefix the fixed API origin and `/api/v1` once. The WSS route includes that prefix already. Verify TLS and avoid redirects. Use JSON and unpadded base64url for raw binary values. Keep the private key and device_code secret. Never put either in QR codes, URLs or logs.

1. Generate a unique Ed25519 keypair locally. On ESP32/Arduino use a maintained Ed25519 implementation, protected persistent storage and an HTTPS client that validates the server certificate. Use a separate key for each device. A serial console can display the link and code during development.
2. POST /workspaces/{ws}/apps/{app}/iot/pair with `{"name":"Lamp"}`. Store device_id with the key. Show verification_uri_complete as a QR plus user_code as text. Validate the link origin against the configured deployment. The pairing window is 600 seconds. The private device_code stays on the device.
3. Every 5 seconds POST /iot/claim with device_code, public_key (32 raw bytes before encoding) and signature (64 raw bytes before encoding). Sign the UTF-8 string `atomhouse:pair:` followed by the exact device_code. Status pending means wait. Stop on denied or expiry. On approved keep access_token in memory. Use expires_in (currently 86400 seconds) to schedule renewal. Claim is single-use. After a lost response, try the renewal flow with the saved device_id.
4. On each issuance choose a random renewal time 30–60 minutes before expiry. For legacy one-hour tokens use a one-minute margin. Authenticate on reboot. Sleeping devices can wait until the next wake and sync on demand with `--once`. GET /iot/challenge/{device_id}. Check the prefix `atomhouse:refresh:{device_id}:`, then sign the entire returned challenge string. POST /iot/token with device_id and signature. Each successful exchange consumes the challenge and replaces the old token. Reconnect sockets with the new token. On network errors, HTTP 408, 429 or 5xx, retry with jittered exponential backoff capped at 60 seconds. Fetch a fresh challenge if the token response was lost. On state or socket HTTP 401 reauthenticate. Stop on challenge or token rejection.

## State and control

Use `Authorization: Bearer <access_token>` for the following endpoints. No cookies or query tokens. These credentials cannot access ordinary tables, functions, other devices or account administration.

- GET /iot/state returns device_id, desired and revision. PUT /iot/state with a JSON object replaces the latest reported state and returns the same response shape. Keep each state under 8192 bytes. The server determines the device from the credential.
- WSS /api/v1/iot/realtime uses the same handshake header. The server sends the initial snapshot and checks for revision changes and revocation every five seconds. Reply to protocol pings. Use HTTPS PUT for reports. On reconnect reconcile the latest snapshot. Intermediate states may be coalesced. Use idempotent target values, never one-shot operations.
- The owner and app managers can see reported state and replace desired state. Validate allowed fields, types and physical limits in firmware. Never interpret device state as executable code. The console shows activity in the last minute, not a guaranteed live connection.
- `app iot disable` stops pairing, clears pending requests and invalidates tokens. Bindings remain so devices can authenticate again when enabled. `app iot unbind --id DEVICE_ID` deletes the binding and stored state. Re-pairing requires new Web approval.

This first version stores only the latest state. It does not provide MQTT, offline command queues, historical telemetry or factory provisioning.
