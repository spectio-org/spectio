# Lot C (code) and lot A in the box: spectio-student plus a Linux venv with the repo's locked dependencies.
# Built once by the teacher with network (PyPI, approved by Thomas on 2026-12-14); trials stay Refract-only.
FROM spectio-student:2.1.346
USER root
COPY requirements.txt /tmp/requirements.txt
# The pinned uv and uv-managed CPython of dev/versions.env: Debian's SQLite 3.40 fails check_sqlite_version.
ENV UV_PYTHON_INSTALL_DIR=/opt/uv-python
RUN /usr/local/bin/uv pip install --system --break-system-packages --no-cache --target /opt/uv-pin "uv==0.11.32" \
 && /opt/uv-pin/bin/uv python install 3.13.14 \
 && /opt/uv-pin/bin/uv venv /opt/venv --python 3.13.14 \
 && /opt/uv-pin/bin/uv pip install --python /opt/venv/bin/python --no-cache -r /tmp/requirements.txt "mkdocs-material>=9.5,<10" \
 && /opt/venv/bin/python -c 'import sqlite3; print("sqlite", sqlite3.sqlite_version)' \
 && rm /tmp/requirements.txt
# The workspace packages, editable at /work/packages/*: their metadata and entry points come from the build-time
# copy, their code from the trial's workspace mounted at /work at run time.
COPY packages /work/packages
RUN /opt/uv-pin/bin/uv pip install --python /opt/venv/bin/python --no-cache --no-deps --no-sources \
      -e /work/packages/spectio-sdk -e /work/packages/spectio -e /work/packages/spectio-server \
 && rm -rf /work/packages
ENV PATH=/opt/venv/bin:$PATH VIRTUAL_ENV=/opt/venv
USER student
WORKDIR /work
