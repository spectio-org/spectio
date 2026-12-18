# T16 lot 0: startup audit, autocompact, Refract students, skill-distill (2026-12-14)

Branch `spike/skill-distill`. Scope: measures and proposals only. **No cut and no setting change was applied.** Token figures are estimates (bytes ÷ 4), not counted by a tokenizer **[to be validated]**.

## 1. Startup-context audit

What loads at the start of a Spectio session, besides the harness's own system prompt:

| Item | Size | ≈ tokens | Note |
|---|---|---|---|
| `~/.claude-embl/CLAUDE.md` (global) | 3.1 KB | 800 | includes a `claude-mem-context` block of about 1.4 KB, dated Sep–Oct |
| `~/.claude/RTK.md` (imported by it) | 1.0 KB | 250 | the hook rewrites commands without it |
| `~/CLAUDE.md` (parent of the repo) | 1.0 KB | 270 | only a `claude-mem-context` block (tmux, ESP32): unrelated to Spectio |
| `spectio/CLAUDE.md` | 10.5 KB | 2,600 | agents table about 700, "Usage and cost" about 600, Autopilot about 350 |
| `MEMORY.md` (index of 29 memories) | 5.7 KB | 1,500 | about 200 bytes a line; several lines describe a state that is over |
| Skill listing (about 65 skills: project 22, plugins, claude.ai) | n/a | about 4,000 | capped by `skillListingBudgetFraction` (default 0.01 of the window); the 22 project skills carry 5.2 KB of descriptions (about 1,300) |
| Agent listing (15 project agents + built-ins) | 5.2 KB project | about 2,300 | |
| Deferred tool names (chrome 29, playwright 22, others) | n/a | about 700 | schemas load only on demand |
| Auto-mode rules, git status, date | n/a | about 1,000 | not cuttable |
| **Total** | | **about 13,500** | |

MCP servers that remain: `chrome` (chrome-devtools-mcp, project scope) and the `playwright` plugin. `claude-mem` is already disabled in `enabledPlugins`, `.claude/settings.local.json` already disables 13 plugins, and the vendored superpowers skills replace the plugin.

**Reading.** The startup context is about 13.5k tokens, 3% of a 400K window and read from the prompt cache after the first turn. The cuts below save about 4k tokens a session at most. The cost that matters is what a session accumulates after startup, which is what autocompact (§2), one lot per session and the Refract routing address.

### Cut proposals (Thomas validates each; none applied)

| # | Cut | Saves (≈ tok) | Risk |
|---|---|---|---|
| C1 | Delete `~/CLAUDE.md`; delete the `claude-mem-context` block in `~/.claude-embl/CLAUDE.md` (the plugin is disabled, nothing regenerates them) | 600 | none |
| C2 | Replace `RTK.md` by 3 lines (`rtk gain`, `rtk proxy`, "the hook rewrites commands") | 150 | none |
| C3 | `spectio/CLAUDE.md`: drop the agents table (the descriptions are already listed); cut "Usage and cost" to 6 lines that point to the memory entries; cut the Autopilot paragraph to 3 lines that point to `docs/playbooks/autopilot.md` | 1,300 | the file is shared: Thomas validates the wording |
| C4 | `MEMORY.md`: one line of 100 characters or fewer per entry; archive or merge the superseded entries (`next-wave-2026-12`, `next-wave-kickoff-2026-11-29`, `ui-redesign-implementation`, `ui-next-round-2026-12-02`, `state-2026-12-10`, `launch-inputs-decisions`) into one `project-state` entry | 700 | low: the files stay on disk |
| C5 | `skillOverrides` in `.claude/settings.local.json` (documented: `"off"`, `"name-only"`, `"user-invocable-only"`): `name-only` or `off` for the vendored skills used rarely in dev mode (`dispatching-parallel-agents`, `executing-plans`, `finishing-a-development-branch`, `receiving-code-review`, `requesting-code-review`, `writing-skills`, `writing-plans`, `subagent-driven-development`) and for the unused plugin skills (`commit-commands`, `claude-md-management`) | 600–900 | a skill hidden from Claude is not triggered by itself; `/name` still works with `user-invocable-only` |
| C6 | Optional: `skillListingBudgetFraction` 0.005 (halves the listing cap) | up to 2,000 | descriptions get cut short |
| C7 | Disable the `playwright` plugin in the project (the memory says "Playwright headless only"; the chrome MCP covers joint reviews) | 300 | low |

Not proposed: cutting agents. No usage data tells which ones are idle. A count over past transcripts would give it (next step, optional).

## 2. Autocompact: proposal (not applied)

Facts, from <https://code.claude.com/docs/en/settings-reference.md> and `model-config.md` (read 2026-12-14):

- `autoCompactWindow` (settings, any file) is a token count of 100000 or more, or `"auto"`. Per model, `modelSettings.<model>.autoCompactWindow` takes precedence over it in the same file (Claude Code v2.1.288 or later; installed: 2.1.346).
- `CLAUDE_CODE_AUTO_COMPACT_WINDOW` (env, a token count such as `200000` or `200k`) overrides the flag, the command and the setting. `--autocompact 200k` is the per-launch flag, `/autocompact 200k` saves the value for the current model.
- The default `auto` window is **400K** on current 1M-native models.
- `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` also exists (a percentage of the window). On native 1M models outside cloud sessions it makes the default window 1M, so it is the wrong tool for compacting earlier. Use an absolute token window.

Current state: `spectio/.claude/settings.json` has `autoCompactWindow: 400000`, which equals `auto`: **it changes nothing**. In `~/.claude/settings.json`, `modelSettings` sets 400000 for `claude-opus-5-5` and 300000 for `claude-sonnet-5-5`, and those entries win over the project's top-level key for that model.

**Proposal.**

| Where | Value | Why |
|---|---|---|
| `modelSettings.claude-sonnet-5-5` (workers, headless runs) | 200000 | lots are one-session; each request re-reads the context, so a smaller window cuts the tokens of long runs |
| `modelSettings.claude-opus-5-5` (orchestrator) | 250000 | it keeps the plan and the decisions: a little more room |
| Project `autoCompactWindow` | remove (no effect today) or set 200000 | the per-model entries win anyway |
| `tools/autopilot/run.sh` | `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000` for the headless ticks | the env overrides every other level, so unattended runs do not depend on `modelSettings` |

Do not go below 200K: a compaction is a full-context call and loses detail. Re-check the effect on the week's share after one week **[to be validated]**.

## 3. Refract as student

`~/.claude/refract.json` is a Claude Code settings file: `apiKeyHelper` plus an `env` block (base URL, default and small-fast models, gateway model discovery). It is passed with `--settings`. The key comes from the helper and never appears in a file or a log. `GET /v1/models` answers with 15 entries. Model ids below are the gateway's; the chat-capable ones were pinged once through `/v1/messages` (a 64-token reply).

| Family | Served ids | Ping |
|---|---|---|
| GLM | `zai-org/GLM-5.3` (latest), `zai-org/GLM-5.3-Flash`, `GLM-5.2-NVFP4` | all 3 answer |
| DeepSeek | `deepseek-ai/DeepSeek-V4.1-Flash-1017` (latest), `openai/DeepSeek-V4-Flash-0731` | both answer |
| Qwen | `openai/Qwen4-35B-A3B-FP8` (latest), `openai/Qwen3.8-27B-NVFP4`, `openai/Qwen3.6-35B-A3B` | Qwen4 answers; Qwen3.8 returns an empty text with the 64-token cap (a reasoning model that spends it thinking, to re-test with a larger cap); Qwen3.6 returns HTTP 400 |

Also served, not chat students: BGE-M3, Qwen3-Reranker-4B, Qwen3-ASR, Qwen3-TTS, Qianfan-OCR, Gemma-4-12B-it-QAT, and one internal alias.

**Gaps to request from the Refract admins.** No DeepSeek Pro or full V4.1 (only the Flash line); no GLM larger than 5.3. The Qwen4 and DeepSeek V4.1 Flash ids carry a build date or suffix, so the "latest" label should be re-checked before the trials. Thomas decides whether to ask.

## 4. skill-distill

Source: `sybil-solutions/skill-distill` at `4c3b307` (2026-11-20, MIT, 1 shallow clone, 12 files, 58 KB). Read before any run: `SKILL.md` (208 lines), `adapters/*.sh`, `scripts/distill.py` (373 lines). No network call in the scripts apart from `capture_web.py` (Playwright, not used here).

**How it works.** The teacher session writes `runs/<task>/skill/SKILL.md`, `acceptance.md` and `checks.sh`. `distill.py trial -k 3` makes 3 fresh copies of the start state (a git commit or empty), copies the frozen skill into `.skill/<name>/`, and starts each student in a tmux window through `adapters/<harness>.sh`, with the original prompt plus one line that points at the skill. The teacher then judges each trial (`evidence`, `verdict` with the first divergence), fixes the skill and loops, up to 8 iterations. The user's `accept` closes it.

**The Claude Code adapter works with `refract.json`.** The contract is `STUDENT_ARGS` (appended unquoted), `MODEL` (goes to `--model`) and the environment. Dry run, two students, empty start, prompt "create hello.txt containing hi, then reply DONE":

```
init  --student claude:<model> --base empty --timeout-min 5 \
      --student-args "--bare --settings ~/.claude/refract.json --max-budget-usd 1"
trial -k 1   ->   wait
```

| Student | Result | Turns | Tokens in / out | Time |
|---|---|---|---|---|
| `zai-org/GLM-5.3` | `hello.txt` = `hi`, exit 0, `DONE` | 3 | 1,661 / 149 | 4 s |
| `deepseek-ai/DeepSeek-V4.1-Flash-1017` | `hello.txt` = `hi`, exit 0, verified, `DONE` | 4 | 2,710 / 357 | 5 s |

Both read the unfilled template skill, said so, and did the task. The harness reports `model` = the Refract id, so the requests go through the gateway.

**Points to know before the teacher session.**

1. **Isolation needs `--bare`.** `claude.sh` has no isolation of its own, although the adapter contract asks for it. Without `--bare` the student would load `~/.claude` (CLAUDE.md, hooks, skills, plugins). With `--bare`: 3 tools only (Bash, Edit, Read), 19 bundled skills, no CLAUDE.md, no hook, no memory. Consequence: the repository's CLAUDE.md does **not** reach the student. The skill must carry the rules the lot needs (language, commands, exit check).
2. **Small-fast model.** `refract.json` fixes `ANTHROPIC_SMALL_FAST_MODEL` to GLM-5.3-Flash. A DeepSeek or Qwen student must override it with `init --env ANTHROPIC_SMALL_FAST_MODEL=<same model>`, or its helper calls go to GLM. Done in the dry run; whether it takes effect was not observed (no helper call in a 4-turn run) **[to be validated]**.
3. **Unknown model ids.** Claude Code prints `[claude-code:unrecognized_model]` and assumes a context window for the id. Set `--env CLAUDE_CODE_AUTO_COMPACT_WINDOW=<below the real window>` once the real window of each model is known **[to be validated with the Refract admins]**.
4. **Cost.** The `total_cost_usd` in the result (0.010 and 0.019 USD) is Claude Code's own estimate for an unknown id, not a Refract price. The report table should carry tokens and wall time. A price needs a rate from Thomas or the admins.
5. **No sandbox.** The adapter runs `claude -p --dangerously-skip-permissions`: the student has Bash on the whole Mac (ssh agent, gh credentials, login1 keys), not only in its workspace copy. For a corpus lot this breaks the rule "nothing on login1 without Thomas's OK on the day". Run students in a container or a restricted user, and give corpus lots no SLURM access during the trials.
6. **Small details.** `STUDENT_ARGS` with a path containing a space breaks (unquoted); `--env` values are stored in plain text in `runs/<task>/run.json` (no secret there: the key stays behind `apiKeyHelper`); the tmux session and its windows are left open (`sleep 86400`), so each trial's session must be killed after the verdict.
7. **Maturity.** One commit, 3 weeks old; the author's pilot used omp. The skill's own advice on judging (check at full resolution, suspect the check first, the student's final message is not evidence) fits our exit checks.

## 5. Next steps for the teacher session

1. Pick the first lot by cost and risk. Recommended order: a Progress section, then `spectio check` plus a matrix row (both local, no cluster), then the corpus run with triage. The T11 corpus lot needs login1: it waits for Thomas's OK on the day and is not run by a student without a sandbox.
2. The teacher session is one lot on Sonnet, one session, `/clear` after it. `extract_session.py --current claude --cwd <dir>` reads that session as the reference, so the lot's first prompt must be the one the student gets.
3. Write `acceptance.md` and `checks.sh` from the lot's exit check; run them on the reference first.
4. Student arguments: `--bare --settings <refract.json> --max-budget-usd <cap>` and `--env ANTHROPIC_SMALL_FAST_MODEL=<model>`; one run directory per model; 3 trials; start with GLM-5.3, DeepSeek-V4.1-Flash-1017 and Qwen4-35B-A3B-FP8 on equal terms.
5. Before the trials: decide the sandbox (point 5), learn the context window of each model, re-test Qwen3.8 with a larger token cap, and ask for a rate to turn tokens into cost.
6. Alternatives to look at only if skill-distill stalls: `d-skill-forge`, `agent-skill-eval`.

## 6. Reproduce

```bash
git clone https://github.com/sybil-solutions/skill-distill spikes/skill-distill/upstream
git -C spikes/skill-distill/upstream checkout 4c3b307096aea36ecd6cffddf52d1b415cf63d68
```

The two dry runs are in `spikes/skill-distill/runs/` (git-ignored, local only).

## 7. Teacher session: two local lots (2026-12-14)

Two local lots, distilled with skill-distill at `4c3b307` (`distill.py init / trial -k 3 / evidence / verdict`, Claude Code adapter). Students: `--bare --settings ~/.claude/refract.json --max-budget-usd 20`, `--env ANTHROPIC_SMALL_FAST_MODEL=<same model>`, 20-minute timeout, no network apart from Refract, nothing on login1. The references ran headless on Sonnet (`claude -p --model sonnet`) in a fresh clone, with the prompt the students get.

**The lots.**

- **A, a Progress section.** Write `docs/progress/T16-tokens.md` from this note, in the style of `T5-deploy.md`, and add it to the Progress index and to the `mkdocs.dev.yml` nav. Start: `spike/skill-distill@b3b06bb`. 18 scripted checks: the page's shape, the three sections, 200–700 words, **every number on the page found in this note or the plan**, the index and nav entries, `tools/docs/check.py` and `mkdocs build --strict` (offline), only three files changed, no commit.
- **B, a capability-matrix row.** `spectio check` does not exist yet. The stand-in task is a static analysis of a local nf-core clone into `capabilities.json` (11 keys: manifest, schema groups, parameters and required ones, profiles, containers, module counts, test profiles, overlay needs, sources), plus one Markdown table line. Start: nf-core/rnaseq 3.20.0. 28 checks against values **recomputed independently** from the files (for example 11 groups, 115 parameters, 18 profiles, modules 59 / 8 / 17 / 4).
- **B on a second pipeline (generalisation).** The same frozen skill, unchanged, on nf-core/ampliseq 2.7.0dev (12 groups, 104 parameters, 23 profiles, modules 16 / 0 / 1 / 0).

Both checks pass on their reference before any trial. Prompts, skills and checks are in `spikes/skill-distill/` (`skills/`, `checks/`).

**Results.** Medians over three trials. Tokens are those the gateway reports to Claude Code (input including cache reads / output). There is no price: see §4, point 4.

| Lot | Model | Passes | Turns | Time | Tokens in / out |
|---|---|---|---|---|---|
| A, reference | Sonnet | 1/1 | 12 | 55 s | 372k / 4.1k |
| A, skill v1 | GLM-5.3 | 3/3 | 39 | 133 s | 576k / 8.7k |
| A, skill v1 | DeepSeek-V4.1-Flash | 3/3 | 36 | 193 s | 1,088k / 17.9k |
| A, skill v1 | Qwen4-35B-A3B | not counted (budget cap) | 25 | 101 s | 407k / 11.8k |
| A, skill v2 | GLM-5.3 | **3/3** | 18 | 84 s | 143k / 3.0k |
| A, skill v2 | DeepSeek-V4.1-Flash | 2/3 | 18 | 137 s | 150k / 5.9k |
| A, skill v2 | Qwen4-35B-A3B | **3/3** | 21 | 168 s | 309k / 16.3k |
| B rnaseq, reference | Sonnet | 1/1 | 9 | 29 s | 304k / 3.4k |
| B rnaseq | GLM-5.3 | **3/3** | 10 | 25 s | 56k / 2.5k |
| B rnaseq | DeepSeek-V4.1-Flash | **3/3** | 13 | 52 s | 102k / 4.6k |
| B rnaseq | Qwen4-35B-A3B | **3/3** | 15 | 55 s | 117k / 6.1k |
| B ampliseq, same skill | GLM-5.3 | **3/3** | 11 | 24 s | 74k / 2.8k |
| B ampliseq, same skill | DeepSeek-V4.1-Flash | **3/3** | 18 | 49 s | 147k / 4.8k |
| B ampliseq, same skill | Qwen4-35B-A3B | **3/3** | 13 | 41 s | 100k / 6.0k |

**What the trials showed.**

1. **Skill v1 → v2 (lot A) fixed the environment, not the method.** In iteration 1 every student spent about 20 turns on `uv`. The `uv` first in the students' PATH (`~/.local/bin/uv` 0.6.2) cannot read the offline cache; `/opt/homebrew/bin/uv` (0.7.17) can. The three Qwen trials also hit `--max-budget-usd 2`, which is Claude Code's estimate for an unknown id, not a price, so they were not counted. v2 names the `uv` path, aims at about 450 words and puts **[to be validated]** only where the note has it, and the cap went to 20. Turns then fell by about half, and tokens by three quarters or more.
2. **The one miss** (DeepSeek, A v2, trial 3) left out the note's isolation caveat (`--bare`, the repository's CLAUDE.md does not reach the student). Fix for a v3: list the note's must-cover points in the skill.
3. **Quality, read by hand.** I read 2 of 18 lot A pages and one overlay list per model for B; the rest were judged by the scripts only. The pages are faithful to the note, but longer than the reference (513–550 words in v2 against about 450). The B overlay lists adapt to the pipeline: for ampliseq they name the SILVA/UNITE downloads, for rnaseq igenomes on S3.
4. **Pass rule (T16): 3/3 on both lots.** GLM-5.3 on A v2 and on B (two pipelines); Qwen4 on A v2 and on B; DeepSeek-V4.1-Flash on B only. By tokens and time, **GLM-5.3 is the cheapest model that passes both lot types**. A price per model would confirm it **[to be validated with the Refract admins]**.
5. **Volume.** 36 trials in all: 9.55M tokens in and 0.29M out through Refract.

