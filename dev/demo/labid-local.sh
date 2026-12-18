#!/usr/bin/env bash
# A local LabID for the G5 demo (dev/demo/labid/compose.yml), driven by g5-flow.sh --labid-local.
#
#   bash dev/demo/labid-local.sh up      # boot the stack, set the demo admin, create a workflow and a version
#   bash dev/demo/labid-local.sh down    # stop it and drop its volumes
#   bash dev/demo/labid-local.sh token   # print a JWT of the demo admin
#   bash dev/demo/labid-local.sh put DIR DEST   # copy DIR into the container at DEST (a path under /tmp/Data/Other, which
#                                        # LabID registers from: the TMP volume), owned by the LabID user
#
# LabID-Server is public (https://gitlab.com/lab-integrated-data/LabID-Server), pinned at LABID_COMMIT; the image is
# the registry's amd64 build, emulated on arm64 (4.3 GB, first boot a few minutes). Environment: LABID_SRC (the
# clone, default /tmp/g5-labid/LabID-Server), LABID_PORT (18000).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
LABID_COMMIT=d6e70537
export LABID_SRC=${LABID_SRC:-/tmp/g5-labid/LabID-Server}
export LABID_IMAGE=registry.gitlab.com/lab-integrated-data/labid-server/labid-server:latest
export LABID_PORT=${LABID_PORT:-18000}
export LABID_USER=admin LABID_PASSWORD=g5-demo
compose() { docker compose -f "$here/labid/compose.yml" "$@"; }

case ${1:-} in
  up)
    if [ ! -d "$LABID_SRC/.git" ]; then
      mkdir -p "$(dirname "$LABID_SRC")"
      git clone -q https://gitlab.com/lab-integrated-data/LabID-Server "$LABID_SRC"
    fi
    git -C "$LABID_SRC" checkout -q "$LABID_COMMIT"
    docker image inspect "$LABID_IMAGE" >/dev/null 2>&1 || docker pull --platform linux/amd64 "$LABID_IMAGE"
    compose up -d --build --wait
    # The preloaded database has an admin with an unknown password; the demo sets its own. The workflow and its
    # version are what a WorkflowRun registration needs (labid-registration STATUS.md: no version, no run).
    compose exec -T -e GIT_PYTHON_REFRESH=quiet django bash -c 'cd /app/labid && /opt/conda/bin/python manage.py shell' <<PY
from django.contrib.auth import get_user_model
u = get_user_model().objects.get(username="$LABID_USER")
u.set_password("$LABID_PASSWORD")
u.save()
from django.contrib.auth.models import Group
g = Group.objects.filter(user=u).first() or Group.objects.first()
print("group", g)
from annotations.models.base import TypeStore
from workflows.models import Workflow, WorkflowVersion
w, _ = Workflow.objects.get_or_create(name="g5-demo-workflow", defaults={"workflow_manager": "NEXTFLOW", "remote_repository": "https://github.com/spectio/g5-demo", "created_by": u, "modified_by": u, "owner": u, "owned_by": g, "type": TypeStore.objects.filter(content_type__model="workflow").first()})
WorkflowVersion.objects.get_or_create(workflow=w, name="v1", defaults={"created_by": u, "modified_by": u, "owner": u, "owned_by": g})
from core.models import Project, Study
Study.objects.get_or_create(name="g5-demo-study", defaults={"project": Project.objects.first(), "created_by": u, "modified_by": u, "owner": u, "owned_by": g})
print("workflow", w.pk)
PY
    ;;
  down) compose down -v ;;
  token)
    curl -sf -X POST "http://127.0.0.1:$LABID_PORT/api/v2/token-auth/" -H 'Content-Type: application/json' \
      -d "{\"username\":\"$LABID_USER\",\"password\":\"$LABID_PASSWORD\"}" |
      python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("access") or d["token"])'
    ;;
  put)
    compose exec -T django mkdir -p "$(dirname "$3")"  # DEST must not exist yet: callers pick a unique name
    compose cp "$2" "django:$3"
    compose exec -T -u root django chown -R 57439:57439 "$3"
    ;;
  *) echo "usage: labid-local.sh up|down|token|put DIR DEST" >&2; exit 2 ;;
esac
