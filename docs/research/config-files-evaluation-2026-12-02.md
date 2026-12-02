# How a user's own engine config files combine with Spectio's layers (2026-12-02)

Research note, no product code, no spec edited. Thomas wants it "discuté et évalué" on ease of use, debugging and CLI/UI parity (same result from the Spectio UI, the `spectio` CLI, or by hand with `nextflow` or `snakemake`). Context: [profiles-layers-2026-12-02.md](profiles-layers-2026-12-02.md) (Compute, Engine settings, Run settings, then the launch form) and [api §5.4, §5.7, §5.13](../specs/api-and-data-model.md). Spike files: `/private/tmp/claude-502/-Users-tweber-Gits-workspaces-spectio-workspace-spectio/8789fd3b-a1d9-4dfd-98fa-0ff6e2c4ac76/scratchpad/config-spike/` (`nf/` and `sm/`, throwaway, not committed).

## 1. Options

- **A. Fields first, one visible merged file.** Spectio generates one file from its structured layers and passes it after the user's file. Shown and downloadable in the UI and from the CLI (`spectio run config <id>`, `spectio launch --dry-run`).
- **B. One generated file per layer**, passed in layer order.
- **C. Spectio reads the user's files.** Snakemake YAML profile: parseable. Nextflow Groovy config: not.
- **D (added by the evidence, section 2.5). Per-engine hybrid.** Nextflow: A, plus the engine's own resolved view (`nextflow config`). Snakemake: A, where Spectio reads the user's profile as data and restates the top-level keys it overrides; the user's profile is still passed first; resolved view by `snakemake -n`.

## 2. Verified facts

Versions: Nextflow 26.04.6 (`/Users/tweber/.pixi/bin/nextflow -version`), Snakemake 9.27.2 (`uv run --no-project --with snakemake snakemake --version`; §5.7 cites 9.27.1 source, the CLI help below is 9.27.2). Spike pipeline: `nf/main.nf` has `HELLO` (label `big`), `PLAIN` (nothing) and `OWN` (directive `memory '3 GB'`), each echoing `task.memory`; `nf/nextflow.config` sets `process.memory='1 GB'`, `cpus=1`, `params.greeting` and profiles `prof` (5 GB, 5 CPUs) and `labp` (`withName:PLAIN` 7 GB). `a.config` and `b.config` set generic memory 10 and 20 GB and `params.greeting`. `sel.config` has `withName:PLAIN` 30 GB. Run as `nextflow run main.nf <opts>` with `NXF_OFFLINE=true`; output is `task=<name> mem=<memory>`.

### 2.1 Nextflow (every row run; PLAIN and HELLO shown, OWN stays 3 GB unless stated)

