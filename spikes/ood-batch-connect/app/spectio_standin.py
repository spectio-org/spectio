"""Throwaway stand-in for `spectio serve` (spike G2-SPIKE-OOD; stdlib only, no product code).

Not Spectio. It only reproduces the three behaviours that matter behind Open OnDemand's reverse proxy:
  1. a UI that links to assets, APIs, an SSE stream and redirects with absolute paths ("/x") and relative ones ("x");
  2. a server that is stopped with the batch job;
  3. run heads that are detached (own session) and are found again ("adopted") by the next start.
--base-path P : serve under P (strip it from requests, prefix it in absolute links) = the /node mode.
"""
import argparse, json, os, signal, subprocess, sys, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

A = argparse.ArgumentParser()
A.add_argument("--port", type=int, default=8000)
A.add_argument("--state", default=os.path.expanduser("~/.spectio-standin"))
A.add_argument("--base-path", default="")
A.add_argument("--head-seconds", type=int, default=600)
ARGS = A.parse_args()
BASE = ARGS.base_path.rstrip("/")
os.makedirs(ARGS.state, exist_ok=True)


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def runs():
    out = []
    for f in sorted(os.listdir(ARGS.state)):
        if f.endswith(".json"):
            r = json.load(open(os.path.join(ARGS.state, f)))
            r["state"] = "running" if alive(r["pid"]) else "ended"
            hb = os.path.join(ARGS.state, r["id"] + ".hb")
            r["heartbeat_age_s"] = round(time.time() - os.path.getmtime(hb), 1) if os.path.exists(hb) else None
            out.append(r)
    return out


def launch():
    rid = "run-" + uuid.uuid4().hex[:6]
    hb = os.path.join(ARGS.state, rid + ".hb")
    cmd = f"end=$(( $(date +%s) + {ARGS.head_seconds} )); while [ $(date +%s) -lt $end ]; do date +%s > {hb}; sleep 1; done"
    p = subprocess.Popen(["bash", "-c", cmd], start_new_session=True,  # detached head: own session, survives the server
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    json.dump({"id": rid, "pid": p.pid, "started": int(time.time()), "launched_by_server_pid": os.getpid()},
              open(os.path.join(ARGS.state, rid + ".json"), "w"))
    return rid


ADOPTED = [r["id"] for r in runs() if r["state"] == "running"]  # re-adoption on start
print(f"standin up on :{ARGS.port} base={BASE or '/'} adopted={ADOPTED}", flush=True)

PAGE = """<!doctype html><meta charset=utf-8><title>Spectio stand-in</title>
<link rel=stylesheet href="{b}/static/app.css">
<h1>Spectio stand-in <small>(throwaway, not the product)</small></h1>
<p>Page URL: <code id=url></code> &middot; server pid {pid} &middot; adopted at start: {adopted}</p>
<p><button id=launch>Launch a run head</button> <a id=l_abs href="{b}/runs">runs (absolute link)</a> &middot;
<a id=l_rel href="runs">runs (relative link)</a></p>
<table border=1 cellpadding=4><tr><th>probe<th>result</table>
<pre id=runs></pre>
<script>
const rows = document.querySelector('table'); document.getElementById('url').textContent = location.pathname;
const row = (n, v, ok) => { const r = rows.insertRow(); r.insertCell().textContent = n; const c = r.insertCell(); c.textContent = v; c.style.background = ok ? '#cfc' : '#fcc'; };
const css = getComputedStyle(document.body).getPropertyValue('--loaded').trim();
row('absolute CSS /static/app.css (header link, base-aware here)', css ? 'loaded' : 'MISSING', !!css);
async function probe(name, url, opt) { try { const r = await fetch(url, opt); const t = await r.text(); row(name, r.status + ' ' + (r.headers.get('content-type')||'') + (r.redirected ? ' (redirected to ' + new URL(r.url).pathname + ')' : ''), r.ok && !/<html|<!doctype/i.test(t.slice(0,20)) || name.includes('redirect')); } catch (e) { row(name, 'ERR ' + e, false); } }
(async () => {
  await probe('fetch ABSOLUTE /api/runs (a SPA with no base path)', '/api/runs');
  await probe('fetch RELATIVE api/runs', 'api/runs');
  await probe('fetch BASE-AWARE {b}/api/runs', '{b}/api/runs');
  await probe('redirect, absolute Location: /runs', 'go-abs');
  await probe('redirect, relative Location: runs', 'go-rel');
  for (const [n, u] of [['SSE ABSOLUTE /events', '/events'], ['SSE RELATIVE events', 'events']]) {
    await new Promise(res => { const es = new EventSource(u); const t = setTimeout(() => { es.close(); row(n, 'no event in 3 s', false); res(); }, 3000);
      es.onmessage = e => { clearTimeout(t); es.close(); row(n, 'event: ' + e.data, true); res(); }; es.onerror = () => { clearTimeout(t); es.close(); row(n, 'error', false); res(); }; });
  }
  const show = async () => { try { const r = await (await fetch('api/runs')).json(); document.getElementById('runs').textContent = JSON.stringify(r, null, 1); } catch (e) {} };
  document.getElementById('launch').onclick = async () => { await fetch('api/runs', {method: 'POST'}); show(); }; show(); setInterval(show, 3000);
})();
</script>"""


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def send(self, code, body, ctype="text/html", extra=()):
        b = body.encode() if isinstance(body, str) else body
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(b)))
        for k, v in extra: self.send_header(k, v)
        self.end_headers(); self.wfile.write(b)

    def route(self):
        p = self.path
        if BASE:
            if not p.startswith(BASE): return None
            p = p[len(BASE):] or "/"
        return p

    def do_GET(self):
        p = self.route()
        if p is None: return self.send(404, "outside base path")
        if p == "/": return self.send(200, PAGE.replace("{b}", BASE).replace("{pid}", str(os.getpid())).replace("{adopted}", str(ADOPTED)))
        if p == "/static/app.css": return self.send(200, "body{--loaded:yes;font-family:sans-serif}", "text/css")
        if p == "/api/runs": return self.send(200, json.dumps(runs()), "application/json")
        if p == "/runs": return self.send(200, "<h2>runs page</h2><pre>%s</pre>" % json.dumps(runs(), indent=1))
        if p == "/go-abs": return self.send(302, "", extra=[("Location", BASE + "/runs")])
        if p == "/go-rel": return self.send(302, "", extra=[("Location", "runs")])
        if p == "/events":
            self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.send_header("Cache-Control", "no-cache"); self.end_headers()
            for i in range(3):
                self.wfile.write(f"data: tick {i}\n\n".encode()); self.wfile.flush(); time.sleep(0.5)
            return
        self.send(404, "not found")

    def do_POST(self):
        p = self.route()
        if p == "/api/runs": return self.send(202, json.dumps({"id": launch()}), "application/json")
        self.send(404, "not found")


signal.signal(signal.SIGTERM, lambda *_: (print("SIGTERM: server stopping, run heads left alone", flush=True), os._exit(0)))
ThreadingHTTPServer(("0.0.0.0", ARGS.port), H).serve_forever()
