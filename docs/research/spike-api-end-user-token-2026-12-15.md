# Spike: an end-user token that launches and polls (G2-SPIKE-API-TOKEN)

*2026-12-15. Throwaway; code in `spikes/api-end-user-token/`, outside the product tree. Branch: the driver's `lot/G2-SPIKE-API-TOKEN` (not `spike/api-end-user-token`).*

## 1. Verdict

**GO.** The smallest token slice of [interop §6](interop-2026-12-15.md) works end to end with about 200 lines of standard-library Python: a personal access token with `runs:launch` and `runs:read`, stored as a hash, shown once and revocable, launches a corpus pipeline and is polled to the end by a script. Poll first, confirmed (§4).

## 2. What was built

| File | What |
|---|---|
| `server.py` | A throwaway server: token store (SQLite), `POST/GET/DELETE /api/v1/tokens` (admin key), `POST /api/v1/runs` (`runs:launch`), `GET /api/v1/runs/{id}` (`runs:read`, owner only), `GET /ga4gh/wes/v1/service-info` (no auth). A launch runs `nextflow run tests/pipelines/synthetic/nextflow/main.nf` in a temp directory (local executor, 86 tasks, about 20 s). |
| `demo.py` | The transcript below. |
| `test_token.py` | Four fast checks: expired token, 403 vs 404, admin key is not a user token, service-info without auth. |

Run it: `python3 spikes/api-end-user-token/demo.py` (needs `nextflow` and Java on the PATH; Nextflow 26.10.4, Java 17 here) and `python3 spikes/api-end-user-token/test_token.py`.

## 3. Transcript

Run on 2026-12-15, Python 3.14, macOS; tokens truncated to 12 characters, long lines cut.

```text
1. WES service-info (no auth) advertises how to authenticate
  GET /ga4gh/wes/v1/service-info -> 200 {"id": "org.spectio.spike", "name": "Spectio (token spike)", "type": {"group": "org.ga4gh", "artifact": "wes", "version": "1.1.0"}, "workflow_type_versions": {"NFL": {"workflow_type_version"
2. Admin mints a launch+read token (returned once) and a read-only token
  POST /api/v1/tokens -> 201 {"id": "tok_235264fa", "token": "spt_kk0_Dxgx\u2026", "scopes": ["runs:launch", "runs:read"], "note": "shown once"}
  POST /api/v1/tokens -> 201 {"id": "tok_63f999b8", "token": "spt_H_MNYrc0\u2026", "scopes": ["runs:read"], "note": "shown once"}
  POST /api/v1/tokens -> 400 {"error": "lifetime_over_1_year"}
  POST /api/v1/tokens -> 400 {"error": "unknown_scope", "allowed": ["runs:launch", "runs:read"]}
3. At rest: only a SHA-256 digest, never the token
  stored hash of token 1: be3e1b1689cec823…  (token string absent from every column: True)
4. Refusals
  POST /api/v1/runs -> 403 {"error": "insufficient_scope", "required": "runs:launch", "granted": ["runs:read"]}   [WWW-Authenticate: Bearer error="insufficient_scope", scope="runs:launch"]
  POST /api/v1/runs -> 401 {"error": "invalid_token"}   [WWW-Authenticate: Bearer error="invalid_token"]
  POST /api/v1/runs -> 401 {"error": "invalid_token"}   [WWW-Authenticate: Bearer error="invalid_token"]
5. Launch the synthetic Nextflow pipeline with the full token and poll to the end
  POST /api/v1/runs -> 202 {"id": "run_e9fa8967", "state": "QUEUED"}
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "RUNNING", "owner": "alice"}
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "RUNNING", "owner": "alice"}
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "RUNNING", "owner": "alice"}
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "RUNNING", "owner": "alice"}
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "RUNNING", "owner": "alice"}
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "COMPLETE", "owner": "alice"}
  final state COMPLETE after 20s
6. Revoke the launch token; it stops working at once, the read token still works
  DELETE /api/v1/tokens/tok_235264fa -> 204 {}
  POST /api/v1/runs -> 401 {"error": "invalid_token"}   [WWW-Authenticate: Bearer error="invalid_token"]
  GET /api/v1/runs/run_e9fa8967 -> 200 {"id": "run_e9fa8967", "state": "COMPLETE", "owner": "alice"}
7. Token metadata (no secret): last-used time and IP
  GET /api/v1/tokens -> 200 [{"id": "tok_235264fa", "name": "galaxy-tool", "owner": "alice", "scopes": "runs:launch runs:read", 
```