| # | Command options | Result | Fact |
|---|---|---|---|
| N1 | `-c a.config -c b.config` / `-c b.config -c a.config` / `-c a.config,b.config` | PLAIN 20 GB / 10 GB / 20 GB; greeting B / A / B | The later file wins on the same generic key; repeated `-c` and the comma list are the same |
| N2 | `-c sel.config -c b.config`, and the reverse | PLAIN 30 GB, HELLO 20 GB, both orders | A `withName` in either file beats a generic value in the other: selectors rank above generic, order irrelevant |
| N3 | `-c lab2.config -c sel2.config` (label `big` 2 GB; name HELLO 4 GB, OWN 6 GB), and the reverse | HELLO 4 GB, OWN 6 GB, both orders | `withName` beats `withLabel`, and beats the process's own `memory '3 GB'`. Every generic run above left OWN at 3 GB: generic never beats a directive |
| N4 | `-profile prof` | 5 GB, 5 CPUs, greeting `from-profile` | A profile beats the project's `nextflow.config` (1 GB) |
| N5 | `-profile prof -c a.config`, and `-c a.config -profile prof` | 10 GB, **cpus 5**, greeting A, both orders | `-c` beats a profile on the same key, wherever `-c` stands on the line; a profile key `-c` does not set survives |
| N6 | `-profile prof -c sel.config`; `-profile labp -c b.config` | PLAIN 30 GB; PLAIN 7 GB (HELLO 20 GB) | `-c` selectors beat profile generics; a profile selector beats a `-c` generic |
| N7 | `--greeting CLI -c a.config`; `-params-file pf.json -c a.config`; `-params-file pf.json --greeting CLI` | CLI; `from-params-file`; CLI | Params: command line > `-params-file` > `-c` config > project config. A layer's `params` in a config file loses to Spectio's `-params-file` |
| N8 | `-c embl.config -c spectio.config` with `embl.config` `memory = { 4.GB * task.attempt }` and `clusterOptions='--account=lab-x'`, `spectio.config` `memory='8192 MB'` and `clusterOptions='--account=spectio-acct'`, `queue='htc'` | `config -flat`: memory `'8192 MB'`, clusterOptions `spectio-acct`, queue `htc`; lab's `withLabel:big` queue `bigmem` kept | Same-key replacement is whole: the lab's retry closure is lost, and `clusterOptions` is replaced, not appended (a lab `--qos` would vanish silently) |
| N9 | `nextflow -c embl.config config -flat .` | prints `process.memory = { 4.GB * task.attempt }` and `params.greeting = 'lab-tweber'` (a `System.getenv` expression, evaluated); 1.6 s | The engine itself resolves a file Spectio cannot parse, closures as source text. The global `-c` goes before `config`: `nextflow config -c x` fails with `Unknown option: -c` |
| N10 | `nextflow -c a.config -c b.config config -flat .` | Output began with the user's `depictio` `onComplete` handler | `~/.nextflow/config` (`includeConfig '/Users/tweber/.depictio/nextflow.config'`) is a hidden layer under every `-c`, in UI and by-hand runs alike |
| N11 | `nextflow -C a.config config -flat .` | project `cpus=1` gone | `-C` drops the project config, as the layers note says. Never use it |
| N12 | `nextflow run main.nf -c lab.config` (`withLabel` 40 GB) | `Process requirement exceeds available memory -- req: 40 GB; avail: 32 GB` | A local executor refuses a task above the host's memory, matching §5.7's caps, which stay a guard |
| N13 | `nextflow -c embl.config` with a `def` line | `Variable declarations cannot be mixed with config statements` | The 26.04 parser narrows what a config accepts: another reason to keep Spectio out of config syntax |

### 2.2 Snakemake (spike: `sm/Snakefile` prints threads, `mem_mb`, `runtime` per rule; rule `b` declares `mem_mb=777`; `sm/run.sh` runs `snakemake --cores 4 --forceall <opts>`; matrix in `sm/matrix.sh`)

Profiles: `prof_user` (`default-resources` `mem_mb: 1234`, `runtime: 10`; `set-threads` `a: 2`), `prof_second` (`default-resources` `mem_mb: 2000`; `set-resources` `c: mem_mb 2222`), `wf` = `workflow/profiles/wf` (`default-resources` `mem_mb: 3000`), `spectio_prof` (`runtime: 99`; `set-resources` `c: mem_mb 5555`). Snakemake's own default is `mem_mb=1000`, so no profile means a=1000.

