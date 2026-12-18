"""Throwaway Spectio stand-in for spike G2-SPIKE-API-TOKEN (stdlib only, no product code).

Proves the smallest end-user token slice of docs/specs/authentication-and-access.md §3:
  personal access token = opaque, shown once, SHA-256 at rest, scoped (runs:launch, runs:read), revocable, max 1 year,
  last-used time and IP recorded.
Endpoints:
  POST   /api/v1/tokens        admin (server key)     -> {id, token, scopes, expires_at}; token is returned once
  DELETE /api/v1/tokens/{id}   admin (server key)     -> revoke
  GET    /api/v1/tokens        admin (server key)     -> list (no secret, no hash)
  POST   /api/v1/runs          scope runs:launch      -> 202 {id, state}; launches the synthetic Nextflow corpus pipeline
  GET    /api/v1/runs/{id}     scope runs:read        -> {id, state, ...}; owner only
  GET    /ga4gh/wes/v1/service-info   no auth         -> WES 1.1 ServiceInfo stub with auth_instructions_url
"""
import hashlib, json, os, re, secrets, sqlite3, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PIPELINE = os.path.join(ROOT, "tests/pipelines/synthetic/nextflow/main.nf")
SCOPES = {"runs:read", "runs:launch"}  # the smallest slice; gates:decide etc. come later
MAX_LIFE_S = 365 * 86400
PREFIX = "spt_"
NOW = lambda: int(time.time())


def digest(token):  # high-entropy random token: an unsalted SHA-256 is enough (no password stretching needed)
    return hashlib.sha256(token.encode()).hexdigest()


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.lock = threading.Lock()
        self.db.execute("""create table if not exists tokens(id text primary key, name text, owner text, hash text unique,
            scopes text, expires_at int, revoked_at int, last_used_at int, last_ip text)""")
        self.db.execute("create table if not exists runs(id text primary key, owner text, state text, workdir text)")

    def create(self, name, owner, scopes, life_s):
        tid, tok = "tok_" + secrets.token_hex(4), PREFIX + secrets.token_urlsafe(32)
        with self.lock:
            self.db.execute("insert into tokens values(?,?,?,?,?,?,NULL,NULL,NULL)",
                            (tid, name, owner, digest(tok), " ".join(sorted(scopes)), NOW() + life_s))
            self.db.commit()
        return tid, tok

    def lookup(self, token, ip):
        with self.lock:
            r = self.db.execute("select id,owner,scopes,expires_at,revoked_at from tokens where hash=?", (digest(token),)).fetchone()
            if not r or r[4] or r[3] < NOW():
                return None
            self.db.execute("update tokens set last_used_at=?, last_ip=? where id=?", (NOW(), ip, r[0]))
            self.db.commit()
        return {"id": r[0], "owner": r[1], "scopes": set(r[2].split())}

    def revoke(self, tid):
        with self.lock:
            n = self.db.execute("update tokens set revoked_at=? where id=? and revoked_at is null", (NOW(), tid)).rowcount
            self.db.commit()
        return n

    def list(self):
        with self.lock:
            rows = self.db.execute("select id,name,owner,scopes,expires_at,revoked_at,last_used_at,last_ip from tokens").fetchall()
        k = ("id", "name", "owner", "scopes", "expires_at", "revoked_at", "last_used_at", "last_ip")
        return [dict(zip(k, r)) for r in rows]


