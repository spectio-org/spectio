# Documentation map

## Reading order

1. [MVP 0.0.1](specs/mvp-0.0.1.md): what the first version does, with the spec sections and UI boards for each feature; version contents are owned by [dev environment §15](specs/dev-environment-and-testing.md#15-what-ships-in-which-version).
2. [Synthesis](specs/synthesis.md): feasibility, engines, existing tools, the recommended stack, risks and phasing.
3. [UI spec](specs/ui-spec.md): navigation, status system, every screen, phone and tablet.
4. [Checking scenarios](specs/checking-scenarios.md): the review model (items × checks × evidence × decisions) across the nf-core pipelines, and the five review views.
5. [API and data model](specs/api-and-data-model.md): headless use, endpoints, identity and tenancy, database schema, events, RO-Crate, depictio compatibility (§13).
6. [Plugin architecture and packaging](specs/architecture-plugins-and-packaging.md): plugin kinds and contract; Python bundle, Docker Compose and Kubernetes; the background-task mechanism and message brokers (§7.6) *(assumed — pending Thomas, inbox #29)*.
7. [Schedulers and monitoring](specs/schedulers-and-monitoring.md): SLURM and other HPC schedulers, Kubernetes, pending reasons, accounting, capacity and pre-flight checks.
8. [Administration and operations](specs/admin-and-operations.md): users and groups, branding, the background-task ledger and screen (§3.1) *(assumed — pending Thomas, inbox #29)*, logs, health, backups, restore, migrations, maintenance.
9. [CLI and shared libraries](specs/cli-and-shared-libraries.md): the `spectio` command tree, server profiles, and the libraries shared with depictio and LabID.
10. [depictio ecosystem reuse](specs/depictio-ecosystem-reuse.md): what Spectio depends on, shares, copies, calls or leaves.
11. [Dev environment and testing](specs/dev-environment-and-testing.md): toolchain, local SLURM (sind) and Kubernetes (kind with Kueue), isolated scenarios, test tiers, dev previews (Cloudflare Pages, Codespaces) and the public instance (§7), Claude in the development loop, release stages (§14) and what ships in which version (§15).
12. [Authentication and access](specs/authentication-and-access.md): instance modes, sign-in methods (password, magic links, share links, OIDC, SAML, depictio trust), sessions and tokens, pipeline provisioning, the auth test matrix.
13. [Telemetry and analytics](specs/telemetry-and-analytics.md): anonymous install telemetry, local activity analytics, and the web-analytics plugin kind (GA4, Umami, Plausible, Matomo, PostHog).
14. [Documentation system](specs/documentation-system.md): the docs site and landing page, docs written and reviewed at every step, sketch diagrams, screenshots, casts and combined captures, changelog, PR bodies, auto-merge.

## Playbooks and reviews

- [Progress](progress/index.md): one page per pipeline step, written while the step runs.
- [Autopilot](playbooks/autopilot.md): runs the whole pipeline ([`pipeline.yaml`](playbooks/pipeline.yaml)) unattended in five waves, with the [triage policy](playbooks/triage-policy.md) deciding what needs Thomas.
- [Next phase](playbooks/next-phase.md): the prompt behind each pipeline step (review rounds, development layer, test infrastructure, planning).
- [Inbox](reviews/inbox.md): the only place Thomas needs to look between runs.
- [Reviews](reviews/README.md): one file per review round, and the finding format.
- [Glossary](glossary.md): the codes W, F, R, D, T, P, TRIAGE, APPLY and GO, finding prefixes, severities, statuses and product terms.

## Decisions

The [decision log](decisions/log.md) is append-only and dated: what was decided, why, and where it is specified. New decisions use the [decision record template](decisions/README.md).

Decision records: [0001 · Nextflow reports through nf-spectio, not the Tower protocol](decisions/0001-nextflow-through-nf-spectio.md) (2026-10-26).

## Research

Working notes are dated and kept as written. Specs cite them. When something changes, a new note is added; old notes are not rewritten.
- [depictio harmonisation](research/depictio-harmonization.md): identity, tenancy and hand-off.
- [depictio administration and operations](research/depictio-admin-ops.md).
- [depictio CLI, models and packaging; LabID CLI](research/depictio-cli-packaging.md).
- [depictio frontend, branding, users and groups](research/depictio-frontend-admin.md).
- [depictio and LabID re-audit](research/depictio-audit-2026-10-26.md) (2026-10-26): what the earlier depictio notes got wrong, LabID server facts, and the request status.
- [depictio authentication](research/depictio-auth-2026-10-26.md), [depictio docs system](research/depictio-docs-system-2026-10-26.md), [test corpus and CI](research/corpus-and-ci-2026-10-26.md), [real corpus on CI runners](research/corpus-ci-2026-10-27.md) (T7: runner measurements, failure causes, tier moves), [budget governor and telemetry](research/budget-and-telemetry-2026-10-26.md).
- [One QC pipeline for Spectio gates and depictio dashboards](research/depictio-qc-integration-2026-10-26.md): how both apps render the same QC results; the proposal is in [api §13.6](specs/api-and-data-model.md).
- [Adoption and positioning](research/adoption-and-positioning-2026-10-26.md): who the first users are, where to find them, and how not to fight Seqera.
- Spikes: [synthetic pipelines](research/spike-synthetic-pipelines-2026-10-26.md), [docs media tooling](research/spike-docs-media-tooling-2026-10-26.md), [cloud environment](research/spike-cloud-env-2026-10-26.md).
- [Landscape](research/landscape-2026-10-26.md): prior art, GA4GH standards and a neutral comparison of Spectio with other tools.
- [Checkpoints, conditional and skipped jobs, temporary outputs, and SLURM efficiency](research/dag-temp-slurm-efficiency-2026-11-07.md) (2026-11-07): what Snakemake, Nextflow and SLURM give for each; owners: [ui-spec §5.2](specs/ui-spec.md#52-checkpoints-conditional-execution-and-temporary-outputs) and [schedulers §3.6](specs/schedulers-and-monitoring.md#36-efficiency-per-job-and-per-process-or-rule).
- [Spike: gates on Snakemake](research/spike-snakemake-gates-2026-12-22.md) (2026-12-22): stop after a stage with `--until`, what a checkpoint hides, `temp()` files and `onsuccess`; owner: [checking-scenarios §12.3](specs/checking-scenarios.md#123-stage-boundaries).
- [Spike module-run](research/spike-module-run-2026-11-10.md) (2026-11-10): `nextflow module run` with nf-spectio and Snakemake rule targets, for runs that target one module or rule; owner: [api §5.10](specs/api-and-data-model.md#510-run-target-one-module-or-one-rule-002).
- [Spike end-user API token](research/spike-api-end-user-token-2026-12-15.md) (2026-12-15): a personal access token (`runs:launch`, `runs:read`) that launches a corpus pipeline and is polled to the end; GO, poll first confirmed; owner: [auth §3](specs/authentication-and-access.md#3-sessions-and-tokens).
- [Spike Galaxy both ways](research/spike-galaxy-both-ways-2026-12-15.md) (2026-12-15): a Galaxy tool launches and polls a corpus run with a personal token, and a BioBlend script publishes outputs into a history; GO for I1 and I2, with the FAQ "Spectio and Galaxy"; owner: [interop 2026-12-15](research/interop-2026-12-15.md).
- [Spike Open OnDemand Batch Connect](research/spike-ood-batch-connect-2026-12-15.md) (2026-12-15): `spectio serve` as a Batch Connect app behind `/rnode/<host>/<port>/` in OOD's demo container; GO for I5 and I6 with four conditions, I6b no-go; owner: [interop 2026-12-15](research/interop-2026-12-15.md), spec lines in [schedulers §6.2](specs/schedulers-and-monitoring.md).
- [Interop evaluation](research/interop-2026-12-15.md) (2026-12-15, verified 2026-12-17): Galaxy, Open OnDemand, Sherlock, the end-user API and the depictio AI; a go / no-go per integration (I1–I9); owner of the interop verdicts.
- [EMBL login node audit](research/2026-11-08-embl-login-node-audit.md) (2026-11-08): Slurm, loopback isolation, Unix sockets and `spectio serve` on a real login node; the recommendation for inbox #109 rule 5.
- `research/data/`: the nf-core survey behind the checking scenarios (`analysis.json`, `classes.json`, `nfcore_released.tsv`, `nfcore_repos.tsv`, and `fetch.sh`, which recreates the sparse clones).
- `research/depictio-shots/`: depictio screenshots used for comparison.

## Conventions

- **Language.** English for everything in this repository.
- **Spec header.** Every spec starts with a status line (`draft vX.Y · date · author`) and its companion docs.
- **Stable sections.** Section numbers are kept stable so other docs can cite `file.md §n`. A new section gets the next number; it does not renumber old ones.
- **Facts carry their source.** A fact about another tool (Nextflow, Snakemake, SLURM, depictio…) gives its source: a link, or a file and line in a dated audit. Anything not verified is marked **[to be validated]** or *inferred*.
- **Diagrams.** Explanatory figures are hand-drawn sketches from `tools/diagrams/` (light/dark PNG pairs, SVG committed). Small structural diagrams inside specs stay in Mermaid fenced blocks. See [documentation system §0](specs/documentation-system.md#0-decisions-in-brief).
