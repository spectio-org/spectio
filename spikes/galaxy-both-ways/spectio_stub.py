"""Throwaway Spectio stand-in for spike G2-SPIKE-GALAXY: the token spike's server plus two output routes.

Reuses spikes/api-end-user-token/server.py (personal access tokens, POST/GET runs, a real Nextflow run of the
synthetic corpus pipeline) and adds, scope runs:read, owner only:
  GET /api/v1/runs/{id}/outputs            -> [{"path": "quant/counts_matrix.tsv", "size": N}, ...]
  GET /api/v1/runs/{id}/outputs/{path}     -> the file bytes
Usage: SPT_ADMIN_KEY=... python3 spectio_stub.py [port] [bind-address]
"""
import json, os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "api-end-user-token"))
import server
from http.server import ThreadingHTTPServer

_make = server.make_handler


def make_handler(store, admin_key, base_url):
    Base = _make(store, admin_key, base_url)

    class H(Base):
        def do_GET(self):
            m = re.fullmatch(r"/api/v1/runs/(run_\w+)/outputs(?:/(.+))?", self.path)
            if not m:
                return super().do_GET()
            who = self.principal("runs:read")
            if not who:
                return
            r = store.db.execute("select owner,state,workdir from runs where id=?", (m[1],)).fetchone()
            if not r or r[0] != who["owner"]:
                return self.send(404, {"error": "not_found"})
            if r[1] != "COMPLETE":
                return self.send(409, {"error": "run_not_complete", "state": r[1]})
            root = os.path.realpath(os.path.join(r[2], "results"))
            if not m[2]:
                files = [os.path.relpath(os.path.join(d, f), root) for d, _, fs in os.walk(root) for f in fs]
                return self.send(200, [{"path": f, "size": os.path.getsize(os.path.join(root, f))} for f in sorted(files)])
            p = os.path.realpath(os.path.join(root, m[2]))
            if not p.startswith(root + os.sep) or not os.path.isfile(p):  # no path traversal
                return self.send(404, {"error": "not_found"})
            data = open(p, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
    return H


server.make_handler = make_handler


def serve(port, admin_key, bind="127.0.0.1"):
    store = server.Store(":memory:")
    srv = ThreadingHTTPServer((bind, port), make_handler(store, admin_key, f"http://host.docker.internal:{port}"))
    return srv, store


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    srv, _ = serve(port, os.environ["SPT_ADMIN_KEY"], sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1")
    srv.serve_forever()