def make_handler(store, admin_key, base_url):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a): pass

        def send(self, code, body, headers=None):
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        def bearer(self):
            h = self.headers.get("Authorization", "")
            return h[7:] if h.lower().startswith("bearer ") else None

        def principal(self, need):
            """Return the token record, or send 401 (no/unknown/revoked/expired token) or 403 (missing scope) and return None."""
            tok = self.bearer()
            who = store.lookup(tok, self.client_address[0]) if tok and tok.startswith(PREFIX) else None
            if not who:
                self.send(401, {"error": "invalid_token"}, {"WWW-Authenticate": 'Bearer error="invalid_token"'})
                return None
            if need not in who["scopes"]:
                self.send(403, {"error": "insufficient_scope", "required": need, "granted": sorted(who["scopes"])},
                          {"WWW-Authenticate": f'Bearer error="insufficient_scope", scope="{need}"'})
                return None
            return who

        def admin(self):
            if not self.bearer() or not secrets.compare_digest(self.bearer(), admin_key):
                self.send(401, {"error": "admin_key_required"})
                return False
            return True

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}")

        def do_GET(self):
            if self.path == "/ga4gh/wes/v1/service-info":
                return self.send(200, {  # WES 1.1 ServiceInfo; auth_instructions_url is required (WES 1.1 openapi:648-651)
                    "id": "org.spectio.spike", "name": "Spectio (token spike)", "type": {"group": "org.ga4gh", "artifact": "wes", "version": "1.1.0"},
                    "workflow_type_versions": {"NFL": {"workflow_type_version": ["26.10"]}},
                    "supported_wes_versions": ["1.1.0"], "supported_filesystem_protocols": ["file"],
                    "workflow_engine_versions": {"nextflow": "26.10.4"}, "default_workflow_engine_parameters": [],
                    "system_state_counts": {}, "auth_instructions_url": base_url + "/docs/auth/personal-access-tokens",
                    "tags": {"auth": "Authorization: Bearer <personal access token>; scopes runs:read, runs:launch"}})
            if self.path == "/api/v1/tokens":
                return self.admin() and self.send(200, store.list())
            m = re.fullmatch(r"/api/v1/runs/(run_\w+)", self.path)
            if m:
                who = self.principal("runs:read")
                if not who:
                    return
                r = store.db.execute("select id,owner,state,workdir from runs where id=?", (m[1],)).fetchone()
                if not r or r[1] != who["owner"]:  # owner-only: another user's run is a 404, not a 403
                    return self.send(404, {"error": "not_found"})
                return self.send(200, {"id": r[0], "state": r[2], "owner": r[1]})
            self.send(404, {"error": "not_found"})

        def do_POST(self):
            if self.path == "/api/v1/tokens":
                if not self.admin():
                    return
                b = self.body()
                scopes, life = set(b.get("scopes", [])), int(b.get("expires_in_s", 30 * 86400))
                if not scopes or scopes - SCOPES:
                    return self.send(400, {"error": "unknown_scope", "allowed": sorted(SCOPES)})
                if not 0 < life <= MAX_LIFE_S:
                    return self.send(400, {"error": "lifetime_over_1_year"})
                tid, tok = store.create(b.get("name", "unnamed"), b.get("owner", "alice"), scopes, life)
                return self.send(201, {"id": tid, "token": tok, "scopes": sorted(scopes), "note": "shown once"})
            if self.path == "/api/v1/runs":
                who = self.principal("runs:launch")
                if not who:
                    return
                rid, wd = "run_" + secrets.token_hex(4), tempfile.mkdtemp(prefix="spt-run-")
                store.db.execute("insert into runs values(?,?,?,?)", (rid, who["owner"], "QUEUED", wd))
                store.db.commit()
                threading.Thread(target=run_pipeline, args=(store, rid, wd, self.body().get("params", {})), daemon=True).start()
                return self.send(202, {"id": rid, "state": "QUEUED"})
            self.send(404, {"error": "not_found"})

        def do_DELETE(self):
            m = re.fullmatch(r"/api/v1/tokens/(tok_\w+)", self.path)
            if m and self.admin():
                return self.send(204 if store.revoke(m[1]) else 404, {})
            if not m:
                self.send(404, {"error": "not_found"})
    return H


def run_pipeline(store, rid, wd, params):
    def setstate(s):
        store.db.execute("update runs set state=? where id=?", (s, rid)); store.db.commit()
    setstate("RUNNING")
    cmd = ["nextflow", "run", PIPELINE, "-ansi-log", "false"] + [a for k, v in params.items() for a in (f"--{k}", str(v))]
    env = dict(os.environ, NXF_DISABLE_CHECK_LATEST="true")
    rc = subprocess.run(cmd, cwd=wd, env=env, stdout=open(os.path.join(wd, "out.log"), "w"), stderr=subprocess.STDOUT).returncode
    setstate("COMPLETE" if rc == 0 else "EXECUTOR_ERROR")


def serve(port, admin_key, db=":memory:"):
    store = Store(db)
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(store, admin_key, f"http://127.0.0.1:{port}"))
    return srv, store


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    srv, _ = serve(port, os.environ["SPT_ADMIN_KEY"])
    srv.serve_forever()
