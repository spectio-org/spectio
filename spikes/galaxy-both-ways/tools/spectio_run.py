"""Body of the Galaxy tool spectio_run.xml: launch a Spectio run, poll it to its end, copy one output file.
Standard library only (the tool runs inside Galaxy's job environment). The token comes from the environment, not argv."""
import argparse, json, os, sys, time, urllib.error, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("--url", required=True)
ap.add_argument("--param", action="append", default=[], help="pipeline parameter name=value (repeatable)")
ap.add_argument("--output-path", default="quant/counts_matrix.tsv")
ap.add_argument("--out", required=True)
ap.add_argument("--poll", type=float, default=3.0)
ap.add_argument("--timeout", type=float, default=600.0)
a = ap.parse_args()
tok = os.environ["SPECTIO_TOKEN"]


def call(method, path, body=None):
    req = urllib.request.Request(a.url.rstrip("/") + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Authorization", "Bearer " + tok)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} on {method} {path}: {e.read()[:200]!r}", file=sys.stderr)
        sys.exit(2)


_, raw = call("POST", "/api/v1/runs", {"params": dict(p.split("=", 1) for p in a.param)})
rid = json.loads(raw)["id"]
print(f"launched {rid}", flush=True)
t0, last = time.time(), None
while True:
    state = json.loads(call("GET", f"/api/v1/runs/{rid}")[1])["state"]
    if state != last:
        print(f"{rid} {state} (+{time.time() - t0:.0f}s)", flush=True)
        last = state
    if state == "COMPLETE":
        break
    if state not in ("QUEUED", "RUNNING"):
        print(f"run ended in {state}", file=sys.stderr)
        sys.exit(3)
    if time.time() - t0 > a.timeout:
        print("timeout", file=sys.stderr)
        sys.exit(4)
    time.sleep(a.poll)
_, data = call("GET", f"/api/v1/runs/{rid}/outputs/{a.output_path}")
open(a.out, "wb").write(data)
print(f"collected {a.output_path}: {len(data)} bytes", flush=True)
