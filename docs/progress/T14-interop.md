# T14 · Interop evaluation: Galaxy, Open OnDemand, the end-user API, the depictio AI

!!! info "2026-12-17 · `lot/G2-PROGRESS` · go / no-go per integration done, three spikes run, nothing integrated"

![Go or no-go per integration. Lane 1, Galaxy: I1 go with a condition (the token never travels as a plain tool parameter), I2 go, I3 no-go, I4 go read only from Galaxy and no-go toward Galaxy. Lane 2, Open OnDemand: I5 go, I6 go with four conditions, I6b no-go, I6c go. Lane 3, end-user token: I7 go, two scopes, hashed at rest](../assets/diagrams/t14-interop-verdicts_light.png#only-light)
![Go or no-go per integration. Lane 1, Galaxy: I1 go with a condition (the token never travels as a plain tool parameter), I2 go, I3 no-go, I4 go read only from Galaxy and no-go toward Galaxy. Lane 2, Open OnDemand: I5 go, I6 go with four conditions, I6b no-go, I6c go. Lane 3, end-user token: I7 go, two scopes, hashed at rest](../assets/diagrams/t14-interop-verdicts_dark.png#only-dark)

This is [next-wave T14](../playbooks/next-wave.md): the G2 interop evaluation, scoped by the [interop note](../research/interop-2026-12-15.md) as a sourced compatibility matrix, a go / no-go per integration and one throwaway spike per ecosystem. Research only: nothing integrated into the product, Sherlock assessed from public docs only. The three spikes have their own notes: [Galaxy both ways](../research/spike-galaxy-both-ways-2026-12-15.md), [Open OnDemand Batch Connect](../research/spike-ood-batch-connect-2026-12-15.md) and [the end-user token](../research/spike-api-end-user-token-2026-12-15.md). All three used stand-ins: nothing was tested on a real site, and two points can only be settled at one (see Next).

## What changed

- **Nothing in the product.** The outcome is the matrix (I1–I9, grouped by ecosystem) and a final verdict per integration. Every verdict is a recommendation *(assumed — pending Thomas)*: G2 has no human gate, and a no-go can be reopened when its reason no longer holds.
- **Galaxy, both ways.** I1 go on one condition (the token must not travel as a plain tool parameter), I2 go as an output sink plugin, I3 (Galaxy as a compute backend) no-go, I4 go Galaxy → Spectio, read only through the shared `GalaxyRunCrateSniffer`, no-go the other way.
- **Open OnDemand.** I5 go, no code. I6 go with four conditions (below). I6b (Passenger app) no-go: ASGI under Passenger is undocumented. I6c go as a UX reference for the G7 boards.
- **End-user API (I7).** Go, backed by S3, and S1 ran on the S3 token: `runs:launch` and `runs:read`, an opaque `spt_` token, hashed at rest, revocable by lookup. Poll first confirmed.
- **depictio AI (I9).** No-go for integration in this period (nothing merged upstream, PR #964 open); go as a written use case (note §7): an agent with scoped tokens calls Spectio's MCP facade, then depictio's MCP server, with `spectio.run.dashboard_ready` as the hand-off.

## Evidence

Final verdict per integration (note §10.2):

| # | Integration | Final verdict |
|---|---|---|
| I1 | Galaxy tool launches a Spectio run | **Go**, on one condition |
| I2 | Spectio publishes into a Galaxy history | **Go** |
| I3 | Galaxy as a compute backend | **No-go** |
| I4 | RO-Crate exchange with Galaxy | **Go** read only Galaxy → Spectio; **no-go** back |
| I5 | Open OnDemand link to Spectio | **Go** |
| I6 | Open OnDemand serves a personal Spectio | **Go**, with four conditions |
| I6b | Open OnDemand Passenger app | **No-go** |
| I6c | Open OnDemand as a UX reference | **Go** |
| I7 | Spectio API for end users | **Go** |
| I8 | Sherlock as a reference site | **Go** documented; **no-go** for any test on it |
| I9 | depictio AI as a use case | **No-go** for integration; **go** as a use case |

- **S1, Galaxy both ways.** A 30-line tool launched the corpus pipeline, polled it to `COMPLETE` and put `counts_matrix.tsv` in the history as a `tabular` dataset, with a **personal access token** (not the server key); a BioBlend script with a per-user key created a history and uploaded 4 outputs, all `ok`, unreadable by another user. Not shown: a real site's job egress, large files, a long run, a Galaxy behind a reverse proxy, any real Spectio code.
- **S2, Open OnDemand.** The proxy path works end to end behind `/rnode/<host>/<port>/`. The four conditions: relative links only, or absolute `/api/...`, `/events` and `/static/...` return 404; a trailing-slash redirect; the run head as its own scheduler job — a detached head survived the server locally, but on SLURM stays in the job's cgroup **[to be validated on a SLURM site]**; Spectio keeps its own sign-in and does not trust `X-Forwarded-User`, and the port is reachable by other users. Not tested: a real SLURM adapter, WebSocket, TLS.
- **S3, end-user token.** About 200 lines of standard-library Python: a token with `runs:launch` and `runs:read`, stored as a hash, shown once and revocable, launches a corpus pipeline and is polled to the end (7 polls, nothing inbound).

Also **[to be validated]**: I1's safe route (Galaxy `<credentials>` with a vault) read from source only; I2 untested with files over a few MB, collections or URL pulls. The missing base-path setting in `web/` is confirmed at `836b8232` ([note §11](../research/interop-2026-12-15.md#11-verification-2026-12-17)).

## Next

- The spec lines are applied: Open OnDemand modes in [schedulers §6.2](../specs/schedulers-and-monitoring.md) (G2-OOD-SPEC), personal tokens in [auth §3.2](../specs/authentication-and-access.md) (G2-PAT-SPEC).
- The fact-check of 2026-12-17 ([note §11](../research/interop-2026-12-15.md#11-verification-2026-12-17)) answered the rest: Galaxy has no RO-Crate import (up to 26.2); ASGI under Passenger stays undocumented (upstream issue open); Sherlock lists no Snakemake module; Galaxy's `auth_instructions_url` is the placeholder `"TODO"`; the CFSAN/FDA article was read in full.
- Still open **[to be validated]**, because only a real site can settle them: Galaxy job egress to a Spectio server; what a SLURM site does with a detached run head at job end (the cgroup point).

## Figures and media

- `t14-interop-verdicts` (sketch pair above; script `tools/diagrams/t14_interop_verdicts.py`): the nine verdicts of note §10.2 in three lanes.
- Spike screenshots of the Open OnDemand proxy are in `docs/assets/media/spike-ood/` and are shown in the [spike note](../research/spike-ood-batch-connect-2026-12-15.md).
