# Milestone review — G5 (2026-12-17)

Scope: the code of the G5 lots on `autopilot/integration`: PAT tokens (e7c1fd71), RO-Crate route (caabca76), `dev/demo/**` and `dev/minikube/up.sh` (02c86cb1, 311b7589, a43410ab, 01860696, 4d8393d4, 6bd0baac). Both reviewers were Sonnet agents, read-only. No cluster, no images.

## Verdicts

- code-reviewer: **approve** (0 blockers, 0 majors, 8 minors, 2 simplify).
- security-reviewer: **approve** (0 blockers, 0 majors, 8 minors).

## What holds up (both reviewers)

- PAT secret `spt_` + 256 bits; only the SHA-256 digest is stored (unique index); shown once, `Cache-Control: no-store`.
- Live lookup per request: revocation and expiry are immediate; a disabled owner gets 401; the token is bound to the owner's principal; a bearer never falls back to the cookie.
- Scopes: `runs:read` only for GET/HEAD on the runs API, `runs:launch` for `POST /runs`, everything else 403 (token routes included). Owner-only list and revoke (404 for others).
- RO-Crate route sits behind `authz.check_run` (invisible run = 404), reads DB fields only.
- No secrets, tokens, EMBL hosts or home paths in `dev/demo/**`, result files, the cast or the shots; compose ports bind to 127.0.0.1.

## Findings (all minor; recorded, not fixed except where noted)

| # | Where | Finding | Source |
|---|---|---|---|
| 1 | `auth/tokens.py:46-62` | `runs:read` is a prefix allow-list: every future GET under `/api/v1/runs…` becomes token-readable unreviewed. Add a test pinning the token-reachable (method, path) set from `app.routes`. | SR-1 |
| 2 | `tests/api/test_authz_matrix.py:105-115` | `GET /runs/{id}/ro-crate` is missing from the read matrix (cross-user and admin 404 untested). | SR-2 |
| 3 | `api/ro_crate.py:42` | `result.@id` is the absolute server `results_dir` (not an IRI; forwarded to LabID/depictio); the workflow `@id` is the raw `location` (git userinfo would be forwarded). Strip URL userinfo; emit a relative or served URL. | CR-1, SR-3 |
| 4 | `api/tokens.py:60-130` | No per-user cap on tokens, no purge of expired rows; launches by token log the owner with no token id; failed bearer attempts are not logged. | CR-2, SR-4 |
| 5 | `auth/middleware.py:131` | `last_ip` is `request.client.host` (the proxy address behind the co-hosting proxy); use the forwarded address only when `trusted_proxies` is set. | SR-5 |
| 6 | `api/tokens.py:67-72` | Name rule split across `min_length` and a manual check (pydantic `StringConstraints` would hold it). Left: it would change the 422 shape. | CR-4 |
| 7 | `dev/demo/g5-minikube.sh:28,30` | The exit trap stops the shared `spectio` minikube profile even when the script did not start it. | CR-5 |
| 8 | `dev/demo/*.sh` | Bearer token and ticket on the curl argv (visible in `ps` for the call; one-day tokens revoked on exit). | CR-7, SR-6 |
| 9 | `dev/demo/labid-local.sh:14`, compose files | `labid-server:latest`, `rabbitmq:3`, `alpine:3` float; the LabID source is pinned. | CR-6, SR-7 |
| 10 | `dev/demo/depictio/compose.yml`, `labid-local.sh:19` | Static throwaway credentials (`minio123`, `g5-demo`); add a "demo only" comment. | SR-8 |

Not issues: the RO-Crate tests import `bearer` and `mint` from `test_tokens` (a shared helper in `conftest.py` would be cleaner); the `g5-flow.sh:190` scope step relies on the middleware refusing before the route (pinned by `test_a_read_token_reads_and_cannot_launch`).

## Fixed

- Simplify (CR-3): `needed()` in `auth/tokens.py` collapsed to one condition, same behaviour. No other simplification (a separate `code-simplifier` agent was not worth its cost for one expression).

## Commands

```
uv run --locked pytest -q packages/spectio-server/tests/api/test_tokens.py packages/spectio-server/tests/api/test_ro_crate.py
  18 passed in 3.43s   (before and after the simplification)
uv run --locked ruff check packages/spectio-server/src/spectio_server/auth/tokens.py   All checks passed!
```

## Inbox

No finding needs Thomas. Findings 1, 3 and 4 are worth a small lot (route-set pin test, crate IRIs, token cap); proposed as a successor.
