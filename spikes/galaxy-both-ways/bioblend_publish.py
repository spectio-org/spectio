"""Spike (b): what a Spectio 'Galaxy history' output sink does, as a BioBlend script.

Reads a finished run's outputs from the Spectio API (read-only token), creates a history in Galaxy with a PER-USER
API key (sent as the x-api-key header by BioBlend), uploads each output, and waits until every dataset is 'ok'.
Keys come from the environment so they never appear in argv or in the transcript:
  GALAXY_API_KEY, SPECTIO_TOKEN
Run: uv run --with bioblend python3 bioblend_publish.py --galaxy-url ... --spectio-url ... --run-id run_xxx
"""
import argparse, json, os, sys, tempfile, time, urllib.request
from bioblend.galaxy import GalaxyInstance

ap = argparse.ArgumentParser()
ap.add_argument("--galaxy-url", required=True)
ap.add_argument("--spectio-url", required=True)
ap.add_argument("--run-id", required=True)
ap.add_argument("--max-files", type=int, default=4)
a = ap.parse_args()


def spectio(path):
    req = urllib.request.Request(a.spectio_url.rstrip("/") + path, headers={"Authorization": "Bearer " + os.environ["SPECTIO_TOKEN"]})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


files = json.loads(spectio(f"/api/v1/runs/{a.run_id}/outputs"))
print(f"run {a.run_id}: {len(files)} output files; publishing {min(len(files), a.max_files)}")
gi = GalaxyInstance(url=a.galaxy_url, key=os.environ["GALAXY_API_KEY"])
me = gi.users.get_current_user()
print(f"galaxy user: {me['email']}")
hist = gi.histories.create_history(name=f"Spectio {a.run_id}")
print(f"history {hist['id']} created")
with tempfile.TemporaryDirectory() as tmp:
    for f in files[: a.max_files]:
        local = os.path.join(tmp, os.path.basename(f["path"]))
        open(local, "wb").write(spectio(f"/api/v1/runs/{a.run_id}/outputs/{f['path']}"))
        ext = {".tsv": "tabular", ".csv": "csv", ".html": "html", ".json": "json", ".txt": "txt"}.get(os.path.splitext(local)[1], "auto")
        out = gi.tools.upload_file(local, hist["id"], file_name=f["path"], file_type=ext)
        print(f"  uploaded {f['path']} ({f['size']} B) -> dataset {out['outputs'][0]['id']} job {out['jobs'][0]['id']}")
for _ in range(60):  # wait for the upload jobs
    st = gi.histories.show_history(hist["id"], contents=False)["state_details"]
    if not (st["new"] or st["queued"] or st["running"]):
        break
    time.sleep(2)
for d in gi.datasets.get_datasets(history_id=hist["id"]):
    print(f"  dataset {d['name']}: state={d['state']} ext={d['extension']}")
print("history state_details:", {k: v for k, v in gi.histories.show_history(hist["id"], contents=False)["state_details"].items() if v})
print("HISTORY_ID", hist["id"])
