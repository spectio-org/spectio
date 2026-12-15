"""Spike (b) negatives: bob cannot see alice's history; an absent or wrong key is refused; BioBlend's key transport on the wire."""
import json, sys, urllib.request, urllib.error
url, keys = sys.argv[1], json.load(open(sys.argv[2]))
def get(path, key=None, header=True):
    req = urllib.request.Request(url + path + ("" if header or not key else ("&" if "?" in path else "?") + "key=" + key))
    if key and header:
        req.add_header("x-api-key", key)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
c, mine = get("/api/histories", keys["alice"])
hid = [h["id"] for h in mine if h["name"].startswith("Spectio ")][0]
print("alice, x-api-key  GET /api/histories/<hers>        ->", get(f"/api/histories/{hid}", keys["alice"])[0])
c, b = get(f"/api/histories/{hid}", keys["bob"])
print("bob,   x-api-key  GET /api/histories/<alice's>     ->", c, str(b)[:90])
print("bob,   x-api-key  GET /api/histories (his own list) -> names:", [h["name"] for h in get("/api/histories", keys["bob"])[1]])
c, b = get(f"/api/histories/{hid}")
print("no key            GET /api/histories/<alice's>     ->", c, str(b)[:90])
c, b = get(f"/api/histories/{hid}", "0" * 32)
print("wrong key         GET /api/histories/<alice's>     ->", c, str(b)[:90])
print("alice, ?key=      GET /api/histories/<hers>        ->", get(f"/api/histories/{hid}", keys["alice"], header=False)[0], "(legacy query-string key)")
