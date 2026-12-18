"""HTTP stubs for the G5 demo (dev/demo/g5-flow.sh): LabID, Spectio and depictio, in one stdlib process.

    python3 stubs.py PORTFILE

It binds three servers on 127.0.0.1 with free ports and writes `labid=<port>`, `spectio=<port>` and
`depictio=<port>` lines to PORTFILE once they listen. State lives in memory; the process is the demo's.

The routes are placeholders that stand for the real services until each one replaces its stub:
- LabID: the dataset and WorkflowRun routes are not LabID's real API [to be validated against LabID].
- Spectio: the routes follow docs/specs/api-and-data-model.md (POST /api/v1/runs, GET /api/v1/runs/{id},
  GET /api/v1/runs/{id}/ro-crate) and the personal-token slice of docs/research/interop-2026-12-15.md §6
  (scopes runs:launch and runs:read), which the product does not have yet.
- depictio: "send to depictio" (#361) is modelled as one POST that answers a dashboard URL
  [to be validated against depictio].
"""
import itertools
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# Personal access tokens the Spectio stub accepts, with their scopes (the end user's, issued out of band).
TOKENS = {"demo-user-token": {"runs:launch", "runs:read"}, "demo-read-only": {"runs:read"}}
STATES = ("queued", "running", "running", "succeeded")  # one step per poll
ids = itertools.count(1)
datasets, workflowruns, runs, dashboards = {}, {}, {}, {}


class Handler(BaseHTTPRequestHandler):
    routes = {}

    def log_message(self, *args):  # quiet: the demo prints one line per step
        pass

    def send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def handle_any(self, method):
        parts = self.path.strip("/").split("/")
        for (m, pattern), fn in self.routes.items():
            if m == method and len(pattern) == len(parts) and all(
                p.startswith("{") or p == q for p, q in zip(pattern, parts)
            ):
                args = [q for p, q in zip(pattern, parts) if p.startswith("{")]
                return fn(self, *args)
        self.send(404, {"detail": "not found"})

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")


def route(cls, method, path):
    def deco(fn):
        cls.routes[(method, tuple(path.strip("/").split("/")))] = fn
        return fn
    return deco


class LabID(Handler):
    routes = {}


class Spectio(Handler):
    routes = {}

    def scoped(self, scope):
        auth = self.headers.get("Authorization", "")
        token = auth.removeprefix("Bearer ") if auth.startswith("Bearer ") else None
        if token not in TOKENS:
            self.send(401, {"detail": "a personal access token is required"})
            return False
        if scope not in TOKENS[token]:
            self.send(403, {"detail": f"the token lacks the scope {scope}"})
            return False
        return True


class Depictio(Handler):
    routes = {}


@route(LabID, "POST", "/api/datasets")
def labid_register(h):
    b = h.body()
    if not b.get("files"):
        return h.send(422, {"detail": "files is required"})
    did = f"ds-{next(ids)}"
    datasets[did] = {"id": did, "name": b.get("name", did), "files": b["files"]}
    h.send(201, datasets[did])


@route(LabID, "POST", "/api/workflowruns")
def labid_workflowrun(h):
    b = h.body()
    crate = b.get("ro_crate") or {}
    if b.get("dataset") not in datasets or "@graph" not in crate:
        return h.send(422, {"detail": "a known dataset and a Workflow Run RO-Crate are required"})
    wid = f"wr-{next(ids)}"
    workflowruns[wid] = {"id": wid, "dataset": b["dataset"], "spectio_run": b.get("spectio_run")}
    h.send(201, workflowruns[wid])


@route(Spectio, "POST", "/api/v1/runs")
def spectio_launch(h):
    if not h.scoped("runs:launch"):
        return
    b = h.body()
    if not b.get("workflow") or not b.get("inputs"):
        return h.send(422, {"detail": "workflow and inputs are required"})
    rid = f"run-{next(ids)}"
    runs[rid] = {"id": rid, "workflow": b["workflow"], "inputs": b["inputs"], "polls": 0}
    h.send(201, {"id": rid, "state": STATES[0], "url": f"/runs/{rid}"})


@route(Spectio, "GET", "/api/v1/runs/{id}")
def spectio_get(h, rid):
    if not h.scoped("runs:read"):
        return
    if rid not in runs:
        return h.send(404, {"detail": "no such run"})
    r = runs[rid]
    r["polls"] = min(r["polls"] + 1, len(STATES) - 1)
    h.send(200, {"id": rid, "state": STATES[r["polls"]], "workflow": r["workflow"]})


@route(Spectio, "GET", "/api/v1/runs/{id}/ro-crate")
def spectio_crate(h, rid):
    if not h.scoped("runs:read"):
        return
    r = runs.get(rid)
    if not r or STATES[r["polls"]] != "succeeded":
        return h.send(409, {"detail": "the run has not succeeded"})
    process = "https://w3id.org/ro/wfrun/process/0.5"
    workflow = "https://w3id.org/ro/wfrun/workflow/0.5"
    h.send(200, {
        "@context": "https://w3id.org/ro/crate/1.1/context",
        "@graph": [
            {"@id": "ro-crate-metadata.json", "@type": "CreativeWork",
             "conformsTo": {"@id": "https://w3id.org/ro/crate/1.1"}, "about": {"@id": "./"}},
            {"@id": "./", "@type": "Dataset", "conformsTo": [{"@id": process}, {"@id": workflow}],
             "mainEntity": {"@id": r["workflow"]}, "mentions": {"@id": f"#{rid}"}},
            {"@id": r["workflow"], "@type": ["File", "SoftwareSourceCode", "ComputationalWorkflow"]},
            {"@id": f"#{rid}", "@type": "CreateAction", "instrument": {"@id": r["workflow"]},
             "object": [{"@id": f} for f in r["inputs"]], "actionStatus": "CompletedActionStatus"},
        ],
    })


@route(Depictio, "POST", "/api/v1/dashboards/from-template")
def depictio_send(h):
    b = h.body()
    if not b.get("template") or not b.get("ro_crate_url"):
        return h.send(422, {"detail": "template and ro_crate_url are required"})
    did = f"dash-{next(ids)}"
    dashboards[did] = b
    h.send(201, {"id": did, "url": f"/dashboards/{did}"})


def main():
    servers = {name: ThreadingHTTPServer(("127.0.0.1", 0), cls)
               for name, cls in (("labid", LabID), ("spectio", Spectio), ("depictio", Depictio))}
    for s in servers.values():
        threading.Thread(target=s.serve_forever, daemon=True).start()
    with open(sys.argv[1] + ".tmp", "w") as f:
        f.writelines(f"{n}={s.server_address[1]}\n" for n, s in servers.items())
    os.replace(sys.argv[1] + ".tmp", sys.argv[1])
    threading.Event().wait()


if __name__ == "__main__":
    main()