**Limits.**

- Lot A's skill is written for the T16 page; it has not been tried on another note.
- Lot B is a stand-in for `spectio check`: it covers Nextflow / nf-core only, not Snakemake.
- The students still run without a sandbox (§4, point 5), which is why only local lots were run.

### 7.1 Second teacher session: skill A v3 on another track, skill B for Snakemake (2026-12-14)

Same rules as above (students `--bare`, Refract only, `/opt/homebrew/bin/uv`, nothing on login1). Prompts, skills and checks: `spikes/skill-distill/checks/` (`lot-a2-prompt.md`, `a2_checks.sh`, `lot-bsmk-prompt.md`, `bsmk_check.py`, `bsmk_checks.sh`) and `spikes/skill-distill/skills/` (`progress-section` v3, `snakemake-capability-row`).

**The lots.**

- **A2, skill A v3 on another track.** The T8 Progress page (`docs/progress/T8-engine-stack.md`) from `docs/research/spike-engine-stack-2026-12-02.md` (3,034 words), start `b3b06bb`. v3 makes the skill generic (step, page, note, date and branch are inputs) and adds a must-cover step: before writing, list the main result of each section, every caveat, what was not done, and the next steps; tick them on the page. `a_check.py` is now parametrised; A2 adds 7 must-cover checks (`9.27.2`, `26.04.6`, "silent", `lint`, EESSI, `workflow-profile`, conda).
- **B-smk, a Snakemake capability row.** Same shape as lot B, 13 keys for a Snakemake workflow (entry, version, `min_version`, configfile, config keys and schemas, rule and checkpoint counts, conda envs and directives, wrappers, container directives, profile folders, test configs, catalog, overlay, sources). `bsmk_check.py` recomputes the truth from the files (PyYAML through `uv`). Start: MosaiCatcher, local clone at `d65cfba` (2.5.0: 26 rule files, 198 rules, 4 checkpoints, 190 `conda:` lines, 5 envs, 21 profile folders, 57 config keys, no schema, no test config).
- **B-smk generalisation.** The same skill on `snakemake-workflows/rna-seq-star-deseq2` at `b9617cf` (3.1.2: `min_version` 8.8.0, 6 rule files, 25 rules, 14 `conda:` lines, 10 wrappers, 3 schemas, 3 test configs, no profile). This was the session's only network access outside Refract: one shallow `git clone` by the teacher, before any trial (Thomas, 2026-12-14).

Both check sets pass on their Sonnet reference before any trial, and a grep cross-check matches the MosaiCatcher truth (198 rules, 190 `conda:` lines, 26 rule files).

**Results.** Medians over three trials, as in the table above.

| Lot | Model | Passes | Turns | Time | Tokens in / out |
|---|---|---|---|---|---|
| A2 (T8), reference | Sonnet | 1/1 | 13 | 71 s | 588k / 4.9k |
| A2, skill v3 | GLM-5.3 | **3/3** | 40 | 183 s | 684k / 24.8k |
| A2, skill v3 | DeepSeek-V4.1-Flash | **3/3** | 26 | 214 s | 647k / 19.2k |
| B-smk MosaiCatcher, reference | Sonnet | 1/1 | 11 | 51 s | 670k / 6.4k |
| B-smk MosaiCatcher | GLM-5.3 | **3/3** | 14 | 27 s | 102k / 4.2k |
| B-smk MosaiCatcher | DeepSeek-V4.1-Flash | **3/3** | 16 | 89 s | 126k / 5.8k |
| B-smk MosaiCatcher | Qwen4-35B-A3B | **3/3** | 24 | 74 s | 216k / 12.4k |
| B-smk rna-seq-star-deseq2, skill v1 | GLM-5.3 | **3/3** | 10 | 23 s | 54k / 4.6k |
| B-smk rna-seq-star-deseq2, skill v1 | DeepSeek-V4.1-Flash | 2/3 | 12 | 91 s | 82k / 5.5k |
| B-smk rna-seq-star-deseq2, skill v1 | Qwen4-35B-A3B | **3/3** | 13 | 46 s | 114k / 7.4k |
| B-smk rna-seq-star-deseq2, skill v2 | DeepSeek-V4.1-Flash | **3/3** | 11 | 63 s | 101k / 6.2k |

**What the trials showed.**

1. **The must-cover step works on a new note.** All 6 A2 pages carry the 7 must-cover points. I read one (DeepSeek, trial 1) by hand: faithful, caveats kept next to their results, **[to be validated]** only where the note has it.
2. **A2 costs more turns than A, because of the length cap.** On a denser note the students write too long, then trim the page 5 to 12 times to get under 550 words; the pages end at 549–550 words, the reference at 597. Fix for a v4: target 450–600 words and trim at most once (the check allows 200–700).
3. **The one B-smk miss was a skill defect.** The skill gave `^\s+container:`; DeepSeek applied it with `re.M` to the whole text, where `\s+` also matches the newline of a blank line, so the column-0 `container:` of the Snakefile counted as a rule container (1 against 0). v2 says to match line by line with `[ \t]+`; DeepSeek then passed 3/3.
4. **Snakemake is no harder than nf-core for the students.** GLM-5.3 stays the cheapest model that passes: 14 turns and 102k tokens on MosaiCatcher, 10 and 54k on rna-seq-star-deseq2. The B-smk overlay lists name what the files show (the ghcr image of the top-level `containerized:`, the downloads of `external_data.smk`, the SLURM profiles).
5. **Volume.** 27 trials: 6.64M tokens in and 0.275M out through Refract.

**Limits.**

- The MosaiCatcher clone holds `CLAUDE.md`, `GEMINI.md` and `QWEN.md` for agents; the Sonnet reference ran without `--bare` and so loaded that `CLAUDE.md`, while the students did not.
- Skill B-smk v2 was tried on rna-seq-star-deseq2 with DeepSeek only; GLM and Qwen passed there with v1.
- A2's quality was read by hand for 1 page of 6; the rest were judged by the scripts.
- Still no student sandbox (§4, point 5).

### 7.2 Third teacher session: skill A v4 (length rule) and a student sandbox (2026-12-14)

Same rules as §7.1. New files: `spikes/skill-distill/skills/progress-section/SKILL.md` (v4) and `spikes/skill-distill/sandbox/`. The only network access outside Refract was one image build by the teacher (the Claude Code installer and apt packages), approved by Thomas on 2026-12-14 before any trial.

**Skill A v4.** Two iterations, both on lot A2 (T8 page, start `b3b06bb`, checks unchanged: 200–700 words by the regex `\w+`).

- **v4.0** replaced the 550-word cap with "aim for 450–600 words, count once, shorten once above 650, never trim below". The trimming loop went away (median 21 turns), but the first drafts came out at 824–956 words. Each rewrite cut only 3–5 % of them, so all 3 pages ended above 700 words and failed the check.
- **v4.1** adds a budget for each part of the page (intro about 60 words, at most 5 bullets in "What changed", one table of at most 6 rows in "Evidence", 3 or 4 bullets in "Next"). The one shortening must drop whole bullets or rows worth at least (count − 520) words. The skill also says that the check counts about 5 % more words than `wc -w`.

| Lot | Skill | Model | Passes | Turns | Time | Tokens in / out |
|---|---|---|---|---|---|---|
| A2 (T8) | v3 (§7.1) | GLM-5.3 | 3/3 | 40 | 183 s | 684k / 24.8k |
| A2 (T8) | v4.0 | GLM-5.3 | 0/3 (length 740–931) | 21 | 113 s | 326k / 16.8k |
| A2 (T8) | **v4.1** | GLM-5.3 | **3/3** | **17** | 74 s | 186k / 9.4k |

With v4.1, the pages have 544–646 words by `wc -w`. All 7 must-cover checks and both docs builds pass. I read one page by hand (trial 2), and the sampled numbers are all in the note: 196 options, 266 and 340 nodes, `nf-amazon` 3.9.2. The caveats sit next to their results, and **[to be validated]** appears only where the note has it. The target, a median under 20 turns, is met, and the input tokens drop to 27 % of v3.

**Student sandbox.** A Docker container (colima) for each trial. The files are in `spikes/skill-distill/sandbox/`:

