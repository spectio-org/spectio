"""Create two local Galaxy users (alice, bob) with the master key and mint one API key each. Keys go to a 0600 file, not stdout."""
import json, os, stat, sys
from bioblend.galaxy import GalaxyInstance

url, master, out = sys.argv[1], sys.argv[2], sys.argv[3]
gi = GalaxyInstance(url=url, key=master)
keys = {}
for name in ("alice", "bob"):
    u = gi.users.create_local_user(name, f"{name}@example.org", "spike-password-1")
    keys[name] = gi.users.create_user_apikey(u["id"])
    print(f"{name}: user {u['id']}, api key {keys[name][:6]}… (len {len(keys[name])})")
fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
os.write(fd, json.dumps(keys).encode()); os.close(fd)
