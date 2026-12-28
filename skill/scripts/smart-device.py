"""Example lamp for a trusted development machine. Use hardware key storage on a device."""
import argparse
import base64
import json
import os
import random
from contextlib import closing
from pathlib import Path
import time
from urllib.parse import urlsplit

import qrcode
import requests
import websocket
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def renewal_deadline(ttl):
    # Keep the previous short-token behavior on older servers.
    margin = random.uniform(1800, 3600) if ttl >= 7200 else min(60, ttl / 2)
    return time.monotonic() + ttl - margin


class Expired(Exception):
    pass


def check_status(status, expected, authenticated):
    if status == expected:
        return
    if status == 401 and authenticated:
        raise Expired()
    if status in (408, 429) or 500 <= status < 600:
        raise ConnectionError()
    raise SystemExit(f"HTTP {status}. Check the device binding and configuration.")


def run_device(api, base, device_id, key, session, once):
    renew = renewal_deadline(session["expires_in"]) if session else 0
    delay = 1
    on = False

    def sync(state):
        nonlocal on
        target = state["desired"].get("on")
        if isinstance(target, bool) and target != on:
            on = target
            print("Lamp", "on" if on else "off", flush=True)
            api("PUT", "/iot/state", {"on": on}, session["access_token"])

    while True:
        try:
            if time.monotonic() >= renew:
                challenge = api("GET", "/iot/challenge/" + device_id)["challenge"]
                if not challenge.startswith("atomhouse:refresh:" + device_id + ":"):
                    raise SystemExit("Unexpected challenge")
                session = api("POST", "/iot/token", {"device_id": device_id,
                              "signature": encode(key.sign(challenge.encode("ascii")))})
                renew = renewal_deadline(session["expires_in"])
            token = session["access_token"]
            sync(api("PUT", "/iot/state", {"on": on}, token))
            if once:
                return
            with closing(websocket.create_connection(
                "ws" + base[4:] + "/iot/realtime", timeout=12, redirect_limit=0,
                header={"Authorization": "Bearer " + token},
            )) as ws:
                check_status(ws.status, 101, True)
                # The server pings every 20 seconds. recv_data replies automatically.
                ws.settimeout(45)
                while time.monotonic() < renew:
                    opcode, data = ws.recv_data(control_frame=True)
                    if opcode == websocket.ABNF.OPCODE_CLOSE:
                        raise ConnectionError()
                    if opcode == websocket.ABNF.OPCODE_TEXT:
                        sync(json.loads(data))
                    else:
                        delay = 1
            continue
        except Expired:
            renew = 0
        except websocket.WebSocketBadStatusException as exc:
            if exc.status_code == 401:
                renew = 0
            elif exc.status_code not in (408, 429) and exc.status_code < 500:
                raise SystemExit(f"WebSocket HTTP {exc.status_code}. Check device access.")
        except (OSError, websocket.WebSocketException):
            pass
        if once and delay >= 8:
            raise SystemExit("Sync unavailable. Retry on next wake.")
        time.sleep(random.uniform(delay / 2, delay))
        delay = min(60, delay * 2)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("origin")
    parser.add_argument("workspace")
    parser.add_argument("app")
    parser.add_argument("--once", action="store_true", help="Sync once on wake and exit")
    parser.add_argument("--name", default="Demo lamp")
    parser.add_argument("--identity", type=Path, default=Path.home() / ".atomhouse-lamp.json")
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    url = urlsplit(origin)
    if not url.hostname or url.username or url.password or url.query or url.fragment or url.path:
        parser.error("Use a fixed API origin")
    if url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost")):
        parser.error("HTTPS required")
    base = origin + "/api/v1"
    scope = [origin, args.workspace, args.app]
    path = args.identity
    os.umask(0o077)

    def api(method, route, data=None, token=None):
        headers = {"Authorization": "Bearer " + token} if token else {}
        response = requests.request(method, base + route, json=data, headers=headers,
                                    allow_redirects=False, timeout=12)
        check_status(response.status_code, 200, bool(token))
        return response.json()

    if path.exists():
        if path.is_symlink() or path.stat().st_mode & 0o077:
            raise SystemExit("Use a private identity file with mode 0600.")
        identity = json.loads(path.read_text())
        if identity["scope"] != scope:
            raise SystemExit("Choose a separate --identity for this app.")
        key = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(identity["seed"]))
        device_id = identity["id"]
        session = None
    else:
        key = Ed25519PrivateKey.generate()
        pair = api("POST", f"/workspaces/{args.workspace}/apps/{args.app}/iot/pair", {"name": args.name})
        device_id = pair["device_id"]
        link = pair["verification_uri_complete"]
        if not link.startswith(origin + "/app/#/pair?code="):
            raise SystemExit("Unexpected verification origin")
        qr = qrcode.QRCode(border=3)
        qr.add_data(link)
        qr.print_ascii(invert=True)
        print(link, pair["user_code"], flush=True)
        seed = key.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                                 serialization.NoEncryption())
        public = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        secret = pair["device_code"]
        claim = {"device_code": secret, "public_key": encode(public),
                 "signature": encode(key.sign(("atomhouse:pair:" + secret).encode()))}
        # Persist before claiming so a lost response can be recovered via challenge.
        with path.open("x") as file:
            json.dump({"scope": scope, "id": device_id, "seed": seed.hex()}, file)
        deadline = time.monotonic() + pair["expires_in"]
        while time.monotonic() < deadline:
            time.sleep(pair["interval"])
            session = api("POST", "/iot/claim", claim)
            if session["status"] == "approved":
                break
            if session["status"] == "denied":
                path.unlink()
                raise SystemExit("Pairing declined")
        else:
            path.unlink()
            raise SystemExit("Pairing expired")

    print("Device", device_id, flush=True)
    run_device(api, base, device_id, key, session, args.once)


if __name__ == "__main__":
    main()
