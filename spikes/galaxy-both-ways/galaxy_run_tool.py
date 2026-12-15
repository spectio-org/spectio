"""Spike (a): run the tool spectio_run in Galaxy as alice (her per-user key), wait for the job, show the job log and the collected dataset."""
import json, os, sys, time
from bioblend.galaxy import GalaxyInstance

url, keyfile, tokfile, spectio_url = sys.argv[1:5]
gi = GalaxyInstance(url=url, key=json.load(open(keyfile))["alice"])
tools = [t["id"] for s in gi.tools.get_tool_panel() for t in s.get("elems", []) if t.get("model_class") == "Tool"]
print("tools in the panel:", [t for t in tools if "spectio" in t])
h = gi.histories.create_history("galaxy-calls-spectio")
t0 = time.time()
r = gi.tools.run_tool(h["id"], "spectio_run", {"spectio_url": spectio_url, "spectio_token": open(tokfile).read().strip(),
                                               "params_0|key": "seed", "params_0|value": "7", "output_path": "quant/counts_matrix.tsv"})
job = r["jobs"][0]["id"]
print(f"job {job} submitted; dataset {r['outputs'][0]['id']}")
last = None
while True:
    j = gi.jobs.show_job(job)
    if j["state"] != last:
        print(f"  job state {j['state']} (+{time.time() - t0:.0f}s)"); last = j["state"]
    if j["state"] in ("ok", "error", "deleted"):
        break
    time.sleep(3)
j = gi.jobs.show_job(job, full_details=True)
print("--- job stdout (token masked) ---")
print((j.get("stdout") or "").replace(open(tokfile).read().strip(), "<token>").strip())
print("--- job stderr ---"); print((j.get("stderr") or "").strip()[-400:])
d = gi.datasets.show_dataset(r["outputs"][0]["id"])
print(f"dataset: name={d['name']!r} state={d['state']} ext={d['extension']} size={d.get('file_size')}")
print("--- first lines ---"); print("\n".join(gi.datasets.download_dataset(d["id"], use_default_filename=False, require_ok_state=False).decode().splitlines()[:4]))
print("--- does the job record keep the token? (spike-only exposure) ---")
print("token in job params:", open(tokfile).read().strip() in json.dumps(j.get("params", {})))
print("HISTORY_ID", h["id"])
