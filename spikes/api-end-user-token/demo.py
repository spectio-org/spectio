"""End-to-end transcript for the spike: mint tokens, launch the corpus pipeline, poll to the end, refuse, revoke."""
import json, os, sys, time, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(__file__))
import server

ADMIN = "adm_" + os.urandom(8).hex()
srv, store = server.serve(0, ADMIN)
import threading; threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}"


def call(method, path, token=None, body=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read(); code = r.status; hdr = r.headers
    except urllib.error.HTTPError as e:
        raw = e.read(); code = e.code; hdr = e.headers
    out = json.loads(raw) if raw else {}
    shown = {k: (v[:12] + "…" if k == "token" else v) for k, v in out.items()} if isinstance(out, dict) else out
    print(f"  {method} {path} -> {code} {json.dumps(shown)}" + (f"   [WWW-Authenticate: {hdr['WWW-Authenticate']}]" if hdr.get("WWW-Authenticate") else ""))
    return code, out


print("1. WES service-info (no auth) advertises how to authenticate")
_, si = call("GET", "/ga4gh/wes/v1/service-info")
assert si["auth_instructions_url"]
print("2. Admin mints a launch+read token (returned once) and a read-only token")
_, full = call("POST", "/api/v1/tokens", ADMIN, {"name": "galaxy-tool", "owner": "alice", "scopes": ["runs:launch", "runs:read"]})
_, ro = call("POST", "/api/v1/tokens", ADMIN, {"name": "dashboard", "owner": "alice", "scopes": ["runs:read"]})
call("POST", "/api/v1/tokens", ADMIN, {"name": "too-long", "scopes": ["runs:read"], "expires_in_s": 400 * 86400})
call("POST", "/api/v1/tokens", ADMIN, {"name": "too-wide", "scopes": ["gates:decide"]})
print("3. At rest: only a SHA-256 digest, never the token")
rows = store.db.execute("select hash from tokens").fetchall()
assert all(full["token"] not in r[0] and len(r[0]) == 64 for r in rows)
print(f"  stored hash of token 1: {rows[0][0][:16]}…  (token string absent from every column: {not any(full['token'] in str(c) for r in store.db.execute('select * from tokens') for c in r)})")
print("4. Refusals")
call("POST", "/api/v1/runs", ro["token"], {})                 # 403 missing scope
call("POST", "/api/v1/runs", None, {})                        # 401 no token
call("POST", "/api/v1/runs", "spt_forged", {})                # 401 unknown token
print("5. Launch the synthetic Nextflow pipeline with the full token and poll to the end")
code, run = call("POST", "/api/v1/runs", full["token"], {})
t0 = time.time()
while True:
    _, st = call("GET", f"/api/v1/runs/{run['id']}", ro["token"])   # the read-only token polls
    if st["state"] not in ("QUEUED", "RUNNING"):
        break
    time.sleep(4)
print(f"  final state {st['state']} after {time.time() - t0:.0f}s")
print("6. Revoke the launch token; it stops working at once, the read token still works")
call("DELETE", f"/api/v1/tokens/{full['id']}", ADMIN)
call("POST", "/api/v1/runs", full["token"], {})               # 401
call("GET", f"/api/v1/runs/{run['id']}", ro["token"])
print("7. Token metadata (no secret): last-used time and IP")
_, lst = call("GET", "/api/v1/tokens", ADMIN)
sys.exit(0 if st["state"] == "COMPLETE" else 1)
