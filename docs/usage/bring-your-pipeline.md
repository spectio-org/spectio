---
icon: material/source-repository
---
# Bring your pipeline

You have a Nextflow or Snakemake repository and want to run it with Spectio. Start with `spectio check`: it says, before any launch, what the pipeline offers and what Spectio would have to add. The contract is [cli §7](../specs/cli-and-shared-libraries.md#7-spectio-check-a-static-capability-report-t11-2026-12-15).

The check is static. It reads files and launches no engine, container or scheduler. It matches text patterns and does not parse like the engine, so `ready` is a reading, not a proof that the run will succeed.

## 1. Run the check

```bash
spectio check /path/to/my-pipeline
spectio check nf-core/demo --rev 1.2.0
```

The location is an absolute or relative directory, `owner/repo`, or an `https://` or `ssh://` Git URL. A directory is read in place. A repository is cloned to a temporary directory, removed when the command ends. `--rev` takes a tag, a branch or a commit.

| Option | Default | Meaning |
|---|---|---|
| `--software` | `apptainer` | how the launch would deploy software: `apptainer`, `singularity`, `docker`, `conda` or `none` |
| `--profile` | `test` | the profile the launch would add (`''` for none) |
| `--engine-version` | none | the engine your site runs; without it, a minimum version is reported, not judged |
| `--json` | off | the report as one JSON object |

A real run on a small fixture from the Spectio repository (`packages/spectio/tests/test_check_fixtures/nf_old`):

```console
$ spectio check packages/spectio/tests/test_check_fixtures/nf_old
packages/spectio/tests/test_check_fixtures/nf_old: nextflow
  name              nf-core/oldfixture
  version           None
  parameter_schema  None
  profiles          4: conda, docker, singularity, test
  test_profiles     1: test
  configfile        params file (-params-file), checked against the schema
  containers        1
  conda             1
  modules           modules/nf-core 1, modules/local 0, subworkflows/nf-core 0, subworkflows/local 0
  entry_scripts     1: main.nf
  checkpoints       None
  min_engine        !>=22.10.1
  plugins           0: 
  syntax            not determined statically
  overlay: apptainer.enabled = true (the pipeline has no 'apptainer' profile ('singularity' is there))
  note: written for Nextflow !>=22.10.1, before the strict parser was the default: it may need NXF_SYNTAX_PARSER=v1 (a heuristic: round 7 also needed v1 for pipelines that ask for 25.10.4)
  note: 'test' sets params.max_* (the template before resourceLimits)
  note: BWA_INDEX (modules/nf-core/bwa/index/main.nf) sizes its memory from an input's bytes: on tiny test files it can round to 0 MB, which SLURM reads as a whole node; if so, withName: BWA_INDEX { memory = 1.GB }
verdict: overlay
```

Read the last line first, then the `overlay`, `unsupported` and `launch value` lines. A `note` is something to know that the check cannot decide.

## 2. The verdict

| Verdict | Meaning | Exit code |
|---|---|---|
| `ready` | nothing to add to the pipeline's configuration; launch values may be listed | 0 |
| `overlay` | Spectio would have to add configuration for this launch to work | 20 |
| `unsupported` | no launch can work as things are | 21 |

Exit code 1 means the location could not be read or fetched (or the revision was refused); 2 is a usage error. A script can therefore tell a verdict from a failure ([cli §7.3](../specs/cli-and-shared-libraries.md#73-verdict-and-exit-codes)).

## 3. What an overlay is

An overlay is configuration that sits beside your pipeline: a config file or a profile it does not have. Spectio never changes your repository to get one. The check also lists *launch values*, such as `--cores N beside --jobs`, which Spectio sets on the command line. Every place where Spectio sets something around a pipeline is listed in the [zero-intrusion audit](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit).

The verdict is advice: it never refuses a launch. The overlay is not applied silently either, so you choose what to do with it.

## 4. Common reasons and what to do

On 179 public pipelines, 131 were `ready` with no overlay, 47 needed one and 1 was unsupported (`docs/progress/check-report.md` in the repository, 2026-12-15). The counts come from the check, not from runs.

### `a container image` (Snakemake, 34 pipelines)

No rule and no top-level `container:` names an image, so Apptainer has nothing to start. If the rules declare `conda:` environments, deploy with conda instead:

```bash
spectio check /path/to/my-pipeline --software conda
```

Read the note about rules with no conda environment: they use whatever software the engine has. A Snakemake launch without a profile deploys with the [environment](environments.md)'s software list, which by default is conda and Apptainer, as far as the machine has them. If your tools are already installed where tasks run, check with `--software none`.

### `apptainer.enabled = true` (Nextflow, 13 pipelines)

The pipeline has no `apptainer` profile. All 13 have a `singularity` one. Either:

- use the `singularity` profile, if your machine provides Singularity (`--software singularity`), or
- write the line `apptainer.enabled = true` in a `.config` file in your home directory and give it at Launch as the [extra config file](run-resources.md). Nextflow reads it through `-c` ([Nextflow configuration](https://www.nextflow.io/docs/latest/config.html), [Apptainer settings](https://www.nextflow.io/docs/latest/container.html#apptainer) **[to be validated]**).

These pipelines were not run with Apptainer this way, so treat the first run as a test.

### `neither a Nextflow nor a Snakemake pipeline` (1 pipeline)

Spectio looks for `nextflow.config` or `main.nf` (Nextflow), or `workflow/Snakefile` or `Snakefile` (Snakemake). If your pipeline sits in a subdirectory, clone the repository and give that directory's path. CWL and WDL are not supported yet ([roadmap](../roadmap/index.md)).

### `the pipeline needs … the engine is …`

This appears when you pass `--engine-version` and the pipeline asks for a newer engine. Use a newer engine, or an older revision of the pipeline (`--rev`).

## Next

Save the pipeline in [your catalog](pipeline-catalog.md), pick an [environment](environments.md), and launch it.