- `Dockerfile` and `build.sh`: image `spectio-student:2.1.346`, built from the local `ghcr.io/astral-sh/uv:python3.13-bookworm-slim` with git, curl and Claude Code 2.1.346 (the host version). The native installer is documented at <https://docs.claude.com/en/docs/claude-code/setup>. PyYAML 6.0.4 (pure Python) is copied from the host's uv cache, so nothing comes from PyPI. A stand-in at `/opt/homebrew/bin/uv` accepts only `uv run [--offline] [--no-project] [--with pyyaml] CMD`, so the skills run unchanged.
- `net.sh`: creates a Docker network with `--internal`, which has no route out ([docker network create](https://docs.docker.com/reference/cli/docker/network/create/)), and starts `egress.py`. That proxy accepts HTTP CONNECT to `refract.embl.de:443` only and logs every request; it is the one container attached to both networks.
- `claude-box.sh`: a skill-distill adapter with the same contract as `adapters/claude.sh` (it is linked into `upstream/.../adapters/`).
  - The container has a read-only root, `--cap-drop ALL` and `no-new-privileges`. It runs as user `student` (uid 1000) with a tmpfs home, at most 512 processes, 4 GB and 4 CPUs.
  - Its only mounts are the trial workspace (read-write) and `student-settings.json` (read-only).
  - The Refract key is read from the host keychain and passed to the container by variable name. The settings file has the `env` block of `~/.claude/refract.json` and `apiKeyHelper: printenv REFRACT_KEY`, because `security` does not exist in Linux. This is the one change from `--settings ~/.claude/refract.json`; the students still run with `--bare --max-budget-usd 20`.
- `isolation_test.sh`: 16 probes, all PASS:
  - no direct route out, and no DNS for outside names;
  - the proxy refuses github.com and api.anthropic.com, and `login1` cannot be reached;
  - Refract `/v1/models` answers through the proxy;
  - no `ssh`, `gh` or `sudo`, and no `~/.ssh`, `~/.config/gh` or `~/.claude`;
  - no `/Users` in the container, a read-only root, and a writable workspace;
  - the uv stand-in imports `yaml`.

  The first run failed only on the writable-workspace probe: a `mktemp` folder under `/var/folders` is not shared with the colima VM. The probe now uses a folder under `/Users`, where the real trial workspaces are.

**B-smk inside the sandbox.** One GLM-5.3 trial on MosaiCatcher (`d65cfba`, skill v2; the host checks are unchanged). It took 15 turns, 25 s and 97k / 4.0k tokens, against 14 turns and 102k on the host (§7.1). The proxy log of the trial shows only `ALLOW CONNECT refract.embl.de:443`. The trial **failed one key**: `profiles` lists 17 folders where the truth has 21. The student's regex `config\.v\d+\.yaml` leaves out the literal `+` of `config.v8+.yaml`, so the 4 `slurm_EMBL_*` folders of v8 and v9 were missed. All the other keys pass. This is a model slip on a rule the skill states in words only ("matching `config.v<N>+.yaml`"); it is not an effect of the sandbox, since the files and paths were all readable. The fix for skill B-smk v3 is to give the exact regex `^config(\.v\d+\+)?\.yaml$`. Not run.

**Volume.** 7 trials: 1.61M tokens in and 0.075M out through Refract.

**Limits.**

- The A2 v4.1 result rests on 3 GLM trials; DeepSeek and Qwen were not re-run with v4.
- In the sandbox, 1 trial only, which missed one key; GLM passed 3/3 on the host (§7.1). Pass rates in the box and on the host are not compared yet.
- The sandbox runs the A lots only if `mkdocs-material` is added to the image. It is not there now: the docs checks of lot A run on the host.
- The proxy filters by host name only. A student could still send arbitrary requests to Refract with the key it holds. Refract is the allowed service, so this is accepted for a spike.
- colima shares `/Users` with its VM, so the mount list is what isolates the container from the host home. Nothing else in `/Users` is reachable, because only the workspace is mounted. The probe `/Users absent` checks this.

**Next lots (Thomas, 2026-12-14).** Two new lot types are worth distilling to GLM-5.3, both run in the sandbox:

1. **C, code.** A small function and its tests, taken from a plan task that Sonnet has already built, which serves as the reference. Checks: `pytest` green, plus hidden tests the student does not see; only the expected files change; the diff stays within a size bound. If C passes 3/3, part of the build steps can go to GLM.
2. **A3, documentation from several sources.** A Progress page from 2 or 3 sources (note, spec, diff). Checks: `a_check.py` with must-cover points from each source, and every number found in one of them.

Not pursued: fact-checking and milestone reviews stay on Sonnet, because both rest on judgment. The teacher role (references and check scripts) also stays on Sonnet or Opus.

### 7.3 Fourth teacher session: skill B-smk v3 and lot C (code) in the sandbox (2026-12-14)

Same rules as §7.1 (`--bare --max-budget-usd 20`, Refract only, no login1, ssh or gh). Every trial ran in the student sandbox of §7.2 (adapter `claude-box`). New files are under `spikes/skill-distill/`: `skills/server-api-slice/SKILL.md`, the `checks/c_*` files, `sandbox/Dockerfile.py` and `sandbox/build-py.sh`. Thomas approved one teacher-side image build with network on 2026-12-14. It downloaded from PyPI and fetched uv-managed CPython.

**Skill B-smk v3.** The profile rule is now the exact regex `^config(\.v\d+\+)?\.yaml$`, with a ready one-liner that finds 21 folders on MosaiCatcher `d65cfba`, the truth. The `checks.sh` of §7.2 still held the literal `${CHECKS_DIR}` and `${BASE_REF}`, which `runs/init-smk.sh` fills in with `sed`. The rerun fills them in, and all 27 checks then pass in each trial.

| Lot | Skill | Model | Passes | Turns | Time | Tokens in / out |
|---|---|---|---|---|---|---|
| B-smk, box (§7.2) | v2 | GLM-5.3 | 0/1 (profiles 17/21) | 15 | 25 s | 97k / 4.0k |
| B-smk, box | **v3** | GLM-5.3 | **3/3** | 13 | 27 s | 66k / 4.0k |

**Lot C, code.** The task type is a small behaviour change in an existing API route of `spectio-server`, with a test. There are two instances of the same shape, and for each the start is the reference commit's parent:

- C1 `5f204238`: `changed_since_last_run` in `POST /launch:config-preview` becomes real (3 files, +57).
- C2 `c3a9a876`: a resume checks the compute's rules as they are now (3 files, +46).

- **Who built the references.** The brief asked for Sonnet instances. The session logs show that both commits were written by **Opus 5.5** on 2026-12-07, before the rule that workers run on Sonnet (2026-12-09). I found no small server slice of this shape built by Sonnet in the last 600 commits.
- **Bases without history.** Each start is a fresh repository with a single commit, the `git archive` of the parent. In a full clone, the solution would be readable with `git show`. The two starts must not share a repository either: C2 is the older commit, so C1's start already contains C2's solution.
- **Image `spectio-student-py:2.1.346`.** It builds on the §7.2 image and adds:
  - uv 0.11.32 and CPython 3.13.14, the versions pinned in `dev/versions.env`. Debian's SQLite 3.40 fails `check_sqlite_version`; this Python ships SQLite 3.53.1.
  - the locked dependencies (`uv export --frozen --group dev`) and `mkdocs-material`;
  - the three workspace packages, installed editable at `/work/packages/*`. Their metadata comes from the build, their code from the trial's workspace.

  The 16 probes of `isolation_test.sh` pass with this image (`STUDENT_IMAGE=spectio-student-py:2.1.346`).
- **Checks** (`checks/c_checks.sh` with `c1.env` or `c2.env`). Tests run in that image with `--network none` and a read-only workspace:
  1. nothing is committed;
  2. the changed files are among the route's module or modules, a test file under `tests/api/` and the spec;
  3. a source file changed;
  4. at most twice the reference's added lines;
  5. the student's own test files pass;
  6. the hidden tests pass: the reference commit's version of the test file, mounted over the student's.

  Before any trial, the checker was run on two trees. On the reference applied to the start, all checks pass. On the untouched start, the hidden tests fail with 1 failed (6 or 17 passed).
- **Skill `server-api-slice`**, written from C1 only:
  - v1: the files and line budget, then find the route, look for an existing pattern, read the test file's helpers, write the test and see it fail, make the change, run the test file, finish with `git diff --stat`.
  - v2 adds four rules: format with `ruff` instead of trimming lines by hand, never run a whole test directory, at most 12 reads before the first edit, and a format step.
  - An earlier draft also held hints from C2 (a problem slug, the compute key, the resume helpers). I removed them before the first trial, so that C2 tests transfer.

| Instance | Skill | Model | Passes | Turns | Time | Tokens in / out | Added lines | Cost (CLI estimate) |
|---|---|---|---|---|---|---|---|---|
| C1 | v1 | GLM-5.3 | 3/3 | 43 | 193 s | 898k / 10.7k | 67–85 | $0.29–0.58 |
| C1 | v2 | GLM-5.3 | 3/3 | 48 | 222 s | 781k / 10.8k | 74–81 | $0.42–0.48 |
| C2 (transfer, v2 unchanged) | v2 | GLM-5.3 | **3/3** | 48 | 287 s | 987k / 15.9k | 63–73 | $0.54–0.77 |

Medians, except the ranges. I read two diffs by hand:

- **C1 t2 (v1)** matches the reference's design: the same join on `workflows`, the newest run of the caller, and the layer hashes from `environment.config_layers`. It also filters out deleted runs, which the reference does not.
- **C2 t2** turns `enforce_rules` into a function of the compute name, returns early when it is `None`, updates the two launch callers and calls it from `relaunch`. That is the reference's design. The pipeline folder is passed as `Path(location)` where the reference uses `resolved.directory`; in that branch `location` is `str(resolved.directory)`, so the two are equal.

All 3 C2 trials put their test in `test_relaunch.py` rather than in the reference's `test_execution_profiles.py`, and the checks allow it.

**Limits.**

- **Turns.** The skill aims at 15–25 tool calls; the students used 46–58. Before the first edit, GLM made 25–34 calls, against the 12 that v2 allows: the cap in words does not hold. A list of the files to read, given by the prompt or the teacher, would likely cut exploration; this is not tried.
- **Context.** Input grows to 0.8–1.6M tokens per trial, because each turn resends the context. The extracted traces carry no usage figures per turn, so the peak context was not measured. No autocompact was seen.
- **Budget.**
  - The CLI's own cost estimate was $0.29–0.77 per trial, far below `--max-budget-usd 20`. The model name is unknown to the CLI (`unrecognized_model`), so this figure is nominal.
  - Time was 2–5 min per trial, except C1 v1 t1: it ran the whole `tests/api` directory (about 10 min), and the proxy connection then dropped (`ECONNRESET`, exit 1, but its checks pass). C2 t1 took 13 min for the same reason, inside the 25-min timeout, even after v2's rule against it.
- **Infrastructure.** Around 13:10, `refract.embl.de` stopped resolving: the EMBL VPN was down. After it came back, the colima VM's resolver still failed on that name. `net.sh` now takes `EGRESS_DNS=<ip>`, a DNS server for the proxy container only. The students stay on the internal network. The first run of C1 v2, which made no tool call at all, was discarded and run again. The egress log of the second proxy shows 24 `ALLOW CONNECT refract.embl.de:443` and nothing else.
- **Scope.** There are two instances of one task type, 3 trials each, GLM only. The references are Opus code, not Sonnet. The size bound (twice the reference) is loose: the students write 20–50 % more than the reference, mostly in their tests.

**Result.** GLM-5.3 does this kind of small server slice correctly, 6/6. The skill written on C1 transfers to C2 unchanged. It is slow, though: about 48 turns and 4 min, against an expected 15–25. A small server slice could go to GLM when its plan task names the route and the behaviour. The hidden-test check is what makes this safe.

**Volume.** 12 trials (3 B-smk, 9 C) plus 3 void ones (no tokens): 8.53M tokens in and 0.12M out through Refract.

### 7.4 Fifth teacher session: lot A3 (a page from three sources) and lot C v3 (a list of files) (2026-12-14)

Same rules as §7.3. Every trial ran in the student sandbox with the image `spectio-student-py:2.1.346`. `net.sh up` needed no `EGRESS_DNS` this time, and `isolation_test.sh` passed 16/16 with that image before any trial. New files under `spikes/skill-distill/`: `checks/lot-a3-prompt.md` and `checks/a3_checks.sh`; changed: `checks/a_check.py`, `skills/progress-section/SKILL.md` (v5) and `skills/server-api-slice/SKILL.md` (v3).

**Lot A3, the instance.** The T5 Progress page, `docs/progress/T5-deploy.md`, rewritten from three sources at commit `ab195082` (2026-12-10, the commit that first wrote that page):

1. the note: the decision log entry "2026-12-10 — T5";
2. the spec: the block "Git fetch guard, central mode" of api §5;
3. the diff: `sources/T5-code.diff`, the commit's code and overlay change (`git show --stat` plus `git diff`, 419 lines, the 268-line `test_git_guard.py` left out).

The start is `ab195082` without its page or its index line, as a repository with one commit (`git archive`), so that `git show` cannot reveal the page. The page of that commit is no answer key: its Evidence section quotes a cluster render and test runs that are in none of the three sources.

**The A3 checks.** `a_check.py` takes new options; with none of them it behaves as before.

- `--source NAME=PATH::START::END`: the excerpt of a file between two literals. When `--source` is given, the sources replace the note and the plan as the place every number on the page must come from.
- `--must-src`: must-cover points for each source:
  - note: `SPECTIO_GIT_ALLOW`, `ReadWriteOnce` or CronJob, bootstrap;
  - spec: `curloptResolve`, redirect, submodule, proxy;
  - diff: `git_guard.py`, `SPECTIO_BACKUP_KEEP_DAILY`, dev-internal.
- `--link`: links the page must hold (the spec anchor, the decision log).
- `--max-words`.

`a3_checks.sh` runs `tools/docs/check.py` and `mkdocs build --strict` in the image, with `--network none` and the workspace read-only. On the untouched start, the page check fails and mkdocs fails on the decision log's link to the missing page.

**The A3 reference** ran headless on Sonnet, on the host: 9 turns, 92 s, 437k / 5.7k tokens. It failed only the length check: 823 words by `\w+` against a cap of 700. A page from three sources is denser than one from a note, so A3's cap is 900 (`--max-words 900`). With that cap the reference passes all 27 checks.

**Skill `progress-section` v5** is v4.1 generalised, not a new skill.

- The sources are a list. When the prompt names a part of a file, only that part counts.
- The must-cover list takes 3–4 points from each source, with what to pick from a spec block (contract terms) and from a diff (new files, settings, overlay, tests).
- Evidence from a diff is what the sources show, never a count the student makes itself.
- The check commands are the prompt's. In the box they are plain `python3` and `mkdocs`, not the host `uv` path of v4.1.
- The length budget of v4.1 is unchanged.

**Lot C v3.** The same instance C2, start, checks and hidden tests as §7.3. The prompt now lists the files to read and names their parts:

- `relaunch.py` (`def relaunch`);
- `runs_write.py` (`def enforce_rules` and its two callers);
- `test_configpreview.py` (`test_launch_blocked_by_a_rule`);
- `test_relaunch.py` (the `resume` helper and `test_resume_failed_creates_child`);
- spec §5.14.

The list names no line numbers and says nothing of the design. Skill `server-api-slice` v3 adds one rule: when the prompt lists files, read those and nothing else before the first edit, at most 6 reads.

| Lot | Skill | Model | Passes | Turns | Time | Tokens in / out | Calls before first edit | Cost (CLI estimate) |
|---|---|---|---|---|---|---|---|---|
| A3 (T5, 3 sources), reference | none | Sonnet | 1/1 | 9 | 92 s | 437k / 5.7k | n/a | n/a |
| A3, box | progress-section v5 | GLM-5.3 | **3/3** | **20** | 153 s | 343k / 7.3k | n/a | $0.25–0.35 |
| C2, box (§7.3) | server-api-slice v2 | GLM-5.3 | 3/3 | 48 | 287 s | 987k / 15.9k | 25 | $0.54–0.77 |
| C2, box, file list | server-api-slice v3 | GLM-5.3 | **3/3** | 40 | 211 s | 1,067k / 13.8k | 21 | $0.49–0.62 |

Medians, except the ranges. Calls before the first edit come from the traces (first `Edit` or `Write` outside `.skill/`).

**What the trials showed.**

1. **A3 transfers.** The skill of one note works with three sources: 3/3 at 20 turns, and all 10 must-cover points of the three sources are on every page. The pages have 611–672 words by `\w+`, against 823 for the reference.
2. **A3 quality, read by hand (trial 2).** Every fact is in a source:
   - the `--stat` line (7 files, 243 insertions, 8 deletions);
   - `SPECTIO_BOOTSTRAP_LINK=on` in `config.env`;
   - the backup test that prunes 30 files to 7;
   - the IT request (OIDC client, DNS name, certificate), from the plan's T5 section.

   The overlay values are in one small table, and the page says what is not supported (a Git proxy).
3. **The file list helps, but not enough.** Calls before the first edit fell from 25 to 21, and turns from 48 to 40. The median stays above 25. Every trial still read 3–5 modules that were not on the list:
   - `environments.py` and `computes.py`, where the parent's compute and its rules live;
   - `conftest.py`, for the fixtures.

   Either the list was missing what the change needs, or GLM checks what it is about to call. No trial ran the whole `tests/api` directory, the §7.3 issue.
4. **C v3 quality, read by hand (trial 1).** This is the reference's design: `enforce_rules` takes the compute name, `None` means no rules, the two launch callers pass `chosen.profile.compute`, and `relaunch` calls it on the parent's layers. The diffs add 58–82 lines (the cap is 92), and all three put the test in `test_relaunch.py`.

**Limits.**

- One A3 instance, 3 GLM trials. A3's word cap (900) was set from the reference, after it had run.
- The A3 must-cover points are literal strings. A page could name them without explaining them; the hand reading covers 1 page of 3.
- C v3 is one instance. The file list was written by a teacher who knew the reference. A list written from the plan alone would likely be shorter.
- The egress log of this session was lost: the proxy container was removed by `net.sh down` before its log was saved. The isolation probes passed 16/16 at the start, and the proxy allows only `refract.embl.de:443`. `net.sh down` now saves the log to `runs/egress-<time>.log` first.

**Result.** A Progress page from several sources can go to GLM-5.3 with skill v5: 3/3, 20 turns, about $0.30 by the CLI's estimate. A file list in the prompt cuts lot C by about a sixth (48 → 40 turns), not to 25. The next lever is the list itself: it should name the helpers the change calls, not only the files it changes.

**Volume.** 6 trials: 3.75M tokens in and 0.064M out through Refract. One Sonnet reference: 437k / 5.7k.

### 7.5 Sixth teacher session: lot C v4 (a list with helpers) and lot A3 on a second step (2026-12-14)

Same rules as §7.4: students run with `--bare --max-budget-usd 20` in the sandbox, image `spectio-student-py:2.1.346`, Refract only. `isolation_test.sh` passed 16/16 before any trial. `net.sh down` saved the egress log: the two denials of the isolation probes (github.com, api.anthropic.com), then only `ALLOW CONNECT refract.embl.de:443`. New files under `spikes/skill-distill/checks/`:

- `lot-c2v3-prompt.md`, the §7.4 prompt, kept for the record;
- `lot-c2v4-prompt.md` and `lot-c1v4-prompt.md`;
- `lot-a3b-prompt.md` and `a3b_checks.sh`.

Changed: `skills/server-api-slice/SKILL.md` (v3.1).

**Lot C v4, a list that names the helpers.** The C2 prompt keeps the v3 list. A second list, "Helpers the change calls", names one part per file, with no line numbers and no design. The parts are the ones the v3 trials opened (from their traces):

- `rules_of` in `runs_write.py`;
- `Chosen` and `choose` in `api/computes.py`;
- `Snapshot` and `resume_snapshot` in `spectio/environments.py`;
- `builtins` in `spectio/computes.py`;
- the fixtures `settings`, `writer`, `authed_client` and `synthetic`.

Skill v3.1 changes one rule. The cap of 6 reads before the first edit becomes one read per listed entry, so that the longer list does not clash with the skill.

**C1 with the same list style (transfer).** I wrote the list for C1 from the task and the code at the start, without the reference diff. The files to read:

- `config_preview` and `_layer_view` in `configpreview.py`;
- the helpers `preview` and `fake_nextflow` of the route's test file;
- the spec row.

The helpers:

- `read` in `runs_read.py`;
- the tables `runs`, `workflow_versions` and `workflows`;
- the same fixtures as C2.

**Lot A3b, a second instance.** The instance is the image-cache change, commit `133086bc` (2026-12-10, #497), with three sources:

1. the note: the decision log entry "2026-12-10 — Per-user image cache and sequential pre-pull";
2. the spec: the block "Built 2026-12-10, per-user image cache…" of api §5.4;
3. the diff: `sources/IC-code.diff` (546 lines), which is `git show --stat` plus `git diff` over the 8 source files. The tests are left out of the diff, but they appear in the stat.

The page is `docs/progress/T1-image-cache.md`, step T1, and the info line names `#497`. The branch name is not in the local repository. The start is `133086bc` as a repository with one commit, and no page existed there. The must-cover points were fixed before the reference ran:

- note: `/scratch`, `mksquashfs`, library;
- spec: `NXF_APPTAINER_CACHEDIR`, `nextflow inspect`, `--apptainer-prefix`, 0700;
- diff: `prepull`, `SPECTIO_IMAGE_CACHE`, `output_tail` or `head.out`.

The cap stays at 900 words. The check fails on the untouched start only for the missing page; both docs gates pass there. The Sonnet reference passes 27/27 with 841 words. Skill `progress-section` v5 is unchanged (same file as §7.4).

| Lot | Skill | Model | Passes | Turns | Time | Tokens in / out | Calls before first edit | Added lines | Cost (CLI estimate) |
|---|---|---|---|---|---|---|---|---|---|
| C2, file list (§7.4) | v3 | GLM-5.3 | 3/3 | 40 | 211 s | 1,067k / 13.8k | 21 | 58–82 | $0.49–0.62 |
| C2, list with helpers | v3.1 | GLM-5.3 | **3/3** | 44 | 207 s | 891k / 12.0k | 28 | 54–80 | $0.46–0.63 |
| C1, no list (§7.3) | v2 | GLM-5.3 | 3/3 | 48 | 222 s | 781k / 10.8k | n/a | 74–81 | $0.42–0.48 |
| C1, list with helpers | v3.1 | GLM-5.3 | **3/3** | **38** | **99 s** | 493k / 7.4k | 22 | 69–75 | $0.30–0.32 |
| A3b (image cache), reference | none | Sonnet | 1/1 | 16 | 89 s | 882k / 6.5k | n/a | n/a | $0.41 |
| A3b, box | progress-section v5 | GLM-5.3 | **3/3** | **18** | 97 s | 264k / 6.2k | n/a | n/a | $0.28–0.34 |

Medians, except the ranges. Calls before the first edit come from the traces: the first `Edit` or `Write` outside `.skill/`.

**What the trials showed.**

1. **The helpers do not take C2 under 25 turns.** The median rose from 40 to 44 turns, and calls before the first edit from 21 to 28. Trial 1 used about 17 reads on the listed parts, more than one per entry. It then left the list to find how a layer's text breaks a rule (`configeffective.py`, `resolve`), which it needed to build its test. The start already has that setup: `failed(..., config_text=...)` in `test_execution_profiles.py`, which the reference test uses. Neither list names it.
2. **The bottleneck in C2 is the test, not the source.** The source change of trial 2, read by hand, is the reference's design:
   - `enforce_rules` takes the compute name and returns when it is `None`;
   - the launch callers pass `chosen.profile.compute`;
   - the resume calls it on the parent's layers.

   The diffs add 54–80 lines (the cap is 92).
3. **The list style transfers to C1, and helps there.** Against v2 with no list, the median fell from 48 to 38 turns, and the time from 222 to 99 s. The input tokens fell by 37 %. C1's change is local to one route, so its list holds everything the change needs.
4. **A3 generalises.** On a second step with a longer diff (546 lines against 419), skill v5 unchanged passes 3/3 at 18 turns (T5: 20). It uses 30 % of the reference's input tokens. The pages have 616–649 words, against 841 for the reference.
5. **A3b quality, read by hand (trial 2).** I traced 10 sampled facts, and each is in exactly one source:
   - in the diff: `INSPECT_S = 900`, `MAX_FAILURE_MESSAGE`, SEC-NFERR-03, `_quote_head_output`, `_inspect_args`;
   - in the spec: the rename into place, `getCachePathFor`, `Image.pull`, the per-environment lock;
   - in the note: "five nf-core".

   The test counts come from the diff's stat, not from a count the student made. **[to be validated]** is kept where the spec has it.

**Limits.**

- One instance per lot, 3 trials each.
- The C lists were written by a teacher who had read the earlier traces (C2) or knew the task (C1); a list written from the plan alone is not tested.
- The C1 comparison is against v2 with no list. v3 with a files-only list was never run on C1, so the list's two halves are not separated there.
- The A3b must-cover points are still literal strings, and the hand reading covers 1 page of 3.
- The reference ran on the host with the user's skills loaded, not `--bare`.

**Result.** A3 holds on a second step: 3/3 at 18 turns with skill v5 unchanged, about $0.30 by the CLI's estimate. A list that names the helpers cuts C1 to 38 turns and 99 s. It does not cut C2, where the cost is building the test. The next lever for C2 is to name the existing test setup (`failed(..., config_text=...)` in `test_execution_profiles.py`) in place of more source helpers.

**Volume.** 9 trials: 5.21M tokens in and 0.080M out through Refract. One Sonnet reference: 882k / 6.5k.

### 7.6 Same session: Sonnet references for lot C, and a skill that works in batches (2026-12-14)

**The target (Thomas, 2026-12-14).** A student is equivalent to Sonnet when it gets the same result (checks, hidden tests, design) with at most 1.5 × the turns of a Sonnet reference on the same prompt. The Refract cost does not matter for now. The lot C references so far were Opus commits from the autopilot, with no turn count. The two references below ran like the A and B references: headless `claude -p --model sonnet`, on the host, in a fresh clone, with the v4 prompt of §7.5.

| Lot | Sonnet | Target | Best GLM before |
|---|---|---|---|
| A | 12 | 18 | 17 |
| A2 | 13 | 19 | 17 |
| B-smk | 11 | 16 | 15 |
| A3 (T5) | 9 | 13 | 20 |
| A3b (image cache) | 16 | 24 | 18 |
| C1 | **16** (104 s, 998k / 7.2k, $0.44) | 24 | 38 |
| C2 | **26** (217 s, 1,794k / 10.7k, $0.60) | 39 | 40 |

Both references pass all 6 checks, hidden tests included (C1: 82 added lines; C2: 62). They seldom run tools in parallel: 15 calls in 13 turns for C1, 25 in 22 for C2.

**Where the gap is.** On C2 Sonnet also makes 21 calls before its first edit, as GLM did with v3. The difference is in how each call is used:

- Sonnet reads in large pieces: the whole test file with `cat`, or `grep -A45`, or several `sed` ranges in one call.
- It writes its test in one heredoc and changes the source in one `python3` script.
- It runs pytest 2 or 3 times.

After the first edit, Sonnet makes about 4 calls on C2 and GLM about 20.

**Skill `server-api-slice` v4, then v5.** v4 asks for work in batches:

- several reads per call, about 10 read calls before the first edit, and the listed parts in 2–4 calls;
- one edit for the test and one per source file;
- pytest at most 3 times;
- ruff and the re-test in one call, and one finishing call.

v5 adds two things: an example of a `python3` script that makes several replacements in one call, and the rule that a failing test is run once with `-x -vv`, then fixed in one edit, with no debug scripts.

**The prompts.**

- **C2 v5** names the test setup the start already has: `failed(..., config_text=...)`, `resume` and `COMPUTES` in `test_execution_profiles.py`. It drops the source helpers the change does not call; `rules_of` and `Chosen` stay.
- **C1 v6** adds two parts the v5 trials all opened: where `POST /runs` records `config_layers` (`runs_write.py`) and `class ConfigLayer`.

| Lot | Skill | Trials | Passes | Turns (median, range) | Time | Tokens in / out | Calls before first edit | Added lines | Cost (CLI estimate) |
|---|---|---|---|---|---|---|---|---|---|
| C2 v5 | v4 | 3 | **3/3** | **36** (28–42) | 149 s | 756k / 12.9k | 16–23 | 54–65 | $0.44–0.77 |
| C1 v4 prompt | v4 | 3 | 3/3 | 35 (29–48) | 119 s | 499k / 11.3k | 15–23 | 73–87 | $0.32–0.61 |
| C1 v6 | v5 | 5 | **5/5** | **29** (29–32) | 122 s | 474k / 10.3k | 12–22 | 66–75 | $0.31–0.43 |

**What the trials showed.**

1. **C2 meets the target.** The median is 36 turns, against 39. Naming the existing test setup was the lever: the best trial took 28 turns, near Sonnet's 26.
2. **C1 is close, not there.** The median is 29 against 24 (1.8 × Sonnet), and the spread fell from 29–48 to 29–32.
   - With v5, trial 1 made 3 edits and ran pytest 3 times, as the skill asks.
   - Trials 3–5 still made 5–7 edits and ran pytest 6–9 times: GLM follows the batching rule only in part.
3. **The variance came from the student's own test.** The 48-turn trial of the v4 run spent 13 calls debugging its test, with a debug script. With the v5 rule, no trial went over 32.
4. **The result matches Sonnet everywhere:** 11/11 trials pass all checks and hidden tests, within the line budgets.

**Limits.**

- One Sonnet reference per lot. It ran on the host with the user's skills loaded, not `--bare`, so the targets rest on a single run.
- The lists were written by the teacher after reading traces.
- C1 v6 changed the list and the skill at once, so their effects are not separated.

**Result.** Lot C reaches Sonnet's result on both instances. On turns, C2 is within the target (36 against 39) and C1 is at 1.8 × Sonnet (29 against 24). The working method (batches) and the prompt's list of the existing test setup are what move GLM towards Sonnet. Further hints about sources barely move it.

**Volume.** 11 trials: 6.81M tokens in and 0.132M out through Refract. Two Sonnet references: 2.79M / 17.9k, $1.04. Egress logs: `runs/egress-20261214-2034.log` and the one before it show only the probe denials and `refract.embl.de:443`.

### 7.7 Same session: a fixed read plan closes the turn gap on C1 and A3 (2026-12-14)

**Where C1's turns went.** The v6 traces of §7.6 and Sonnet's reference split the same way: few calls after the first edit (GLM 8–9, Sonnet 6–7), but **19–22 calls before it for GLM against 8 for Sonnet**. Each Sonnet read call chains 3–4 commands (`cat` a test file, `grep -A45`, several `sed` ranges). Most GLM read calls answer one question with one `grep` or one `sed`, then leave the list for side questions (the principal, the run's owner, `insert_run`). The A3 traces show the same pattern: GLM opened each source, the plan, the style model and the index with its own `Read` (12 calls before the page), against 4 batched Bash calls for Sonnet.

**The fix is in the method; the lists and prompts are unchanged.**

- **`server-api-slice` v6.** Read call 1 takes the whole list in one Bash call (`grep -n -A<lines>` per named part, `cat` for a test file under 300 lines). Read call 2 takes what call 1 cut short. Calls 3–5 only answer questions written down beforehand, all in one call. At most 5 read calls before the first edit, 12–16 calls in all. After that, each edit is chained with its check: test and run in one call; source, spec row and run in one call.
- **`progress-section` v6 (batch rule).**
  - Call 1 is one Bash call that prints each named part with `awk`, the plan section, the style model's head, the index section and the nav lines. Call 2 is one `Read` of the diff (Bash cuts output above 30 KB, and the A3b diff is 29.5 KB).
  - The page is written in one `Write`. The index and nav lines go in one `python3` call, and both checks and the clean-up in one call: 6–9 calls in all.
  - The example uses placeholders, not the T5 headings.

| Lot | Sonnet | Target | Before (§7.5, §7.6) | v6: passes | Turns (median, range) | Time (median) | Tokens in / out (sum) |
|---|---|---|---|---|---|---|---|
| C1 | 16 | 24 | 29 | **5/5** | **13** (10–16) | 88 s | 835k / 37.6k |
| A3 (T5) | 9 | 13 | 20 | **3/3** | **8** (7–13) | 94 s | 468k / 19.0k |
| A3b (image cache) | 16 | 24 | 18 | **3/3** | **11** (8–16) | 108 s | 570k / 22.8k |

**What the trials showed.**

1. **All three lots are within the target, and at or below Sonnet's turns.** Every trial passes all checks: C1 hidden tests 7/7 and 67–78 added lines (max 114); A3 and A3b every must-cover point, both docs gates, and only three files.
2. **C1 calls before the first edit fell from 19–22 to 5–8**, the skill read included; pytest ran 3–5 times. The trial 2 diff has the reference's design: one query on `runs` joined to `workflow_versions` and `workflows`, filtered on owner, location and engine, newest first.
3. **The spread comes from two avoidable slips.**
   - A read call whose `awk` range ran too far: Claude Code saved the output to a file, and reading it back cost 2–3 calls (A3 trial 2, A3b trial 2).
   - An index insert that put the line in the wrong place: 3 more calls in A3b trial 2.
4. **A3b trial 1 read by hand.** 653 words. 14 sampled facts were each found in a source, among them `17 files changed, 582 insertions(+), 18 deletions`, `INSPECT_S = 900`, 9.27.2, SEC-NFERR-03 and `procs = 4`. One loose wording: the page says `test_init.py` "grows by 26 lines", but its `--stat` line counts 26 changed lines, one of them a deletion.

**Installed.** Both v6 skills are in `.claude/skills/` (`server-api-slice`, `progress-section`), with `disable-model-invocation: true`. They are for the Refract students: `refract-dispatch` copies them into the workspace, and they stay off Claude's own skill list, so they add nothing to the startup context.

`progress-section` now carries A3's cap: 450–800 words from several sources, and the check rejects a page above 900 words (above 700 from one note). The trials ran with the 600/700 wording; the looser cap was not re-run. The frontmatter check passes: 24 skills, 0 problems.

**Limits.**

- One Sonnet reference per lot, run on the host with the user's skills and not with `--bare`.
- 3–5 trials per lot, and one page of three read by hand.
- The C1 list was written by the teacher (§7.6).
- The skill examples are close to these lots (the route tables, the three-source layout). Transfer to a lot of another shape has not been measured.

**Volume.** 11 trials: 1.87M tokens in and 0.079M out through Refract. No Sonnet reference this time. Egress log `runs/egress-20261214-2058.log`: only `refract.embl.de:443` (18 connects).

### 7.8 Night run: the v6 skills in the box, and the dispatch path (2026-12-14, 21:26 to 21:52)

**What ran** (`spikes/skill-distill/runs/night/night.sh`, summary in `runs/night/SUMMARY.md`, log in `runs/night/night.log`):

- **Phase 1, Docker box** (`sandbox/claude-box.sh`: `claude -p --dangerously-skip-permissions`, egress only through the proxy). Three trials each, all with the installed v6 skills:
  - A3 and A3b, with the 450–800 word cap and the 900-word rejection that §7.7 had not re-run;
  - C2 with `server-api-slice` v6;
  - A2 (a page from one note) as a non-regression.
- **Phase 2, `refract-agent` on the host** (the path that `refract-dispatch` uses): C1 and A3, three trials per arm. The two arms differ only in the worker rule about shell commands:
  - **stock** (`~/.local/bin/refract-agent`): "no `cd`, no loops or `&&` chains, no pipes";
  - **batch** (copy in `runs/night/refract-agent-batch`, lines 54–56): chain with `;` or `&&`, pipes and heredocs when a skill asks for batched calls.

  The profiles, permission mode and sandbox are the same in both arms.

| Lot | Path | Sonnet | Target | Passes | Turns, median (range) | Tokens in / out (sum) |
|---|---|---|---|---|---|---|
| A3 (T5) | box | 9 | 13 | **3/3** | **12** (7–15) | 702k / 21k |
| A3b (image cache) | box | 16 | 24 | **3/3** | **8** (6–12) | 441k / 18k |
| C2 | box | 26 | 39 | **3/3** | **23** (18–29) | 1868k / 40k |
| A2 (one note) | box | 13 | 19 | **3/3** | **8** (7–11) | 365k / 34k |
| C1 | host, stock | 16 | 24 | 3/3 | 27 (21–31) | 2309k / 44k |
| C1 | host, batch | 16 | 24 | 3/3 | 22 (15–36) | 2363k / 58k |
| A3 | host, stock | 9 | 13 | 3/3 | 21 (13–22) | 1513k / 34k |
| A3 | host, batch | 9 | 13 | 3/3 | 20 (17–21) | 1190k / 35k |

The Sonnet column is the reference turn count of each lot, and the target is 1.5 × Sonnet (§7.6, §7.7).

**What the trials showed.**

1. **The skills hold in the box.** 12 of 12 trials pass every check, and each median is under its target: A3 at 12 against 13, C2 at 23 against 39. A3's 900-word cap holds: no page was rejected. A2 keeps the one-note case working.
2. **On the host, both arms were refused the skill's batched reads.** The reports say so in their "Open issues":
   - batch: every trial has one or two denials, for example `grep … | grep -v …; awk …`, a heredoc followed by `&&`, and a `python3` heredoc refused as "brace with quote character — expansion obfuscation";
   - stock: all three A3 trials were refused the skill's compound `awk` read.

   The refusals come from Claude Code's permission layer under `dontAsk` / `acceptEdits`, not from the rule text. After each one, the worker fell back to one `Read` or `grep` per file. That is the reading pattern §7.7 removed, and it brings the turn counts back up: A3 at 20–21 against 12 in the box.
3. **The batch rule alone is not enough.** On C1 it gains 5 turns (median 22 against 27, under the target of 24), but its range reaches 36. On A3 it gains 1 turn, and both arms stay above 13. Dispatch needs the batched calls to be let through, not just allowed in the rules.
4. **The night was clean** (checked on 2026-12-15): no student container, `student-net` down, and the egress log `runs/egress-20261214-2142.log` has 37 lines, all `refract.embl.de:443`. No `distill-*` tmux session was left running. No trial failed, so there was no failed log to read. The host trials cannot run `git` by design, so the skills' final `git diff --stat` was skipped in every phase 2 report.

**Proposal (global files, not edited; waiting for Thomas).**

- **(a), recommended: route the skill lots to the box path.** `refract-dispatch` runs them with `claude-box.sh`: `--dangerously-skip-permissions` inside the container, whose only egress is `refract.embl.de:443` through the proxy. This path is validated tonight. `WORKER_RULES` stays as it is for host lots.
- **(b): keep the host, and let the batched reads through there.** This needs both the batch wording of lines 54–56 in `WORKER_RULES` and a permission change in the `code` and `ro` profiles, for example `bypassPermissions` behind the existing sandbox. That loosens a global tool, and it was not measured tonight.
- **Routing table, for a new "Traps" entry in `refract-dispatch`:**

| Lot type | Skill copied into the workspace | Model | Check | Turn cap |
|---|---|---|---|---|
| server API slice (route + test + spec row) | `server-api-slice` | GLM-5.3 | `checks/c_checks.sh` (+ hidden tests) | 1.5 × the Sonnet reference, else 40 |
| Progress page from several sources | `progress-section` | GLM-5.3 | `checks/a3_checks.sh` / `a_check.py` (450–800 words, rejected above 900) | 24 |
| Progress page from one note | `progress-section` | GLM-5.3 | `checks/a2_checks.sh` (rejected above 700) | 19 |
| any other lot | none | GLM-5.3 | the lot's own check | unchanged |

**Decision (Thomas, 2026-12-15): (a).** `refract-dispatch` (a global skill) has a new §4b that routes the two skill lot types to the box, with the routing table above, and its Traps entry on compound commands is updated. `refract-agent` is unchanged.

**Limits.** 3 trials per cell. The batch arm was never run with chains actually allowed on the host, so the size of (b)'s gain is not known. The transfer to lots of another shape is still not measured (§7.7).

**Volume.** 24 trials, 10.75M tokens in and 0.28M out through Refract. Opus: about 20 tool calls for the reading; Sonnet: 0.

### 7.9 Wave 2, session 1: lots 3 and 4 (2026-12-15)

Wave 2 hands five more lot types to the student (brief `briefs/brief-t16-distill-wave2.md`). This session did the lots 3 and 4. All trials ran in the Docker box of §7.8 (`claude-box.sh`, GLM-5.3, `--bare --max-budget-usd 20`), and the checks ran on the host, hidden tests included.

**Method kept.** The reference commit's test file is the hidden test; the prompt states the observable contract and names the parts to read (§7.6); the checks passed on the reference first and failed on the start state (lot 3), and on the expected row and on mutated copies of it (lot 4). The Sonnet references ran as `claude -p --model sonnet` in a fresh clone, no skill, with the workspace's own venv. `claude --bare` could not be used as such: it reads no OAuth or keychain login and the session has no API key, so the reference ran with `--setting-sources ""`, `--disable-slash-commands` and `--strict-mcp-config` (the init message lists 0 skills, 0 slash commands, 0 MCP servers). **[to be validated]** whether the clone's own `CLAUDE.md` was loaded in the references.

#### Lot 3: a fix in the runner, with its test (transfer of `server-api-slice`)

| Instance | Reference commit (start = its parent) | Contract the prompt states |
|---|---|---|
| L3a, learn | `48229117`: `nextflow_config` writes `apptainer.runOptions` from the environment's `apptainer_args` (+4 source, +16 test, one spec clause) | the config line, no line without Apptainer or arguments, `ValueError` on a shell-readable argument |
| L3b, transfer | `abffc6d6`: `prepull.pull` tries a failed pull three times (+18/−6, +23 test) | 3 tries, a stderr line, a delay from `SPECTIO_PREPULL_RETRY_S` (30 s), the success lines of a later try |

`d1aef7ec` (the inspect writes no reports) was kept as a spare: its hidden test slices the script text, so the prompt would have had to give the code's structure.

| Instance | Sonnet (3 runs) | Target | Skill | GLM turns, median (range) | Passes | Tokens in / out (3 trials) |
|---|---|---|---|---|---|---|
| L3a | **11** (7–12) | 16 | v6, unchanged | 14 (12–15) | 3/3 | 434k / 15k |
| L3a | | | v7 | 10 (8–10) | 3/3 | 350k / 14k |
| L3a | | | **v8** | **9** (9–14) | 3/3 | 317k / 13k |
| L3b | **10** (10–11, final prompt; 12 on the first prompt) | 15 | v6, unchanged | 22 (16–24) | 3/3 | 848k / 29k |
| L3b | | | v7 | 22 (16–22) | 3/3 | 773k / 32k |
| L3b | | | **v8** | **17** (15–18) | 3/3 | 555k / 24k |

Every trial passes every check: own tests, hidden tests, files within the allow-list, 21–57 added lines (max 50 and 82).

**What the trials showed.**

1. **The skill transfers to the runner as it stands.** v6 had never named `packages/spectio`, and L3a was already under its cap (14 against 16). The `spectio_server/api/` paths and the `cd` of the skill did not stop a student that the prompt told which files and which test command to use.
2. **The first L3b batch took 31 turns, from the box and not from the student.** `/tmp` in the container was `noexec`, so pytest's `tmp_path` could not run the stub `apptainer` (`Permission denied`, 21 to 24 hits per trial) and the students spent their turns working around it. `claude-box.sh` and `isolation_test.sh` now mount `--tmpfs /tmp:exec`; the isolation test still passes 14 of 14 (no route out but Refract, read-only root, no ssh, no gh). The 22 turns of the next row are the real number for v6.
3. **What cost turns on L3b, and the edits.** v6 trials spent 9 calls trying the stub by hand in `/tmp` and 5 on a ruff loop, because a rewritten `subprocess.run(` lost its `# noqa: S603`. v7 adds: reuse the file's stub pattern, a stub that fails once counts calls in a file named by an environment variable, tests set the delay variable to 0, keep every `# noqa` comment. v7 changed little on L3b (22). The v7 traces showed a test written on two images (the stub's single failure hit the first, the assertions broke) and three edits of the test file. v8 and the prompt say: one image (`FASTQC`), the stub and the test in one edit. That brought L3b to 17.
4. **L3b stays above its target** (17 against 15, 1.7 × Sonnet's 10), the same shape as C1 in §7.6 (1.8 ×). The range 15–18 shows the slips are in the student's own test, not in the reading.

#### Lot 4: the corpus compatibility row (extends B and B-smk)

The row is one JSON object per pipeline, `compat_row.json`: pipeline, pin, engine, `min_engine` and the number of processes or rules (both read from the sources), then `software`, `overlay`, `result`, `runs`, `failed_classes` and `zero_intrusion` (aggregated from the fixture). The check, `checks/l4_check.py`, recomputes every value from the clone and the fixture; the expected rows equal its output and the round-7 table of `T1-corpus.md` (78 processes for rnaseq 3.27.0, 25 rules for rna-seq-star-deseq2 v3.1.2).

| Instance | Pipeline | Runs of the fixture |
|---|---|---|
| L4a, learn | Nextflow, nf-core/rnaseq 3.27.0 (shallow clone at the tag: the local clone stops at 3.18.0) | rows 67 (failed, class `spectio`) and 82 (succeeded): "green at the second try" |
| L4b, transfer | Snakemake, snakemake-workflows/rna-seq-star-deseq2 v3.1.2 (`runs/base-smk2`) | row 69 (succeeded) |

| Instance | Sonnet (3 runs) | Target | Skill | GLM turns, median (range) | Passes | Tokens in / out (3 trials) |
|---|---|---|---|---|---|---|
| L4a | **4** (4–4; 3 on the first prompt) | 6 | v1 | 6 (6–7) | 3/3 | 61k / 4k |
| L4a | | | v2 | 5 (4–6) | 3/3 | 38k / 4k |
| L4a | | | v3 | 7 (4–7) | 3/3 | 62k / 5k |
| L4a | | | **v4** | **4** (4–5) | 3/3 | 34k / 4k |
| L4b | **3** (3–3; 4 on the first prompt) | 4.5 | v1 | 7 (6–7) | 3/3 | 65k / 4k |
| L4b | | | v2 | 4 (4–4) | 3/3 | 26k / 3k |
| L4b | | | v3 | 4 (4–5) | 3/3 | 32k / 3k |
| L4b | | | **v4** | **4** (4–5) | 3/3 | 32k / 4k |

**What the trials showed.**

1. **v1 asked for 4 to 6 calls** (look, write the script, check) and took 6–7 turns. **v2** is one script that writes the file, checks it and prints the row, with the Nextflow and the Snakemake part in the same template; the template passes 16 of 16 checks on both clones before any trial. That gave 4–5 turns.
2. **v3 got worse on L4a** (7). Putting "your next call is the script" at the top did not stop the first `ls`; what cost turns was the rule for `overlay` and `zero_intrusion`: the student read the long `failure` text of the failed run and rewrote the script to decide whether it named an overlay.
3. **v4 makes the rule mechanical**, in the prompt and the skill: `none`, unless the word `overlay` (or the words `pipeline itself`) appears in a failure text. The Sonnet references were re-run on this prompt (4 and 3 turns). Both instances then reach 4 turns, at or under the targets (L4b's 4.5 is under its range's top, 5).
4. **The result is the same as Sonnet's on both engines, 6 of 6**, with about a tenth of the tokens of a lot 3 trial.

#### Limits

- **The transfer instance was also used to tune.** L3b (v7, v8, the prompt's image line) and L4b (v2–v4) were read after each batch. A third instance of each type, never seen, would measure the transfer; there is none yet.
- **The L4 fixture is rebuilt from the round-7 matrix**, by `checks/l4_make_fixture.py`, in the shape of `collect_runs.row_of`. No server could be reached, so the lot tests the reading and the aggregation, not the collection of the data. The expected rows and the fixture come from the same table.
- **The L4 targets (4.5 and 6) leave one turn of slack**: the Sonnet references take 3 or 4.
- **Prompts were revised during the session** (L3b: one image; L4: the keyword rule). The Sonnet references were re-run on each revision and the tables give the final ones.
- **Egress log gap.** `net.sh up` removes the running proxy and its log. I ran `up` twice in a row before the L3 v7 batch, so the log of the window of L4 v2 and v3 (12 trials) was lost. The three logs that exist (`runs/egress-20261215-1232.log`, `-1236.log`, `-1249.log`) show only `refract.embl.de:443`, plus the four probes of `isolation_test.sh` (DENY `github.com:443`, `api.anthropic.com:443`) in the second.
- **The box was shared without a check, by two sessions.** A session running lot 5 (tmux `distill-rr-fu116-glm`, three student containers on `student-net`) was started at 12:49 while I used the box, and my last `net.sh down` (12:49) removed the proxy it needed. The session of lot 2 then ran `net.sh up` at about 12:50, which replaced the proxy again. None of my trials overlapped that `up`: the last ended at 12:49:09. `refract-dispatch` §4b should say to look at `docker ps` and `tmux ls` before `up` and `down` (in the routing diff).

#### Routing diff for `refract-dispatch` (not applied; waiting for Thomas)

`spikes/skill-distill/routing-diff-wave2-s1.diff`: the first row of the §4b table widened to "small change + test in one module" (a route of `spectio-server` or the runner of `spectio`, caps 16 and 15 from the Sonnet medians), a row for `corpus-compat-row` (cap 6), the "is the box in use" check before `up` and `down`, and the `/tmp:exec` note.

**Volume.** 45 student trials through Refract: 5.14M tokens in, 0.20M out. 26 Sonnet reference runs: 3.53M in, 0.07M out, about $2.2 by the CLI's estimate. Opus: about 120 tool calls.

### 7.10 Wave 2, session 3: lot 2, a small web fix (2026-12-15)

Lot 2 is a fix of a state or behaviour in the web client (`web/src`, React + TypeScript) with its vitest test. Layout, styling and the design canon stay with Opus and `ui-designer`: both prompts say so, and the check allows only `web/src/**/*.ts(x)`, no CSS. Same method as §7.9: the reference commit's test files are the hidden tests, the check passed on the references and failed on the starts before any trial, and the trials ran in the box (GLM-5.3, `--bare --max-budget-usd 20`).

**A web image.** `sandbox/build-web.sh <ref>` builds `spectio-student-web:<sha8 of web/package-lock.json>` on `spectio-student:2.1.346`. Node 24.22.1 (`dev/versions.env`) comes from `node:24.22.1-bookworm-slim` (digest `be8204d4…`), because the host is arm64 and `versions.env` pins only the linux-x64 tarball. `npm ci --ignore-scripts` (as CI) into `/opt/web` is the one download. The two starts have different lockfiles, so there are two images: `e8e6628f` and `30f354f5`. The box's root is read-only. vite and vitest write `node_modules/.vite` and `.vite-temp`, so both are links into the `/tmp` tmpfs, and the image's `npm` and `npx` wrappers create the two directories first. A trial's workspace links `web/node_modules` to `/opt/web/node_modules` (distill `--setup`); the link goes into `.git/info/exclude`, because the pattern `node_modules/` does not match a symlink. The egress log shows the students' `npx` asking `registry.npmjs.org:443` about 20 times, each one denied. Every check still ran.

**No linter.** `web/` has no eslint or biome; CI runs `npm test` and `tsc --noEmit && vite build`. The check's "lint" is a grep of the added lines for `: any`, `as any`, `@ts-ignore`, `@ts-expect-error`, `.only(`/`.skip(` and `console.log`. Its first form matched "page: any other error" in a test name and failed a correct trial; it now matches `any` only in a type position.

| Instance | Reference commit | Start | Contract the prompt states |
|---|---|---|---|
| L2a, learn | `6c4b280e` FU-P3-85e review (+52 web lines) | `cb4ae603` | the work-directory folder page: 409 "The run's directory is not reachable" + the error's message, 503 "Spectio cannot read the cluster's files right now" + its sentence, each in a `role="alert"` with Retry that reads again; the file page's back link goes to its folder with `sort`, `q`, `focus`, `task`, `attempt`, named after the folder or "work directory" |
| L2b, transfer | `c391fae8` FU-P3-124, web half (+41) | its parent plus the commit's server, OpenAPI and spec files (the API already sends `head_logs`) | `head_logs` on `RunDetail` and its fixtures; the failed run's aside tails "Head errors" only when `head-err` is listed, else the engine log; the Logs tab offers Head errors only then; a `source=head-err` link falls back to the engine log; `source=head-err` is never asked for |

| Instance | Sonnet (3 runs) | Target | Skill | GLM turns, median (range) | Passes | Tokens in / out (3 trials) |
|---|---|---|---|---|---|---|
| L2a | **9** (see limits) | 13 | v1 | 22 (21–37) | 3/3 | 1701k / 53k |
| L2a | | | v2 | 13 (12–15) | 3/3 | 660k / 56k |
| L2a | | | v3 | 15 (9–17) | 3/3 | 712k / 43k |
| L2a | | | **v4** | **10** (10–25) | 3/3 | 984k / 58k |
| L2b | **8** (6–9) | 12 | v2 | 20 (17–20) | 3/3 | 901k / 30k |
| L2b | | | v3 | 12 (11–15) | 3/3 | 574k / 29k |
| L2b | | | **v4** | **14** (11–15) | 3/3 | 729k / 33k |

Every trial passes every check: its own tests, the hidden tests, `tsc`, the lint grep, files in the allow-list, and diffs within twice the reference (max 104 and 82 lines).

**What the trials showed.**

1. **The result is never the problem: 21 of 21 trials pass, from v1 on.** The turns are. v1 read 6–9 times outside the list (the route table, sort types, other test files), and one trial ran two test files the task never named. A test there failed under load, and the student spent 6 calls on `git stash` to prove it was not its own.
2. **v2** caps the reads at 3 before the first edit and makes the prompt's list the map ("no `ls`, copy the sibling the task names"). It also says to read results with `tail -60` and to run only the named test files, never `git stash`. L2a went from 22 to 13.
3. **The transfer at v2 took 20 turns, from the reading of a 1,234-line file.** The student read `RunDetailPage.tsx` in 8 narrow `sed` calls. Sonnet does it in two: one `grep -n` over every keyword of the task, then one `sed -n 'A,Bp;C,Dp;…'` of all the ranges. **v3** teaches this map-then-cut plan, with its example taken from L2a and not from L2b. L2b came to 12, at its target. v3 also says not to finish on `tsc` alone: one v2 trial never ran its tests (it passed anyway).
4. **v4 adds one rule from the v3 traces**: copy a link's `to`, `params` and `search` from the sibling link, and do not read route or type files for them. L2a came to 10; L2b stayed at 14.
5. **The spread between batches is as large as the effect of the edits.** L2a's last two batches range 9–17 and 10–25, and L2b's 11–15 twice. One student in three still reads outside the list before its first edit, whatever the rule. Over v3 and v4 together, the median is 12.5 on L2a (target 13) and 13 on L2b (target 12).

#### Limits

- **The skill's author saw both instances.** v1 was written after reading both references, so its generic tips (a new field goes into every fixture; `fetched` shows a request was never made; query by role) also fit L2b. The L2b prompt itself states the fixture step. v3 and v4 were tuned on traces of both instances. The overfitting test (`briefs/t16-overfit-prompts-2026-12-15.md`, session B) measures the transfer on 3 web fixes never seen, and with no skill.
- **Sonnet's turn counts are unreliable on two L2a runs.** `num_turns` was 2 and 6 for 12 and 20 tool calls; these were the slow runs, at 278 s and 712 s. The target uses the first run, 9 turns for 8 calls; the three runs' tool calls were 8, 12 and 20. The references ran on the host with Node 20.19, not the pinned 24, and their checks ran in the box image.
- **A prompt was revised during the session.** The first L2a prompt said "an alert", and Sonnet reused a component without `role="alert"`, so 2 hidden tests failed. The prompt now names the role, and the reference was re-run on it.
- **Flaky checks under load.** Two Sonnet L2b references failed their own tests when 6 runs shared the machine, and passed alone (Testing Library's `findBy` waits 1 s). The check now retries a failing vitest run once and marks it `(retry)`; no trial needed the retry.
- **The shared box.** `net.sh up` at about 12:50, before I looked at `tmux ls`, replaced the proxy of a lot 5 batch (§7.9 Limits, and `t16-distill-wave2-s2-2026-12-15.md`, which voided that iteration). My trials ran from 15:20, after the other sessions had ended. Egress log `runs/egress-20261215-1612.log`: ALLOW only `refract.embl.de:443`, plus the `registry.npmjs.org` denials above.

#### Routing diff for `refract-dispatch` (not applied; waiting for Thomas and the overfitting test)

`spikes/skill-distill/routing-diff-wave2-lot2.diff`: a `web-state-fix` row (image per lockfile, `w_checks.sh`, cap 1.5 × Sonnet: 13 and 12), and the `node_modules` link for a web lot's workspace.

**Volume.** 21 student trials through Refract: 6.26M tokens in, 0.30M out. 7 Sonnet reference runs that counted (6 in the table, plus the first L2a run on the old prompt): 1.77M in, about $1.4 by the CLI's estimate. Opus: about 130 tool calls.

### 7.11 Wave 2, session 2: lot 5 (review record) and lot 1 (triage of a failed run) (2026-12-15)

Brief: `../briefs/brief-t16-distill-wave2.md`, method of §7.6–7.8. Lots 3 and 4 ran at the same time in another session, so this one worked on its own branch, `spike/skill-distill-w2b`, in worktree `../wt-skill-distill-w2b`. Students: GLM-5.3 in the Docker box (`claude-box`, `--bare --max-budget-usd 20`). References: headless Sonnet on the host, with the students' prompt, in a fresh workspace (`checks/ref_sonnet.sh`). `--bare` cannot log in with the account's OAuth (`Not logged in`), so the references ran with `--setting-sources project --strict-mcp-config`, as the earlier references ran without `--bare`. The target is 1.5 × Sonnet's turns, rounded down (§7.6).

**Lot 5, review record** (`docs/reviews/code/<step>.md`). Each instance's base is one commit made from `git archive` of the reference commit, minus the record, plus `review-input.md`: the reviewers' raw output, written as `code-reviewer` and `security-reviewer` return it (`checks/rr-input/`). Check: `checks/rr_checks.sh` with `rr-gold/gold.json`. It requires that only the record is added, the title, base and head, and every finding id with its severity (and `fixed` where the worker fixed it), with no invented id. It also requires the `CODE` line's counts, `[to be validated]` kept, relative links and anchors that resolve, links to the specs and records the input names, and the docs gate, `tools/docs/check.py --only build`. The gate runs **on the host** after the trial, because the box has no network for `uvx mkdocs`. The image is unchanged.

| Instance | Role | Sonnet | Target | GLM, skill | Passes | Turns, median (range) | Tokens in / out (sum) |
|---|---|---|---|---|---|---|---|
| P3-fu116 (`492240d2`, 5 CR minors, 2 fixed) | training | 8 | 12 | v1 | 3/3 | 13 (8–17) | 509k / 19k |
| P3-fu116 | training | 8 | 12 | **v3** | **3/3** | **6** (6–11) | 185k / 16k |
| P3-fu51 (`5c57392f`, 3 CR + 2 SEC, related record, `tests=partial`) | held out | 5 | 7 | v2 | 2/3 | 5 (5–7) | 79k / 8k |
| P3-fu51 | held out | 5 | 7 | **v3** | **3/3** | **5** (5–6) | 72k / 7k |

- **What the skill fixed.**
  - v1 → v2: GLM read `review-input.md` twice. The headings loop also missed specs the input names without `.md` (`ui-spec §4.13`), which sent GLM looking for them, and one trial researched the step in the inbox and journal. v2 prints the input in call 1, finds the named specs by their stem, and forbids background research.
  - v2 → v3: one held-out trial named the owning spec in backticks without a link. The chained check now prints `NOT LINKED` for any spec the input names that the record does not link.
  - v1 also carried examples from the held-out instance (P3-t26, §12); they were replaced before any held-out trial.
- **Gold adjusted once, on the references:** P3-fu51's Sonnet reference wrote `tests=fail`, the `pass|fail` grammar of `review-code` step 7, where the original record has `tests=partial`. It also named inbox #114 without linking it. The gold accepts both test values and does not require the inbox link.
- **Void iteration:** the first v2 run on P3-fu116 lost its egress proxy mid-run (`EAI_AGAIN`): the parallel session took `student-net` down. It is kept as `iters-void-02-egress-down` and not counted.

**Lot 1, triage of a failed run.** The logs come from one read-only ssh session to login1 (Thomas's OK of the day). For 14 runs from rounds 5–7 it copied `head.out`, `head.err`, `head.sh`, `run.json`, the engine logs, the failed Nextflow tasks' `.command.*` files, and `sacct` of the job ids found in the logs. The copy is 340 KB, in `spikes/skill-distill/runs/triage-logs/` (git-ignored). The student gets one run's logs (no repository, no t1-issues) and writes `triage.md`: the class, the cause, one verbatim log line and an issue entry. Check: `checks/tr_checks.sh` with `tr-gold/gold.json` (the class and keywords from the rows of `docs/progress/T1-corpus.md`). It requires the class to equal the gold, the cause to name the gold's rule, task or image, the evidence line to be present verbatim in the logs, and the entry to have Seen and Proposal.

- **Instance set.** Rows 58 and 83 were swapped for spares 60 (site) and 92 (pipeline), because their copied logs do not hold the cause: it was found outside them (the rule's own log, an `XDG_CACHE_HOME` read in the container). Row 45 was dropped (see the questions below).

| Instance (row) | Class | Role | Sonnet | Target | GLM v4 | Turns |
|---|---|---|---|---|---|---|
| 94 molkart, DEEPCELL_MESMER model URL answers 301 | pipeline | training | 4 | 6 | **3/3** | 6 (6–6) |
| 48 dna-seq-gatk, `repo.anaconda.com` unreachable | site | training | 5 | 7 | **3/3** | 6 (6–8) |
| 46 bacass, PROKKA exit 2 | pipeline | held out | 7 | 10 | 1/1 | 10 |
| 60 rna-seq-star-deseq2, `defaults` channel | site | held out | 6 | 9 | 1/1 | 6 |
| 64 kallisto-sleuth, goatools | pipeline | held out | 8 | 12 | 1/1 | 9 |
| 67 rnaseq, pre-pull of the unused parabricks image | Spectio | held out | 5 | 7 | 1/1 | 6 |
| 71 ms-proteomics, no `--cores` on SLURM | Spectio | held out | 4 | 6 | 1/1 | 6 |
| 76 taxprofiler, `mksquashfs` on motus | site (disputed) | held out | 5 | 7 | 0/1 (Spectio) | 7 |
| 92 varlociraptor, `threads: 0` → `--cpus-per-task 0` | pipeline | held out | 6 | 9 | 1/1 | 6 |

Sonnet passes all 9 rows of the set. Final skill `run-triage` v4: training 6/6 under target, held out 6/7, each under its target. Tokens of the v4 trials: 0.57M in, 34k out.

- **What the skill fixed.**
  - v1 → v2: GLM listed `logs/` before the survey, and the survey's `cd logs` persisted, so `triage.md` was written into `logs/`. v2 runs the survey in a subshell and anchors the write at the git root.
  - v2 → v3: on the held-out set, row 67 (pre-pull) was classed site. v3 adds a rule from issue 28. When the pre-pull fails, grep the image in `nextflow.log` and `config.flat`: an image no task of the run uses makes the class **Spectio**, an image a task uses makes it **site**.
  - v3 → v4: the file list moves into the survey, and the skill says there is no network. One v3 trial tried `curl` on the 301 URL; the egress proxy denied it (5 `DENY` lines in the egress log, all to `deepcell-data.s3…amazonaws.com`).
- **The disputed rows.**
  - **Row 76.** v3's rule classes row 76 as Spectio, with a fact the matrix row does not give: `config.flat:103` has `params.run_motus = false`, so the `test` profile never runs motus. Row 76 has the mechanism of row 67 (issue 28: a failed pre-pull of an unused image fails the run), and issue 27's thread failure is only the trigger. The gold keeps the matrix's "site", so whichever way the rule goes, one of 67 and 76 fails.
  - **Row 45.** Sonnet classes row 45 (chipseq, MULTIQC/Kaleido) as site, against the matrix's pipeline. Its evidence: Chromium cannot reach the job's `TMPDIR` `/scratch/jobs/66842930` inside the container (`.command.err:110`), the mechanism of the hic `TMPDIR` fix of row 50. Row 45 was taken out of the set.

**Limits.** Lot 1's held-out runs had one trial each, not three. Two held-out pairs are close to their training runs (60 and 48 are both `repo.anaconda.com`). The class rules were written from this corpus, one site. Lot 5's input is a reconstruction of the reviewers' output, written from the record, not the reviewers' original text (it is not stored). Both lots stay under 11 turns, so the turn cap matters less than the check.

**Volume.**
- Refract: 56 trials, 2.86M tokens in and 0.17M out (all iterations, the void one excluded).
- Sonnet: 12 references, about $1.6.
- Opus: about 90 tool calls.
- login1: one listing and one copy session, read-only.

### 7.12 Overfitting test of `run-triage` v4 and `review-record` v3, on a frozen set (2026-12-15)

Thomas decided on 2026-12-15 to test the two skills of §7.11 on instances they never saw, with and without the skill (measures 1 to 4 of `../briefs/t16-overfit-prompts-2026-12-15.md`). Same method as §7.11: GLM-5.3 in the box (`claude-box`, `--bare --max-budget-usd 20`), Sonnet references on the host, target = 1.5 × Sonnet's turns rounded down, checks `tr_checks.sh` and `rr_checks.sh` (now with `GOLD=<file>` to pick the gold). **No skill was edited during the run** and the set was not tuned on: the gold and the frozen list were committed (`b1d76f6b`, `ba37583d`) before any student trial. One iteration, 3 trials per instance and arm.

**The no-skill arm.** `distill.py trial` always appends the skill pointer to the prompt and copies `skill/` to `.skill/<name>/` in the workspace. Upstream is shared with the other session, so it was not edited: `checks/mk_noskill_distill.py` writes `checks/distill_noskill.py`, a copy with three changes (`HERE` pinned to the upstream folder, `SKILL_POINTER = ""`, no `copytree` of the skill). The no-skill runs (`runs/f-<lot>-<instance>-ns`) were also initialised with a `skill/SKILL.md` that says only "No skill for this task.", but it is never copied. A no-skill workspace holds `logs/` and the git folder only, and its prompt ends with the lot prompt (checked on `f-tr-r8-02-ns`). `checks/batch.sh` takes `DISTILL=` to pick the script; `checks/f_driver.sh` ran every batch in order, one at a time (3 containers at most), with `budget.py status` before each (window 69 to 72 %, never near 89 %).

**Lot 1, the frozen set.**
- **How it was chosen.** One read-only ssh session listed the runs of the day (`checks/tr_list.sh`: runs launched since 07:00 UTC, with their `head.exit`), then one session streamed the logs of the 12 that failed (`checks/tr_copy.sh`: the same files as §7.11, plus the rules' own log files and the SLURM job logs of Snakemake runs, which §7.11 had missed on rows 58 and 83). At 16:25, 17 of the runs launched that day had ended: 12 failed, 5 succeeded; the others were still queued or in their pre-pull. All 12 copies hold their cause.
- **There are no matrix rows for round 8 yet** (`docs/progress/T1-corpus.md` ends with the round 8 plan). Class and cause are therefore my reading of the copied logs, written into `tr-gold/frozen.json` before any reference or trial. Sonnet then triaged 11 of them blind and **passed all 11** with the same class and cause, so none was dropped.
- **Selected: 10 runs** (7 single-module runs, 3 whole pipelines or workflows); the spare (`r8-08` cutadapt, same cause as the modules) was not needed. **Not scored:** `r8-23` (msisensor-pro, Snakemake): `wget: command not found` on the nodes, two owners (nodes lack `wget`, or the rule declares no environment), no gold, no reference.
- **Variety, and where round 8 lacks it.** The 8 module failures (7 of them in the set) have one cause: the launch had `profiles: []` with `software: ["apptainer"]`, so no container ran and the tool was not on the node (`fastqc: command not found`, `Rscript: No such file`, `which: no run_spp.R`; only the message changes). It is the bug fixed by `2e81f7e5`. So: **Spectio**, 2 causes (no profile on a module run, 7 instances; `outdir` not passed to hlatyping, 1 instance); **pipeline**, 2 causes (methyl-seq calls a Snakemake API the installed engine does not have; xengsort's `xengsort_index` asks for 743 MB and is OOM-killed); **site**, 0 (no round-8 failure was a site failure when the logs were copied). Nextflow 8 instances, Snakemake 2. The brief asked for at least 3 causes per class: **not met**, and failures were not injected, as agreed.

| Instance (round-8 name) | Class (gold), cause | Sonnet | Target | With skill: passes | turns, median (range) | Without: passes | turns, median (range) |
|---|---|---|---|---|---|---|---|
| r8-02 fastqc module | Spectio, no profile | 5 | 7 | 3/3 | 7 (7-11) | 3/3 | 14 (10-16) |
| r8-06 trimgalore module | Spectio, no profile | 4 | 6 | 3/3 | 7 (7-9) | 3/3 | 9 (9-15) |
| r8-14 nanoplot module | Spectio, no profile | 6 | 9 | 3/3 | 8 (7-8) | 3/3 | 10 (8-13) |
| r8-22 dupradar module | Spectio, no profile | 5 | 7 | 3/3 | 7 (7-9) | 3/3 | 16 (11-17) |
| r8-24 phantompeakqualtools module | Spectio, no profile | 5 | 7 | 3/3 | **8** (6-8) | 3/3 | 12 (9-15) |
| r8-28 flye module | Spectio, no profile | 5 | 7 | 3/3 | **8** (6-8) | 3/3 | 9 (8-10) |
| r8-30 pdb2pqr module | Spectio, no profile | 6 | 9 | 3/3 | 7 (7-9) | 3/3 | 14 (9-15) |
| r8-03 hlatyping | Spectio, no `--outdir` | 4 | 6 | **2/3** | **7** (7-7) | **0/3** | 17 (14-20) |
| r8-11 methyl-seq (Snakemake) | pipeline, `Resources.from_mapping` | 5 | 7 | 3/3 | 7 (6-7) | 3/3 | 14 (11-19) |
| r8-05 rna-seq-xengsort (Snakemake) | pipeline, 743 MB, OOM | 6 | 9 | 3/3 | 7 (7-7) | 3/3 | 17 (10-18) |
| **Lot 1** | | | | **29/30** | **7** (6-11) | **27/30** | **13.5** (8-20) |

Bold turns are over the target. With the skill, the instance median is within target on 6 of 10 instances (4 miss by one turn: r8-03, r8-06, r8-24, r8-28) and 18 of 30 trials are within their target; without the skill, 2 of 30. Tokens: with the skill 1.46M in / 0.11M out, without 2.39M / 0.14M.

**Lot 5, the frozen set.**
- **How it was chosen.** Five records of `docs/reviews/code/` that no earlier lot used, from the `docs(reviews)` period of 2026-11-10 and 2026-11-11, with different shapes. Each base is `git archive` of the commit that added the record, minus the record, plus `review-input.md` (`checks/rr_mkbase.sh`). **The inputs are my reconstruction from the records** (the reviewers' text is not stored), written in the style of §7.11's, before any reference; gold in `rr-gold/frozen.json`.
- **Dropped: `fu87b`.** Sonnet wrote `security=approve b/M/m=0/0/2`, the gold had 0/1/3 (the round-1 counts, which the input stated). The corpus has no single rule for counts (open minors after fixes in `fu102d2`, round-1 counts in `fu87b`), so that instance was ambiguous; it was dropped, not re-gold-ed.
- **Checker fix before any trial.** On Sonnet's records, `rr_check.py` failed two correct records (`fu104`, `fu121`) because a rounds table row that names an id came before its finding row (`next(...)` took the first row). It now accepts any row that names the id and carries the severity (and "fixed"). The same code scores both arms.
- Check of the four others on Sonnet: all pass, including the docs gate.

| Instance | Shape | Sonnet | Target | With skill: passes | turns, median (range) | Without: passes | turns, median (range) |
|---|---|---|---|---|---|---|---|
| fu102d2 | 2 rounds, blocker + major fixed, both reviewers, tests partial | 8 | 12 | 3/3 | 11 (10-15) | 3/3 | 40 (38-46) |
| fu110a | all minors, both approve, fixed / open / carried | 8 | 12 | 3/3 | 7 (6-7) | 3/3 | 41 (25-66) |
| fu104 | 2 majors fixed, security skipped | 11 | 16 | **2/3** | 9 (5-11) | **2/3** | 28 (24-41) |
| fu121 | changes then fixed, security approve, assumptions, 2 specs | 8 | 12 | 3/3 | 7 (7-10) | 3/3 | 27 (22-30) |
| **Lot 5** | | | | **11/12** | **8** (5-15) | **11/12** | **34** (22-66) |

Every instance median is within target with the skill (11 of 12 trials within target); no trial without the skill is. Tokens: with the skill 1.00M in / 0.08M out, without 9.75M / 0.26M (the no-skill GLM reads the repository for 30 turns).

**What failed, and why (one trace read each).**
- **r8-03, with skill, t1: class `pipeline`, gold `Spectio`.** The student read `Missing required parameter(s): outdir` and `params.outdir = null` in `config.flat`, found that the `test` profile sets only `input`, and blamed the pipeline: "Spectio's empty params file is only the trigger". Trials t2 and t3 said Spectio. **Without the skill, all 3 trials said `pipeline` with the same argument.** The skill's class rules say nothing on a required parameter that the launch did not pass, so this is a gap of the rules and also a weak gold: the evidence supports both owners (nf-core's `test` profile never sets `outdir`; Spectio's launch passes no params and r94's passed `outdir: results`). Sonnet agreed with the gold, but one reference is not an adjudication. Not tuned.
- **fu104, with skill, t2: `CODE` counts `0/2/2` for the review, gold `0/0/2`.** The student copied the round-1 line ("CHANGES (0 blockers, 2 majors, 2 minors)") instead of the round-2 verdict line of the input ("APPROVE. 0 blockers, 0 majors, 2 minors"). The skill says nothing on which round's counts go in the line when the input has two.
- **fu104, without skill, t1: CR-P3FU104-02 is `resolved by the hand-off`, not `fixed`.** The input says "Fixed. Handed off as FU-P3-104b ..."; the student reworded it. The gold wants the word `fixed` for a finding the input calls fixed, which `review-record`'s rule (status `fixed: <how>`) supplies and the bare task does not.
- All other trials passed, with and without the skill. In the no-skill arm of lot 1, 7 trials used `curl` or `wget` on a URL of the logs; the egress proxy denied them (below).

**Verdicts.**
- **`review-record` v3: holds.** 11/12 passes (92 %), every instance median within target (11, 7, 9, 7 against 12, 12, 16, 12), on four records it never saw and in shapes it was not written on. Without the skill the pass rate is the same, 11/12, but at a median of 34 turns (4 times the skill's) and 9.8 times the input tokens, and no trial reaches its target: the skill buys the budget, not the pass rate. Proposed routing row for `refract-dispatch` §4b (global; not applied):
```
+| code-review record from the reviewers' output | `review-record` | `zai-org/GLM-5.3` | `spectio-student:2.1.346` | `rr_checks.sh` + `rr-gold/` (docs gate on the host after the trial) | 1.5 × Sonnet's turns, else 12 |
```
- **`run-triage` v4: does not hold, on the turn target.** 29/30 passes (the miss is r8-03, above), but the instance median is over the target on 4 of 10 instances, each by one turn, and 12 of 30 trials are over theirs (all trials stay at 11 turns or fewer). The skill's gain over no skill is in turns (7 against 13.5) and tokens (0.61 times), not in passes (29/30 against 27/30, the whole gap being r8-03). The targets of 6 and 7 turns come from Sonnet's 4 and 5 turns on easy module failures; with the skill's fixed plan (survey, read, write, and the skill read) 7 to 8 turns is its floor. No routing row. Thomas may decide that Sonnet + 3 turns is an acceptable target for this lot (it would put all 10 instance medians within it); that is a decision on the target, not a result. No tuning.

**Limits.**
- **Lot 1's set is narrow.** 8 of 10 instances are one Spectio cause on modules (a run with no container), there is no site instance, Snakemake has two. The site rules of the skill (conda channel, `mksquashfs`) and the pre-pull rule of issue 28 were not exercised. The pass rate of the no-skill arm (27/30) says that the module cases are easy without the skill; the skill's value there is the turns.
- **The gold is mine.** No matrix row exists for round 8. A second reader (Sonnet) agreed on all 11, but both of us read the same logs, and r8-03 shows the gold can be disputed.
- **The test is not blind to the skill's author.** The lot-5 inputs are my reconstruction in the style of §7.11's inputs; the four records were chosen by me; the checker of lot 5 was changed once (above) after seeing Sonnet's records and before any trial.
- Three trials per instance, one iteration; a 29/30 or 11/12 pass rate has a wide interval.
- `r8-02`'s no-skill batch was started by hand before the driver, with the same code and command.

**Egress.** `student-net` went down at the end (`net.sh down`, log `runs/egress-20261215-171925.log`). The proxy had been up since 15:29 UTC and served the other session too, so its log is shared: 158 `ALLOW` lines, all `refract.embl.de:443`. The `DENY` lines are 244 + 3 `files.pythonhosted.org`, 51 `pypi.org`, 6 `registry.npmjs.org` and 1 `registry.nextflow.io` (none of these appears in my traces: the other session's Python and Node lots), and 11 `raw.githubusercontent.com` and 1 `github.com` (the no-skill lot-1 trials' `curl` and `wget`, 7 traces). The skill's "no network" line kept the with-skill arm from trying.

**Volume.**
- Refract: 84 trials (42 with the skill, 42 without), 14.59M tokens in and 0.59M out (with the skill 2.46M / 0.19M, without 12.13M / 0.40M).
- Sonnet: 16 references (5 for lot 5, 11 for lot 1), about $2.2.
- Opus: about 120 tool calls.
- login1: one listing and one copy session, read-only (12 runs, 1.3 MB in `runs/triage-logs/`, git-ignored).

### 7.13 Overfitting test, session B: lots 3, 4 and 2 on a frozen set, with and without the skill (2026-12-15)

Thomas decided on 2026-12-15 to apply four measures to the skills of §7.9–7.10: a frozen test set, with variety; a without-skill arm; and three trials per instance in both arms. This is session B: `server-api-slice` v8 (lot 3), `corpus-compat-row` v4 (lot 4) and `web-state-fix` v4 (lot 2). The skills were not edited. Lots 1 and 5 are §7.12, written by session A on its own branch. Everything below is computed from the run files by `spikes/skill-distill/wave2b/final.py` (output kept in `wave2b/results.txt`).

**Step 0.** `spike/skill-distill-w2b` was merged into this branch (`b6b2cd50`): §7.9, §7.10, §7.11 stay in that order, and `sandbox/net.sh` is the `-w2b` version, which keeps a running proxy on `up` and does nothing on `down` while a container is on the network. Docs gate: 0 failures.

**The frozen set** was written down and committed (`8b6442b7`) before any student trial, and never tuned on. I chose it by reading the git history of `main` (the commits of 2026-11-25 to 2026-12-15) for commits that did the work with a test, in size from +13 to +69 lines, and not the ones of §7.9–7.10. Reference = that commit, start = its parent as a one-commit `git archive` (so `git show` reveals nothing). The hidden tests are the reference's test files. The checks are the existing ones (`c_checks.sh`, `l4_check.py`, `w_checks.sh`), with one `.env` per instance; each passed on its reference workspace and failed on its untouched start (3 FAIL for lots 2 and 3: no source change, no test written, hidden tests red; 1 FAIL for lot 4: no `compat_row.json`). The prompts keep the form of the earlier ones: the contract stated, the parts to read named, "add one test", the commands to run. They state what the fix must do, never how.

| Id | Reference (start) | Kind |
|---|---|---|
| L3c | `2e81f7e5` (`8118442a`), runner `headscript.py` | a Nextflow launch with no profile enables the environment's software |
| L3d | `8d00b50e` (`4b8480f7`), runner `headscript.py` | a Snakemake workdir's `resources/` files are linked into a real `resources/` |
| L3e | `eaf3bed5` (`14fac4bd`), server `mounts.py` | the root `/` is never an unmounted path |
| L4c | nf-core/methylseq 4.2.0 | Nextflow, green (1 run) |
| L4d | nf-core/molkart 1.2.0 | Nextflow, failed (1 run, class pipeline) |
| L4e | snakemake-workflows/dna-seq-varlociraptor v6.11.3 | Snakemake, failed (4 runs: pipeline, site, site, pipeline) |
| L2c | `310f4114` (`7d23fdfd`), web | null state: a central catalog answers `file: null` |
| L2d | `4d7fcfa5` (`699d9371`), web | error with Retry: a `RouteError` panel, and a null row in the runs list |
| L2e | `9f11c6d9` (`a117fab7`), web | focus: Environments heading and opener, a Launch field link, a label |

Variety: lot 3 has two modules (`headscript.py`, `mounts.py` in the server package); lot 4 has a green and two failed pipelines, in both engines (the pipelines are cloned at the pin, shallow, one commit); lot 2 has a null state, an error with Retry and a focus fix. **Sonnet references** (`checks/ref_sonnet.sh`'s driver, 3 runs each, no skill, a fresh clone): 27 of 27 pass their checks, so no instance was dropped.

**The without-skill arm.** `distill.py trial` always copies the run's `skill/` to `<workspace>/.skill/<name>/` and appends the pointer (`SKILL_POINTER`: "A skill for this task is at `.skill/<name>/SKILL.md` … Read all of it before you start, and follow it") to the prompt; there is no flag to turn that off, and I did not edit the upstream script. So the without-skill run is a separate `init` (`wave2b/init.sh <instance> no`) whose `skill/SKILL.md` says only "No skill for this task." and whose name is `no-skill` (the path then says nothing about the task). Same prompt, same image, same check. Both arms spend one turn on that read (26 of 27 trials with the skill, 27 of 27 without), so their turn counts compare as they stand.

**Targets** are 1.5 × Sonnet's median turns, rounded down. For L2d the Sonnet sessions were resumed after a background task, so each ends several `result` events; `num_turns` of each counts its own segment. The reference driver printed the last segment only (5, 8, 3); the turns of a run are the sum over its segments (22, 27, 20, which match its 20, 25, 18 tool calls), and the table uses that.

| Lot | Instance | Sonnet turns | Target | With skill: passes, turns | Without skill: passes, turns |
|---|---|---|---|---|---|
| 3 | L3c | 7 (6–7) | 10 | 3/3, **8** (7–11) | 3/3, 11 (11–14) |
| 3 | L3d | 13 (9–19) | 19 | 3/3, **14** (12–17) | 3/3, 21 (20–28) |
| 3 | L3e | 7 (7–8) | 10 | 3/3, **8** (8–10) | 3/3, 10 (10–12) |
| 3 | all | | | **9/9**, median 10 (7–17), 8 of 9 trials at or under their target | 9/9, median 12 (10–28), 2 of 9 |
| 4 | L4c | 5 (3–5) | 7 | 3/3, **4** (4–6) | 3/3, 11 (9–13) |
| 4 | L4d | 4 (3–4) | 6 | 3/3, **5** (4–5) | 3/3, 11 (8–11) |
| 4 | L4e | 4 (4–4) | 6 | 3/3, **4** (4–5) | 3/3, 11 (8–14) |
| 4 | all | | | **9/9**, median 4 (4–6), 9 of 9 at or under | 9/9, median 11 (8–14), 0 of 9 |
| 2 | L2c | 5 (5–5) | 7 | 3/3, **12** (11–13) | 3/3, 27 (24–35) |
| 2 | L2d | 22 (20–27) | 33 | 3/3, **16** (14–19) | 0/3 ended in 25 min (2 of 3 workspaces green when stopped), 92–117 calls |
| 2 | L2e | 16 (16–17) | 24 | 3/3, **21** (20–23) | 1/3 (58 turns); 2 fail the allow-list, 50 and 78 turns |
| 2 | all | | | **9/9**, median 16 (11–23), 6 of 9 at or under | 4/9 ended and green, median 58 (24–117), 0 of 9 |

Turns are `num_turns` of the trial (tool calls + 1); a trial that was stopped at its 25-minute limit has no `result`, and its figure is its tool calls + 1 (a floor). The lot rows pool the instances, whose targets differ; read the instance rows.

**What failed and why** (one trace read for each; no tuning).
1. **L2c with the skill, over its target in 3 of 3 trials (11–13 against 7).** t1 read in 6 calls before its first edit: the skill's map-then-cut calls (2 and 3), then three more reads (`CatalogList.tsx` and `CatalogPicker.tsx` by range, a `grep -rn` of every `.file.` use, a second `grep` over the whole `web/src`), against the skill's limit of 3 reads. It then wrote the tests, ran them, edited five files in one call, ran `tsc`, and ended: 12 turns for a 5-file change. Sonnet did the same in 4 calls. The check passed in every trial; the cost is reads.
2. **L3c with the skill, one trial at 11 (target 10).** t2 spent two calls finding the `home` fixture (`grep -A6 'def home'`, then a `grep -rn` of `conftest.py`) and one on `ruff format`. The skill has no rule for fixtures a test needs; the prompt named `make_spec`, not `home`.
3. **L2d and L2e without the skill, stopped at the limit or failed the allow-list.** L2d, 3 of 3 trials were still running at 25 minutes after 91 to 116 tool calls: t1 read in 34 calls before its first edit, wrote a probe test, then ran `npx vitest run` over the whole suite again and again, chasing tests that fail under load for reasons that are not the change. t2 left a debug test (`src/debugtmp/debug.test.tsx`) and 122 added lines (max 110). L2e, t2 and t3 passed their own tests, the hidden tests and `tsc`, but added a global `Element.prototype.scrollIntoView` stub to the shared `web/src/test-setup.ts`, a file the prompt does not name and the check does not allow. t3 also hit the 25-minute alarm after 78 turns. With the skill, the same check passed 3 of 3.
4. **The other without-skill arms over their targets** (L3c, L3d, all of lot 4, L2c): reading. L3d t1 read in 13 calls before its first edit; L4c t1 ran three `grep` variants for the process count and two `git status` after writing the file. They pass their checks.

**Verdicts.**
- **`server-api-slice` v8: holds.** 9 of 9 pass; the medians (8, 14, 8) are under their targets (10, 19, 10), and so are 8 of 9 trials. Without the skill: 9 of 9 pass too, medians 11, 21, 10, over their targets on two instances. The skill saves 2 to 7 turns a trial (the ranges separate on L3d, touch on L3c and L3e). It holds on `headscript.py` and on a server module, `mounts.py`, neither of which it was tuned on (L3c is the closest to a training instance: it edits `nextflow_config`, the function of L3a). The §7.9 row stands as proposed (`spikes/skill-distill/routing-diff-wave2-s1.diff`); the evidence to add to its turn-cap cell is "overfitting test: caps 10, 19, 10 on three unseen fixes, 8 of 9 trials under".
- **`corpus-compat-row` v4: holds.** 9 of 9 pass on three unseen pipelines (Nextflow green, Nextflow failed, Snakemake failed with four runs) in 4 (4–6) turns against caps of 7, 6, 6; without the skill 9 of 9 pass in 11 (8–14), 0 of 9 under cap. The §7.9 row (cap 6) stands: the highest trial, 6 on L4c, is at it.
- **`web-state-fix` v4: does not hold on the frozen set.** 9 of 9 pass, and the skill is far better than none (no skill: 4 of 9 ended and green, 3 trials ran out of time, 2 broke the allow-list; 24 to 117 turns). But L2c is over its target in 3 of 3 trials (12 against 7), so the rule "under target on the frozen set" is not met: 6 of 9 trials under (L2d 16 against 33, L2e 21 against 24). The cause is the reading before the first edit (failure 1); the target for L2c is also tight, because Sonnet needs 4 calls and the cap rounds down to 7. No routing row is proposed, and the skill is not edited. If Thomas wants a row anyway, a floor of 14 on the cap (1.5 × Sonnet's turns, at least 14) is met by all 9 trials; it was chosen after seeing them, so it is no evidence.

**Limits.**
- 3 instances a lot, 3 trials each, one engine version of GLM-5.3; the instances are small (13 to 69 added lines). I chose them by reading the history, and the prompts follow the earlier ones, so the contracts the skills' authors saw before are the contracts here; the instances themselves were never seen.
- The L2e check's allow-list regex is `^web/src/[A-Za-z/]+(\.test)?\.tsx?$`, copied from L2a and L2b: it rejects any file name with a hyphen, so `test-setup.ts` fails it. The file is a real shared file and editing it is a side effect the check meant to refuse, but I did not choose that on purpose. The check was frozen and is not changed: it costs the without-skill arm two trials of L2e.
- **A first batch of L2e without skill was cut** at 18:16:29: the three trials ended together with exit 143 (SIGTERM), 13 minutes in, with no cause I can find (session A was running in the same box; not a limit of mine). It is kept as `runs/l2e-no-cut` and not counted; the batch was run again in full (the figures above).
- **Box race.** At 17:19 session A ran `net.sh down` in the gap between two of my batches (the check phase, when none of my containers was on the network, which the shared-safe `down` allows). My next two batches (L2d, both arms) found `student-net` down and stopped at once, with no trial started. `drive.sh` now runs `net.sh up` before every batch, and the two batches were run again. Nothing was lost; the log of that proxy was written to session A's worktree (a copy is `runs/egress-20261215-171925-from-A.log`).
- Wall time depends on the load: three containers of mine and the lots of session A shared the machine, and a whole-suite `vitest` run is slow then. The without-skill L2d and L2e trials lost much of their time there; count the calls, not the minutes.
- The budget guard read `usage.json`, whose `five_hour` was `null` just after the window reset (17:00) and failed once; it fell back to `budget.py status` (the week: 69 to 73 %). No batch was stopped for the budget.
- Tokens of the 6 trials that were stopped (L2d without skill, the cut L2e batch) are not recorded: GLM's stream has no usage on assistant messages, only on `result`.
- **The committed `.claude/skills/web-state-fix/SKILL.md` is an older version** (7,950 bytes) than the tested v4 (`spikes/skill-distill/skills/web-state-fix/SKILL.md`, 8,742 bytes, byte-equal to the skill of the L2b run). Both are in commit `0ca000f2`. The trials used the spike copy.

**Egress.** Three logs cover the trials. `runs/egress-20261215-171925-from-A.log` (proxy up 15:29 to 16:19 UTC, shared with session A): ALLOW only `refract.embl.de:443`; DENY `files.pythonhosted.org`, `pypi.org` (about 310 lines), `registry.npmjs.org` (6), `raw.githubusercontent.com` (2), `github.com` (1). None of my student traces runs `pip`, `uv`, `npm install`, `curl` or `git clone`, so the PyPI and GitHub denials are session A's. `runs/egress-20261215-182535.log` (my batches of L2d and L2e, 16:21 to 17:12 UTC): ALLOW only `refract.embl.de:443` (58), DENY `registry.npmjs.org:443` (17), the students' `npx`. `runs/egress-20261215-185850.log` (the second run of L2e without skill, a new proxy): ALLOW only `refract.embl.de:443` (118), DENY `registry.npmjs.org:443` (14). The last `net.sh down`, at 18:58, left the box down: no student container, no `student-net`.

**Volume.**
- Refract: 57 student trials (27 with the skill, 30 without, with the 3 cut ones). The 51 trials that have a `result` used 18.3M tokens in and 0.44M out; the 6 stopped ones are not counted.
- Sonnet: 27 references, 7.2M in and 0.09M out, $3.20 by the CLI's estimate.
- Opus: about 160 tool calls.
- No login1, no ssh, no gh; the three pipelines were cloned at their pins with `git clone` over https.

### 7.14 Closing: routing applied, two gold classes settled, a lease for the shared box (2026-12-15)

**Decisions** (Thomas, 2026-12-15: "follow the recommendations"; applied unattended):

- **Routing.** `refract-dispatch` §4b (a global file) routes six lot types to the box. The new ones are `corpus-compat-row`, `review-record` and `run-triage`, and `server-api-slice` now also covers a runner fix. `run-triage`'s cap is Sonnet's turns + 3, because 1.5 × Sonnet leaves one or two turns on 4–8-turn tasks (§7.12). `web-state-fix` is not routed (§7.13). Its installed copy is now the tested v4.
- **Gold classes** (`checks/tr-gold/gold.json`):
  - Row 76 is **Spectio**: issue 28, triggered by site (issue 27). The pre-pull failed the run on motus, which the `test` profile never runs (`config.flat:103`, `run_motus = false`).
  - Row 45 is **Spectio**: issue 20, fixed in round 6. Chromium in the MultiQC container cannot reach the job's `TMPDIR` `/scratch/jobs/<id>` (`.command.err:110`), the mechanism of row 50.
  - r8-03 keeps the gold of §7.12.
  - Re-scored on the existing traces, with no new run: `run-triage` v3 and v4 pass row 76 (4 of 4 trials), while Sonnet misses it, and Sonnet also misses row 45. By the method's rule, both rows stay out of the measured sets: no reference agrees with the gold.
  - The T1-corpus matrix still says site (row 76) and pipeline (row 45). The corpus track owns that page.
- **The shared box.** `sandbox/net.sh up <name>` records a lease, and `down <name>` drops it. The box comes down only when no other lease younger than 12 h is left and no container is on the network. This closes the gap between two batches of another session (§7.13). It was tested on a separate network: kept for a remaining lease, down at the last one, and the container check still holds. §4b now passes the lease name.
- **Inbox.** This branch's T16 entry is renumbered #165 → #185 at the merge with `autopilot/integration`, which keeps #165–167 for `docs/corpus-r7`.

**Left open.**
- `run-triage` on site failures: round 8 had none.
- `web-state-fix` v5 and a frozen test of `progress-section`: one session each, with briefs in `../briefs/`.
- The rate of real dispatched lots over the coming weeks, which is the test that counts.
