# Spike: does `nextflow lint` tell which pipelines need the v1 parser? (2026-12-16)

Lot T11-LINT (goal G4). Question from [cli §7.6](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit) item 4 and inbox #175: can `check` tell statically which nf-core pipelines need `NXF_SYNTAX_PARSER=v1`, given that the manifest heuristic misses bacass 2.7.0, funcscan 4.0.0 and hic 3.0.0?

**Verdict:** no-go

`check --lint` is not a safe source for `NXF_SYNTAX_PARSER`. Lint flagged 4 of the 7 pipelines that needed v1 and missed the same three the heuristic misses (hic, funcscan, bacass). It raised no false positive on the 4 pipelines that ran on v2. Keep it only as an advisory hint (see "What to do").

## Method

- Laptop (macOS), Nextflow 26.10.4 build 14435, Java 17; no cluster, no container pull.
- Shallow clones (`--depth 1 --branch <tag>`) of `nf-core/<name>` under `/tmp/nflint` (88 MB), removed afterwards. Script: `spikes/nextflow-lint/run.sh`.
- `nextflow lint -o concise .` in each clone, then `nextflow config . -profile test,docker` with the default parser and with `NXF_SYNTAX_PARSER=v1` (the failure seen on 2026-11-25, api-and-data-model §5 note).
- Group "v1" = the seven pipelines of round 7 that needed v1 (source: the lot brief and inbox #175); group "v2" = four that ran on v2. Which group each belongs to is taken from the brief, not re-run here **[to be validated: not re-run on login1]**.

## Results

| Pipeline | Group | `lint` exit | Lint errors | First lint error | `lint` time | `nextflow config` (strict) | with `v1` |
|---|---|---|---|---|---|---|---|
| chipseq 2.1.0 | v1 | 1 | 79 (12 files) | `main.nf:38:1: Module could not be parsed: …utils_nfcore_chipseq_pipeline/main.nf` | 2.8 s | **fails**: `nextflow.config:303:14: Unexpected input: '('` | ok |
| smrnaseq 2.4.1 | v1 | 1 | 11 (3 files) | `modules/local/format_fasta_mirna/main.nf:1:1: Statements cannot be mixed with script declarations` | 2.6 s | ok | ok |
| hic 3.0.0 | v1 | **0** | 0 | none (50 warnings) | 2.6 s | ok | ok |
| funcscan 4.0.0 | v1 | **0** | 0 | none (119 warnings) | 2.9 s | ok | ok |
| viralrecon 3.0.0 | v1 | 1 | 39 (8 files) | `main.nf:18:1: Statements cannot be mixed with script declarations` | 3.4 s | **fails**: `Invalid include source: conf/test_full_sispa.config` | ok |
| methylseq 4.2.0 | v1 | 1 | 3 (2 files) | `modules/nf-core/rastair/mbiasparser/main.nf:15:26: trim_OT is not defined` | 2.7 s | **fails**: `Invalid include source: conf/aws/batch/nextflow.config` | ok |
| bacass 2.7.0 | v1 | **0** | 0 | none (60 warnings) | 3.8 s | ok | ok |
| rnaseq 3.27.0 | v2 | 0 | 0 | none (81 warnings) | 5.5 s | ok | ok |
| fetchngs 1.13.0 | v2 | 0 | 0 | none (4 warnings) | 1.3 s | ok | ok |
| ampliseq 3.0.0 | v2 | 0 | 0 | none (67 warnings) | 5.5 s | ok | ok |
| demo 1.2.0 | v2 | 0 | 0 | none (4 warnings) | 1.4 s | ok | ok |

## Reading

1. **Lint separates 4 of 7.** Exit code 1 and an error count above 0 for chipseq, smrnaseq, viralrecon, methylseq; exit 0 and no error for all four v2 pipelines. So no false positive in this sample, and the exit code is enough to read it.
2. **Same blind spot as the manifest heuristic.** hic, funcscan and bacass lint clean (warnings only) and `nextflow config` passes on the strict parser. Whatever made them need v1 on login1 is not visible to a static lint of the clone on the laptop. Candidates, none tested here: a runtime-only failure, a parameter or plugin version difference, or the login1 `nextflow.sh` list being a precaution **[to be validated: re-run those three on login1 without `NXF_SYNTAX_PARSER`]**.
3. **`nextflow config` adds one detector only for the config class.** It fails on chipseq, viralrecon and methylseq (all lint-positive already) and not on smrnaseq. It adds nothing over lint.
4. **Cost is small.** 1.3 to 5.5 s per pipeline on the laptop, clone not included. Lint needs the full clone, not only the manifest, so `check` would have to fetch the tag first.
5. **Warnings are noise** for this purpose (4 to 258 per pipeline, including deprecations that every pipeline has).
6. A lint error does not say "needs v1": it says the code is not valid strict syntax, which is the right reading for a pipeline that must stay on v1, but it also fires on plain bugs (e.g. `trim_OT is not defined` in a vendored module).

## What to do

- **No-go for `check --lint` as the way to set `NXF_SYNTAX_PARSER`.** A pipeline that lints clean may still need v1 (3 of 7), so the value must still come from the catalog entry or the launch, as cli §7.6 item 4 already says.
- **Optional, low cost:** `check` may report `lint: errors (N)` as a hint "strict syntax errors, v1 probably needed", from `nextflow lint -o json` on a clone, with exit 1 as the signal. It never decides the value. This is a design choice for Thomas, not made here.
- The wrapper's hard-coded list cannot be dropped on this evidence alone: bacass, funcscan and hic stay on it until their cause is found on login1.

## Sources

- `nextflow lint` options read from `nextflow lint -help` (26.10.4) on 2026-12-16; docs: <https://docs.seqera.io/nextflow/cli#lint> and <https://docs.seqera.io/nextflow/strict-syntax> **[to be validated: URLs not fetched in this run]**.
- nf-core issues for the two config cases: nf-core/viralrecon#606, nf-core/methylseq#607 (as cited in dev-environment-and-testing §10.2).
- Raw outputs: `/tmp/nflint/*.out` (deleted after the run); reproduce with `spikes/nextflow-lint/run.sh`.
