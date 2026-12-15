"""Mint Spectio personal access tokens for the throwaway server (admin key from env). Tokens go to 0600 files, prefix only on stdout."""
import json, os, sys, urllib.request
base, out_dir = sys.argv[1], sys.argv[2]
for name, scopes in (("galaxy-tool", ["runs:launch", "runs:read"]), ("publisher", ["runs:read"])):
    req = urllib.request.Request(base + "/api/v1/tokens", method="POST", data=json.dumps({"name": name, "owner": "alice", "scopes": scopes}).encode(),
                                 headers={"Authorization": "Bearer " + os.environ["SPT_ADMIN_KEY"]})
    d = json.load(urllib.request.urlopen(req))
    fd = os.open(os.path.join(out_dir, f"spt_tok_{name}"), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.write(fd, d["token"].encode()); os.close(fd)
    print(name, d["id"], d["scopes"], d["token"][:8] + "…")
