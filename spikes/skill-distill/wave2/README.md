# Wave 2 drivers (T16, 2026-12-15)

Copies of the scripts used from `runs/` (git-ignored): copy them back into `runs/` to use them, since they find
`checks/`, `base-*` and `upstream/` relative to their own folder.

- `ref-sonnet.sh`: a Sonnet reference in a fresh clone (no skill, no settings, no slash commands, no MCP); `FIXTURE=<file>` copies a fixture into `.fixture/`.
- `init-l3.sh`, `init-l4.sh`: a `distill.py init` run in the box for lot 3 (image `spectio-student-py`) and lot 4 (image `spectio-student`).
- `mkchecks.sh`, `refcheck.sh`: fill `c_checks.sh` for an instance, and run it on the reference workspaces.
- `l4prep.sh`, `ccr-test.sh`, `ccr-test.py`: lot 4's reference workspaces, and the skill's script template run in fresh clones.
- `l4refs2.sh`: three Sonnet references per lot-4 instance. `sumstats.py`: turns and tokens per run, summed.
Before `sandbox/net.sh up` or `down`, look at `docker ps` and `tmux ls`: both act on the proxy of every session.