| # | Options | Result (a / b / c) | Fact |
|---|---|---|---|
| S1 | `--profile prof_user` | threads 2/1/1; mem 1234/777/1234; runtime 10 | A rule's own `resources:` (b) beats every default |
| S2 | `--profile prof_user --workflow-profile wf` | mem 3000/777/3000, **no runtime**, a still threads 2 | The workflow profile replaces the **whole** `default-resources` key (runtime lost); keys it lacks (`set-threads`) pass through. Per top-level key, not per entry |
| S3 | `--profile prof_user --default-resources mem_mb=4000` | mem 4000, runtime absent | A CLI argument replaces the profile's whole key |
| S4 | `--profile prof_user --default-resources runtime=44` | mem **1000** (not 1234), runtime 44 | Same: `mem_mb` falls back to Snakemake's built-in |
| S5 | `--profile prof_second --set-resources a:mem_mb=6000` | a 6000, **c 2000** (profile's 2222 lost) | `--set-resources` on the CLI replaces the profile's whole `set-resources` key |
| S6 | `--profile prof_user --profile prof_second` | a threads 2 (from first), mem 2000/777/2222, no runtime | **Several `--profile` are accepted** and merged top-level key by key, later replacing earlier whole. `--profile a b` is not that form (`MissingRuleException`) |
| S7 | `--profile prof_user --workflow-profile wf --set-threads b=3` / `--set-resources b:mem_mb=9000` | b threads 3 / b mem 9000; others as S2 | CLI beats both profiles, key by key; a profile key the CLI does not name stays |
| S8 | `--profile prof_user --workflow-profile wf --default-resources mem_mb=4000 runtime=7` | 4000, runtime 7 | CLI > workflow profile > general profile |
| S9 | `--profile spectio_prof --workflow-profile wf` | mem 3000/777/**c 5555**, runtime absent | Different top-level keys combine (`set-resources` from the profile, `default-resources` from `wf`) |
| S10 | `profiles/default/config.yaml` (`mem_mb: 4321`), no flag; then with `--profile prof_user` | 4321 both times | The pipeline's `profiles/default/` is an **implicit workflow profile** (CLI help: "override with `--workflow-profile none`"), beating `--profile` on `default-resources` |
| S11 | `SNAKEMAKE_PROFILE=prof_second` with no flag; then with `--profile prof_user` | env used (mem 2000, c 2222); then ignored | `$SNAKEMAKE_PROFILE` is a hidden layer, dropped once any `--profile` is given |
| S12 | `snakemake -n --cores 4 --profile prof_user --workflow-profile wf` | prints per rule `threads: 2`, `resources: ... mem_mb=3000 ...` | A dry run prints the resolved threads and resources: Snakemake's `config -flat` |

Sources for S2 to S6, S10, S11: `snakemake --help` 9.27.2 under `--profile` ("later `--profile` instances overriding top-level entries", "specifying any of the top-level keys from your profile as a command line argument will overwrite this whole top-level key") and `--workflow-profile`. Consistent with §5.7's `cli.py:462-493` reading.

### 2.3 Unverified

- Nextflow 25.10 (the version §5.7 names): N1 to N7 ran on 26.04.6 only **[to be validated]** on 25.10 and 26.10 (test of FU-P3-110b).
- Whether `nextflow config` honours `-params-file` and the executor's environment as `run` does **[to be validated]**; a `config` run is a preview, not a proof of the run.
- Slurm-only keys (`process.queue`, `clusterOptions`) were checked in `config -flat`, not in a real `sbatch` (no cluster in the spike).

### 2.4 What the facts say

1. Nextflow merges files **per key and per selector**, order-sensitive and well-behaved: layering by files works (N1 to N6).
2. Snakemake merges profiles **per top-level key, whole value**: a lower layer cannot add one entry to a `default-resources` another layer set (S2 to S6). So one file per layer does not compose on Snakemake, and a generated profile that restates `default-resources` erases the user's entries.
3. Both engines have **hidden layers** Spectio does not pass: `~/.nextflow/config` (N10), `$SNAKEMAKE_PROFILE` and the pipeline's `profiles/default` (S10, S11).
4. Both can print their own resolved view (N9, S12), the one source that includes values Spectio cannot parse.

### 2.5 Why a D

A and B treat both engines alike. Facts 1 and 2 say they need different things: Nextflow wants ordered sparse files; Snakemake wants Spectio to read the user's YAML (option C, which is possible there). Fact 4 gives a debugging view that needs no parser. D takes each engine's best, and costs one rule per engine instead of one rule overall.

## 3. Worked cases

Run directory `$RUN`, Spectio files in `$RUN/.spectio/` (as today: `headscript.py` writes `spectio.config`, passes `-c <extra>,<spectio.config>` and `-params-file`). Command lines abbreviate the unchanged arguments with `…`.

### 3.1 The lab's `embl.config` sets `clusterOptions` and memory (Nextflow, nf-core/rnaseq on embl-slurm)

User's file (snapshot `.spectio/extra.config`): generic `memory = { 4.GB * task.attempt }`, `clusterOptions = '--account=lab-x --qos=long'`. Layer 2 field: `partition=htc`. Layer 3: `STAR_ALIGN` memory 60 GB.
- **A.** Spectio emits only keys some layer set: `process.queue='htc'` and `withName:'STAR_ALIGN' { memory='60 GB' }`. Command: `nextflow run … -params-file .spectio/params.json -c .spectio/extra.config,.spectio/spectio.config -work-dir … -profile singularity`. The lab's closure and `--qos` survive because the generated file does not set them (N2, N8). Hazard: today's rule that a slurm compute writes `process.time`, `memory` and `clusterOptions` (account) unconditionally would replace both of the lab's keys (N8). So the account is emitted only when the compute sets one, and the UI warns "this file also sets clusterOptions" when `nextflow config` shows two sources.
- **B.** `-c .spectio/l1.config,.spectio/extra.config,.spectio/l2.config,.spectio/l3.config,.spectio/l4.config`: same result, five files to read. Per-layer provenance is the file name.
- **C.** Cannot read the Groovy closure. The screen shows "Config file, not read" and cannot say which memory STAR gets, or that the closure is lost if a layer set memory. Passing is as A.
- **D.** As A, plus `nextflow -c .spectio/extra.config -c .spectio/spectio.config config -flat` stored as `.spectio/resolved.txt`: shows `process.memory = { 4.GB * task.attempt }` next to `'withName:STAR_ALIGN'.memory = '60 GB'`.

### 3.2 A personal Snakemake profile with `default-resources` (mosaicatcher on embl-slurm)

`~/.config/snakemake/embl/config.yaml`: `executor: slurm`, `default-resources: {mem_mb: 4000, runtime: 30, slurm_account: lab}`. Layer 3: `--set-resources align:mem_mb=60000`. Form: `runtime=120`.
- **A (pure).** Generated `.spectio/profile/config.yaml` with `default-resources: {runtime: 120}`, command `snakemake … --profile ~/.config/snakemake/embl --profile .spectio/profile --workflow-profile … --cores all`. By S6 the generated key replaces the user's: `mem_mb` and `slurm_account` vanish, silently. **Wrong result.**
- **B.** `--profile embl --profile l2 --profile l3 --profile l4`: the same replacement at each layer. Each file must restate all earlier keys, so B turns into A's merge anyway.
- **C.** Spectio reads the YAML as data, merges per entry, and writes one profile: `default-resources: {mem_mb: 4000, runtime: 120, slurm_account: lab}`, `set-resources: {align: {mem_mb: 60000}}`; command `snakemake … --profile .spectio/profile --workflow-profile … --cores all`. Correct, with per-key provenance. Cost: the user's profile is no longer passed itself; its other keys (`executor`, `jobs`) are merged by the same top-level rule.
- **D.** As C in effect, but keeps the user's profile (snapshot) first and the generated one second, the generated one restating only the keys Spectio overrides, with the user's entries merged in: `--profile .spectio/extra-profile --profile .spectio/profile …`. The user's file stays visible and unchanged; the only parse is "which entries are under the keys I override".

### 3.3 A user reruns a Spectio run by hand

- **A and D.** `$RUN/.spectio/` holds the files; `spectio run config <id>` prints the exact command, the env and the files. By hand: `cd $RUN && nextflow run … -c .spectio/extra.config,.spectio/spectio.config …` gives the same resolved config (N1, same hidden layers N10, same user). Differences to print: the env the head script exports (`NXF_PLUGINS_DEFAULT`, `NXF_PLUGINS_DIR`, `NXF_ANSI_LOG`: events and plugin only, no resource effect), and that the snapshot, not the live `~/nf/embl.config`, is used (editing the live file changes a by-hand run on the live path, not Spectio's). On Snakemake, `$SNAKEMAKE_PROFILE` is ignored in Spectio runs because Spectio always passes `--profile` (S11) and active by hand without one: the printout gives the full `--profile` line.
- **B.** Same, with the command carrying five paths; a missing file in the middle changes the result silently, so `spectio run config` must also print the hashes.
- **C.** Nextflow as A. Snakemake: by hand needs `.spectio/profile` that Spectio merged; the user's own profile alone gives a different result, and nothing says so unless the printout lists the user's file as "merged into".

### 3.4 A tutor debugs a failed run (exit 137 on `STAR_ALIGN`) from the CLI

The question is "which memory did this get, and who set it?".
- **A.** `spectio run config <id>` shows `.spectio/spectio.config` with a comment per line (`// Run settings: rnaseq on embl-slurm`); `spectio run explain <id>` prints the layer table (`effective`, §2.4 of the layers note). The user's file is a block "file kept as extra.config (sha256 …), not read". The tutor sees the 60 GB but not whether the lab's closure also applies.
- **B.** `spectio run config <id> --layer 3`: the layer is the file. Still not the lab's values.
- **C.** Snakemake: full per-key table including the user's profile. Nextflow: the gap.
- **D.** As A, and `spectio run config <id> --resolved` prints `.spectio/resolved.txt`, the engine's own merged view, closures as source. For Snakemake: `snakemake -n` output per rule. The tutor can answer without opening three files, and a by-hand `nextflow … config -flat` gives the same text.

## 4. Scores (1 worst, 5 best; judgement from sections 2 and 3)

| Criterion | A | B | C | D |
|---|---|---|---|---|
| Ease of use (one concept, one file to open) | 4 | 3 | 3 (two engines, two behaviours) | 4 |
| Debugging, visibility of every contributing value | 3 (user's file opaque) | 3 (per layer, user's file still opaque) | 2 (Nextflow gap) | 5 (engine's own view) |
| CLI/UI parity | 4 | 4 (a lost middle file hurts) | 3 (Spectio's merge, not the engine's) | 5 (engine resolves; printout names env) |
| Reproducibility (snapshot, hashes) | 4 | 4 | 3 | 5 (resolved view kept per run) |
| Engine asymmetry handled | 2 (wrong on Snakemake, S2 to S6) | 1 (same, worse) | 3 (right on Snakemake only) | 4 |
| Implementation cost (5 cheap) | 4 | 3 | 2 (YAML merge, Groovy gap) | 3 |
| **Total** | **21** | **18** | **16** | **26** |

## 5. Recommendation: D

Per engine:
- **Nextflow.** Layers 1 to 4 in one sparse generated `.spectio/spectio.config`, after the user's snapshot: `-c .spectio/extra.config,.spectio/spectio.config`. Emit only keys a layer set; emit `clusterOptions` only for a compute that sets an account. Params go in `-params-file` (N7). Selectors for layer 3, generic for layers 2 and 4 (N2, N3).
- **Snakemake.** The user's profile (snapshot) first, one generated `--profile` second restating whole top-level keys it touches, with the user's entries merged in (S2 to S6). Layer 3 `--set-resources` and `--set-threads` on the CLI replace the whole key (S5), so they go into the generated profile, not the command line, unless nothing else sets that key. Spectio reads the user's YAML as data only; a value it cannot read as plain data (a string expression) is kept verbatim and marked.
- **Both.** Never rely on a hidden layer: the printout lists `~/.nextflow/config`, `$SNAKEMAKE_PROFILE` and `profiles/default/` when present.

What the UI and CLI must show:
1. **Merged view per key**: value, layer chip (`Compute`, `Engine settings`, `Run settings`, `This run`), plus a chip `File, not read` for keys only the user's file sets (Nextflow). Source: `POST /runs:resolve`.
2. **The generated file**, with a comment per line naming its layer, viewable and downloadable: `spectio run config <id>`, `spectio launch --dry-run`.
3. **The engine's resolved view** (`nextflow … config -flat`, `snakemake -n`), stored as `.spectio/resolved.txt` by the head script just before the run, so the server never executes the user's Groovy (§5.7 stays true). A pre-launch preview of it needs the runner and is a decision for Thomas.
4. **The exact command and env** (`spectio run config <id> --command`), the files with sha256, and a warning on divergence: live file changed since the snapshot; hidden layer present; key set by both the user's file and a Spectio layer.
5. **Warnings at Launch**: a Snakemake pipeline profile or `profiles/default` that sets `default-resources` beats Spectio's (§5.7 rule kept: S10); `clusterOptions` set by both.

Open for Thomas: (a) accept that Spectio reads a user's Snakemake profile as data (§5.7 refused a profile as `config_file` in 0.0.1; this reverses it for layer 2); (b) run `nextflow config` on the runner at launch; (c) keep B's per-layer names as comments, not files.
