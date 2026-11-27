#!/usr/bin/env python3
"""Upload the Pendis BAZNAS API Worker (baznas/worker/api.js) to Cloudflare. Stdlib only, no wrangler.

    python3 baznas/scripts/deploy_worker.py

Uploads the Worker, binds the D1 database "baznas", sets the AUTH_SECRET secret, turns on the workers.dev address and
attaches the custom domain from worker/api.jsonc. Run `python -m app.migrate` (in backend/) first when the schema changed:
the Worker does not migrate the database, it only reads and writes it.

Reads CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and (optional) INTERNAL_TOKEN from for-fun/.env. AUTH_SECRET is
INTERNAL_TOKEN, or the SHA-256 of the Cloudflare token, the same value the Vercel backend used, so signed-in sessions survive the move.
The token needs Account > Workers Scripts > Edit and Zone > Zone > Read (and Zone > DNS > Edit for the domain's record).
"""
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT.parent / ".env"
BASE = "https://api.cloudflare.com/client/v4"


def load_env():
    if not ENV_FILE.exists():
        return
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def api(method, path, token, body=None):
    req = urllib.request.Request(
        f"{BASE}{path}", method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "baznas-deploy/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(res.read())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read())
        except Exception:
            return {"success": False, "errors": [{"message": f"HTTP {e.code}"}]}


def need(payload, what):
    if not payload.get("success"):
        sys.exit(f"{what} failed: " + "; ".join(e.get("message", "?") for e in payload.get("errors", [])))
    return payload["result"]


def read_config():
    text = (ROOT / "worker" / "api.jsonc").read_text(encoding="utf-8")
    return json.loads("\n".join(l for l in text.splitlines() if not l.strip().startswith("//")))


def main():
    load_env()
    token, account = os.environ.get("CLOUDFLARE_API_TOKEN"), os.environ.get("CLOUDFLARE_ACCOUNT_ID")
    if not token or not account:
        sys.exit("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in for-fun/.env")
    cfg = read_config()
    code = (ROOT / "worker" / cfg["main"]).read_text(encoding="utf-8")
    bindings = [{"type": "d1", "name": cfg["d1"]["binding"], "id": cfg["d1"]["id"]}]
    bindings += [{"type": "plain_text", "name": k, "text": v} for k, v in cfg.get("vars", {}).items()]
    metadata = {"main_module": cfg["main"], "compatibility_date": cfg["compatibility_date"], "bindings": bindings, "keep_bindings": ["secret_text"]}

    boundary = uuid.uuid4().hex
    body = b""
    for name, filename, ctype, content in [("metadata", None, "application/json", json.dumps(metadata)),
                                           (cfg["main"], cfg["main"], "application/javascript+module", code)]:
        disp = f'form-data; name="{name}"' + (f'; filename="{filename}"' if filename else "")
        body += f"--{boundary}\r\nContent-Disposition: {disp}\r\nContent-Type: {ctype}\r\n\r\n{content}\r\n".encode()
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        f"{BASE}/accounts/{account}/workers/scripts/{cfg['name']}", data=body, method="PUT",
        headers={"Authorization": f"Bearer {token}", "Content-Type": f"multipart/form-data; boundary={boundary}", "User-Agent": "baznas-deploy/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            payload = json.loads(res.read())
    except urllib.error.HTTPError as e:
        sys.exit(f"Deploy failed: HTTP {e.code}\n{e.read().decode('utf-8', 'replace')[:600]}")
    if not payload.get("success"):
        sys.exit(f"Deploy failed: {payload.get('errors')}")
    print(f"Deployed worker '{cfg['name']}' ({len(code)} bytes).")

    secret = os.environ.get("INTERNAL_TOKEN") or hashlib.sha256(token.encode()).hexdigest()
    need(api("PUT", f"/accounts/{account}/workers/scripts/{cfg['name']}/secrets", token,
             {"name": "AUTH_SECRET", "text": secret, "type": "secret_text"}), "Setting AUTH_SECRET")
    print("Secret AUTH_SECRET set on the Worker.")

    need(api("POST", f"/accounts/{account}/workers/scripts/{cfg['name']}/subdomain", token, {"enabled": True}), "Turning on workers.dev")
    sub = need(api("GET", f"/accounts/{account}/workers/subdomain", token), "Reading the workers.dev subdomain")["subdomain"]
    url = f"https://{cfg['name']}.{sub}.workers.dev"

    host = (cfg.get("domain") or "").strip().lower()
    public = url
    if host:
        # the zone is the longest suffix of the host that is a zone in this account (api-baznas.situs.id -> situs.id)
        parts, zone = host.split("."), None
        for i in range(len(parts) - 1):
            found = need(api("GET", f"/zones?name={'.'.join(parts[i:])}&account.id={account}", token), "Looking up the zone")
            if found:
                zone = found[0]
                break
        if not zone:
            sys.exit(f"No Cloudflare zone for {host} in this account")
        need(api("PUT", f"/accounts/{account}/workers/domains", token,
                 {"hostname": host, "service": cfg["name"], "zone_id": zone["id"], "environment": "production"}), f"Attaching {host}")
        public = f"https://{host}"
    (ROOT / "worker" / "api-url.txt").write_text(public + "\n", encoding="utf-8")
    print(f"API: {public}" + (f"  (also {url})" if public != url else ""))


if __name__ == "__main__":
    main()
