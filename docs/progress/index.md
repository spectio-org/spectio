# Progress

Where the work stands. The design is done; the first version, [0.0.1](../roadmap/index.md), is being built.

<!-- spectio:progress-strip -->

What each step changed and how it was checked: one page per step, by wave (this developer build only; documentation-system §1).

<!-- spectio:progress-table -->

## Steps outside the pipeline

- [APPLY4 · Apply Thomas's 2026-10-28 answers on cluster access](W4/APPLY4.md): PR #47 and the fixes of its doc review (running).
- [APPLY5 · Runs started from a terminal in 0.0.1](W4/APPLY5.md): monitor only, bridges published in the engines' catalogues (running).
- [APPLY6 · Stages in 0.0.1, declared or detected](W4/APPLY6.md): stages above the processes or rules list, detected from nf-core subworkflows and Snakemake rule files, shown on four example pipelines (running).
- [APPLY7 · Job files and run tools in 0.0.1](W4/APPLY7.md): each job's files from its work directory, the run's own logs, resume, a failure summary with the SLURM reason, results and reports read-only, copy and copy to a new launch, and resources per task (running).
- [APPLY8 · `nf-spectio` enabled with `NXF_PLUGINS_DEFAULT`](W4/APPLY8.md): inbox #69 decided; the bridge is added per run next to an nf-core pipeline's own plugins, with Seqera Platform unaffected (running).
- [FONT1 · The hand-drawn figures switch to Excalifont](W4/FONT1.md): Thomas's choice of font; all 32 figures re-rendered, the font still uncommitted (running).
- [OPEN1 · The laptop command becomes `spectio open`](W4/OPEN1.md): one package, `spectio`, carries the laptop command; the `spectio-open` package and PyPI name are dropped (running).
- [NAMES · Prepare the four package-name claims](W4/NAMES.md): a manual PyPI trusted-publishing workflow, three working `0.0.0` packages and the guide for the registry and PyPI claims; nothing published (running).
- [T1 · The corpus, run through Spectio on the login node](T1-corpus.md): 17 real runs on `login1` through the HTTP API, with the matrix, the failures and six issue drafts (done).
- [T17 · Autopilot v2: a queue, a fresh session per lot, and a direction review](T17-autopilot-v2.md): ready.py gates, the run.sh --auto driver, steer and verify, one watched lot (running).
- [T5 · Spectio deployed on Kubernetes: a test and a production instance](T5-deploy.md): the Git fetch guard, daily backups, two instances running, site SSO requested (running).
- [T2 · The G5 ecosystem-flow demo: LabID → Spectio → depictio](T2-ecosystem-flow.md): the g5-flow.sh demo script, with a real LabID (--labid-local) and a real depictio with a dashboard template (--depictio-local); the Spectio step still a stub (running).
- [T9 · Access levels: a group tutor, read only](T9-access-levels.md): the tutor group role built (migration 0024, authz read only, `role` in /me groups); support, IT and the duplicate still open in inbox #205 (running).
- [T12 · Gates: stop after a stage, decide, continue](T12-gates.md): a gate declared in `spectio.yml` stops a Nextflow or Snakemake run, is listed and decided by API and on the Review page (running).
- [T11 · Any pipeline: spectio check over the corpus and the catalogs](T11-any-pipeline.md): the static check of cli §7, run over the corpus and both catalogs; 234 of 311 ready, 66 overlay, 11 unsupported (running).
- [T14 · Interop evaluation: Galaxy, Open OnDemand, the end-user API, the depictio AI](T14-interop.md): the G2 compatibility matrix (I1–I9) with a go / no-go per integration and three throwaway spikes on stand-ins; nothing integrated (done).
- [T3 · UI redesign: every ui-spec page on the canon](T3-ui-redesign.md): comparison boards A/B drawn for Runs, Performance and Target, A recommended; all three picks open, nothing built (running).
- [UILITE · The 0.0.1 lite boards: review, stages and Thomas's design requests](W4/UILITE.md): four screens, stages with their processes, logos and collapsible sections (running).
