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
  launch value: apptainer.enabled = true (the pipeline has no 'apptainer' profile ('singularity' is there))
  note: written for Nextflow !>=22.10.1, before the strict parser was the default: it may need NXF_SYNTAX_PARSER=v1 (a heuristic: round 7 also needed v1 for pipelines that ask for 25.10.4)
  note: 'test' sets params.max_* (the template before resourceLimits)
  note: BWA_INDEX (modules/nf-core/bwa/index/main.nf) sizes its memory from an input's bytes: on tiny test files it can round to 0 MB, which SLURM reads as a whole node; if so, withName: BWA_INDEX { memory = 1.GB }
verdict: ready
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

An overlay is configuration that sits beside your pipeline: a config file or a profile it does not have. Spectio never changes your repository to get one. The check also lists *launch values*, which Spectio sets itself: on the command line (`--cores N beside --jobs`) or in its own config file (`apptainer.enabled = true`). Every place where Spectio sets something around a pipeline is listed in the [zero-intrusion audit](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit).

The verdict is advice: it never refuses a launch. The overlay is not applied silently either, so you choose what to do with it.

## 4. Common reasons and what to do

On 311 public pipelines and catalog entries, 222 were `ready` with no overlay, 78 needed one and 11 were unsupported (`docs/progress/check-report.md` in the repository, 2026-12-17). A pipeline can have more than one reason, so the counts below add up to more than 78. The counts come from the check, not from runs.

### `a container image` (Snakemake, 66 pipelines)

In the report this reason has three causes: a rule that runs without `conda:` or `wrapper:` (56 pipelines), a `module` (8) and a computed `include:` (2). No rule and no top-level `container:` names an image, so Apptainer has nothing to start, and at least one rule that runs something declares no `conda:` or `wrapper:` either (or the check could not read every rule). A Snakemake launch without a profile deploys with the [environment](environments.md)'s software list, which by default is conda and Apptainer, as far as the machine has them. The rules without an environment then use whatever software is there when the task runs. To see how many there are:

```bash
spectio check /path/to/my-pipeline --software conda
```

If those rules only need tools that are already installed where tasks run, the launch can work as it is. Otherwise give them a `conda:` environment or an image.

A pipeline with no image whose rules all have `conda:` or `wrapper:` is not in this group: the check answers `ready` with a note that conda is used. The machine must have conda, and the environment must list it. A launch with a pipeline profile takes its software settings from that profile, not from the environment.

### `a Python module for the engine` (Snakemake, 18 pipelines)

A rule file imports a third-party Python module at the top level, or inside a `run:` body or an `onstart:`, `onsuccess:` or `onerror:` handler. Snakemake runs those in its own process, so a rule's `conda:` or image does not supply the module. `pandas` and `numpy` come with the engine environment and raise no overlay ([cli §7.2](../specs/cli-and-shared-libraries.md#72-what-it-reports)); the check lists any other module by name.

Give the pipeline a top-level `container:` image that carries the module, or ask for an overlay that adds it to the engine environment.

### `apptainer.enabled = true` (Nextflow, a launch value)

The pipeline has no `apptainer` profile (13 of the 179, all with a `singularity` one). There is nothing to do: when the [environment](environments.md)'s software list has Apptainer, Spectio writes `apptainer.enabled = true` into its own config file for the launch. It does not write it if you choose a profile that enables a software tool (`singularity`, `docker`, `conda`), a profile the pipeline's `nextflow.config` does not define, or if a config file already decides ([cli §7.6, item 12](../specs/cli-and-shared-libraries.md#76-the-zero-intrusion-audit)).

None of the 13 was run this way. 10 of them are written in DSL1 and are `unsupported` for that reason (below); the other three are bactmap 1.0.0, hicar 1.0.0 and nanoseq 3.1.0.

### `the pipeline is written in DSL1` (10 pipelines)

Nextflow 22.12 and later cannot run DSL1 ([DSL1 migration](https://docs.seqera.io/nextflow/migrations/dsl1)). Use a newer release of the pipeline (`--rev`) if it has one in DSL2, or migrate it with that guide.

### `neither a Nextflow nor a Snakemake pipeline` (1 pipeline)

Spectio looks for `nextflow.config` or `main.nf` (Nextflow), or `workflow/Snakefile` or `Snakefile` (Snakemake). If your pipeline sits in a subdirectory, clone the repository and give that directory's path. CWL and WDL are not supported yet ([roadmap](../roadmap/index.md)).

### `the pipeline needs … the engine is …`

This appears when you pass `--engine-version` and the pipeline asks for a newer engine. Use a newer engine, or an older revision of the pipeline (`--rev`).

## Next

Save the pipeline in [your catalog](pipeline-catalog.md), pick an [environment](environments.md), and launch it.
