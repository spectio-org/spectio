# Reviewer output for step P3-fu87b (FU-P3-87b: the catalog routes and the params file in inspect)

Range: branch `autopilot/P3-fu87b`, BASE `6cd4831`, HEAD `f864fd88` (two commits: `66ecd156` the step, `f864fd88` the round-1 fix), reviewed 2026-11-10. Two rounds.
Owning behaviour: api-and-data-model.md §5.6 (pipeline catalog).
The worker relayed both reports in summary; the finding ids are as reported.

## code-reviewer, round 1

Round 1: CHANGES (1 blocker, 0 majors, 2 minors).

1. (blocker) CR-P3FU87B-01: a params file that parses (`NaN`, `.inf`, a date key) makes inspect answer 500; api §5.6 says `values: null` and an `error`.
   -> Worker fixed it, test first.
2. (minor) CR-P3FU87B-02: `catalog.py` copies the route helpers of `environments.py`. Not fixed.
3. (minor) CR-P3FU87B-03: `_params` builds the 503 by hand instead of `environments.offline`. Not fixed.

Round 2 (fix check): CR-P3FU87B-01 resolved. Verdict: APPROVE. 0 blockers, 0 majors, 2 minors.

## security-reviewer, round 1

Round 1: CHANGES.

1. (major) SEC-P3FU87B-01: a non-string YAML key raises `TypeError` in `read_params` (and in `inspect_dir`): 500.
   -> Worker fixed it, test first.
2. (minor) SEC-P3FU87B-02: `NaN`, `Infinity`, `1e999`, `.nan`, `.inf` show as `null` with no error.
   -> Worker fixed it, test first.
3. (minor) SEC-P3FU87B-03: `read_params` runs outside the file pool. Not fixed.
4. (minor) SEC-P3FU87B-04: no test for the `OSError` branch after open. Not fixed.

Round 2 (fix check): SEC-P3FU87B-01 and SEC-P3FU87B-02 resolved. Verdict: APPROVE. 0 blockers, 1 major, 3 minors (the counts of its round-1 report).

## code-simplifier

Not run: it runs once per batch.

## Tests

Pass. The fix is `f864fd88`: `_jsonable` uses `allow_nan=False`, and JSON goes through it as YAML did; `read_params` and `inspect_dir` catch `TypeError`, with a fixed message ("not JSON" / "not YAML") and the file never quoted. 7 new cases in `test_req18_catalog_params_read_failures` failed before the fix. After it: 158 passed (`test_catalog.py`, `test_launch.py`, `test_relaunch.py`), 21 passed (`test_hardening.py`); ruff and mypy clean.

## Worker's assumptions and what was not done

- Not changed: `json.loads` in `schema_of` still lets `NaN` through (outside these findings).
