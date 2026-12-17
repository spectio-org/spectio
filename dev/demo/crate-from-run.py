"""A Workflow Run RO-Crate (WRROC 0.5, process profile) built from a Spectio run's detail.

    python3 dev/demo/crate-from-run.py RUN.json INPUT... > ro-crate-metadata.json

RUN.json is the answer of the real `GET /api/v1/runs/{id}`. The product has no RO-Crate route yet
(`GET /runs/{id}/ro-crate` exists only in the stub of dev/demo/stubs.py), so the G5 demo against a
real Spectio builds the crate here, on the client side, from the run's own fields. INPUTs are the
LabID URIs the run was launched for.
"""

import json
import sys

run = json.load(open(sys.argv[1]))
wf = run.get("workflow") or {}
action = {
    "@id": f"#run-{run['id']}",
    "@type": "CreateAction",
    "name": run.get("name") or run["id"],
    "actionStatus": "CompletedActionStatus" if run.get("state") == "succeeded" else "FailedActionStatus",
    "instrument": {"@id": wf.get("location", "")},
    "object": [{"@id": uri} for uri in sys.argv[2:]],
}
for key, field in (("startTime", "started_at"), ("endTime", "ended_at"), ("endTime", "finished_at")):
    if run.get(field):
        action[key] = run[field]
graph = [
    {"@id": "ro-crate-metadata.json", "@type": "CreativeWork",
     "conformsTo": {"@id": "https://w3id.org/ro/crate/1.1"}, "about": {"@id": "./"}},
    {"@id": "./", "@type": "Dataset", "name": f"Spectio run {run['id']}", "mentions": {"@id": action["@id"]},
     "conformsTo": [{"@id": "https://w3id.org/ro/wfrun/process/0.5"}]},
    {"@id": wf.get("location", ""), "@type": "SoftwareApplication", "name": wf.get("engine", "")},
    action,
]
json.dump({"@context": "https://w3id.org/ro/crate/1.1/context", "@graph": graph}, sys.stdout, indent=1)
