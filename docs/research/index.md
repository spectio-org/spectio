# Research notes: index

Dated notes of spikes and probes. Specs link to them; this page lists the ones added by the autopilot lots (older notes are listed by `ls docs/research`).

| Note | Question | Result |
|---|---|---|
| [spike-nextflow-lint-2026-12-16.md](spike-nextflow-lint-2026-12-16.md) | Does `nextflow lint` tell which pipelines need the v1 parser? | no-go |
| [spike-v1-cause-2026-12-16.md](spike-v1-cause-2026-12-16.md) | Why do bacass, funcscan and hic need `NXF_SYNTAX_PARSER=v1`? | runtime, not static |
| [g4-nf-lint-2026-12-17.md](g4-nf-lint-2026-12-17.md) | What does `nextflow lint` 25.10.4 report on them? | flags 0 of 3 (and the chipseq control); cannot set the parser |
| [pilot-path-2026-12-25.md](pilot-path-2026-12-25.md) | What does a new user need between first sign-in and a finished run on the central server? | 4 blockers; a central launch cannot finish as built |
