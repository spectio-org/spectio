You work in the Spectio repository (Python, `packages/spectio-server` is the API server). Task, from the plan:

A compute's rules (`GET/PUT /computes/{name}/rules/{engine}`, api §5.14 in `docs/specs/api-and-data-model.md`) are enforced when a run is launched, but not when a failed run is resumed (`POST /runs/{run_id}:relaunch` with `{mode: resume}`). A resume runs the parent's config layers again, so the compute's rules as they are now must apply to them: a rule broken since the launch refuses the resume with `422` and the problem type `/problems/config-rule-violation`, with its violations, and nothing is queued. A parent recorded before computes existed (no compute in its environment) has no rules to check.

Files to read (the plan's list; read these, and only the named parts, before your first edit):
- `packages/spectio-server/src/spectio_server/api/relaunch.py`: the handler of `POST /runs/{run_id}:relaunch` (`def relaunch`) and its resume branch.
- `packages/spectio-server/src/spectio_server/api/runs_write.py`: `def enforce_rules` and its two callers in the launch routes.
- `packages/spectio-server/tests/api/test_configpreview.py`: `test_launch_blocked_by_a_rule` (how a test sets a rule and checks the 422).
- `packages/spectio-server/tests/api/test_execution_profiles.py`: the constant `COMPUTES` and the helpers `failed` (a failed run, its keyword arguments go to the launch body, for example `config_text=...`) and `resume`, and `test_req18_snapshot_resume_recorded` (how a test gets a failed run and resumes it). Put your test in this file.
Helpers the change calls (read only the named part):
- `packages/spectio-server/src/spectio_server/api/runs_write.py`: `def rules_of` (the rules of a compute and engine).
- `packages/spectio-server/src/spectio_server/api/computes.py`: `class Chosen` (what a launch runs with; its compute's name is `chosen.profile.compute`).
- `docs/specs/api-and-data-model.md` §5.14 (line 902 onwards), only if you need the rules' contract.

Add a test that proves the behaviour, next to the existing tests for rules and resume. Run the test file you changed with `pytest -q -p no:cacheprovider <file>` (pytest is on PATH; there is no network). Keep the change small and in the style of the code around it. Do not commit.