Exit code 0; final state `COMPLETE` after 24 s; 4 tests OK.

## 4. Findings

1. **Poll vs push: poll first confirmed.** One launch, then `GET /api/v1/runs/{id}` every 4 s with a *read-only* token took 7 polls and needed nothing inbound. A Galaxy tool, a LIMS or cron can do this today. Two details for the product: the launcher and the poller can hold different tokens (least privilege, as in the transcript), and the poll must be cheap (one indexed row read), since clients poll at their own rate. SSE for interactive clients and CloudEvents webhooks after I1 and G5 stay as in [interop §6](interop-2026-12-15.md) (assumed, pending Thomas).
2. **Revocation is immediate**, because an opaque token is looked up on every request. After `DELETE` the launch token got 401 at once, and the read-only token kept working. A JWT-style personal token would need a deny-list to match; auth §3 already says opaque, so keep it.
3. **401 vs 403.** No, unknown, revoked or expired token: 401 with `WWW-Authenticate: Bearer error="invalid_token"`. Valid token, missing scope: 403 with `error="insufficient_scope", scope="runs:launch"` and the granted scopes in the body. That is the Bearer-token usage of [RFC 6750 §3](https://www.rfc-editor.org/rfc/rfc6750#section-3) **[to be validated: header grammar against the RFC text]**.
4. **Owner isolation is a 404.** A valid `runs:read` token asking for another user's run gets 404, not 403, so run ids do not leak. In the product the rule is project membership, not a single owner (auth §5 **[to be validated: section number]**).
5. **Hash at rest.** A random 256-bit secret needs only an unsalted SHA-256 digest; the test checks the token string is in no column. The `spt_` prefix is not needed for security but lets secret scanners and users recognise a leaked token.
6. **WES.** `service-info` with `auth_instructions_url` is served without auth. [WES 1.1](https://github.com/ga4gh/workflow-execution-service-schemas) requires that field and has no `securitySchemes` (interop §6), so the URL must point to a prose page: "`Authorization: Bearer <personal access token>`, scopes `runs:read`, `runs:launch`". Only the stub was built; the `/runs` WES facade is not.
7. **Not covered** (throwaway): TLS, rate limits, a real database migration, multi-user project checks, `gates:decide`, service-account tokens, last-used write cost (one UPDATE per request here; the product should batch it), clock skew.

## 5. The smallest token slice for the product

- One table `personal_access_tokens`: `id`, `name`, `user_id`, `sha256`, `scopes`, `expires_at` (at most 1 year), `revoked_at`, `last_used_at`, `last_ip`.
- `POST /api/v1/tokens` returns the secret once; `GET` lists metadata only; `DELETE` revokes. Creation by a signed-in user in the browser session (the spike used an admin key), and `spectio token create|list|revoke` in the CLI.
- Scopes: `runs:launch` and `runs:read` only. Unknown scopes are refused at creation.
- A token never exceeds its owner's rights: its effective permission is the intersection of its scopes and the user's project roles (not exercised here).
- Same bearer path for the future WES facade and for LabID's call (G5).

## 6. Proposals for the spec (not applied)

Auth §3 stays as written. Proposed additions, for `/apply-findings`:

1. Name the token prefix (`spt_`) and the 401 / 403 / 404 behaviour of findings 3 and 4 in the PAT row or a new §3.x.
2. State that the PAT scopes of 0.0.x are exactly `runs:read` and `runs:launch`; `gates:decide` waits for a gate-decision lot.
3. State that last-used is updated at most once a minute per token (finding 7).
