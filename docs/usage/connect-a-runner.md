---
icon: material/connection
---
# Connect a runner

On a shared (central) Spectio server, your pipelines run through a **runner**: a `spectio` process that you start on your own machine or cluster login node, under your own account. It only makes outgoing connections to the server. Single-user mode needs none of this.

## 1. Install

The runner's machine must run Linux. You need Python 3.11 or newer, Git and tmux, plus the engines your pipelines use (Nextflow with Java, or Snakemake). Have Java and Nextflow on your `PATH` **while installing**: the install builds Spectio's engine plugins with them, and without them `runner connect` warns that runs will fail. Spectio is not on PyPI yet, so install it from Git. If `python3 --version` is older than 3.11, call a newer Python by its full path in the first command. On a slow shared file system the install can take more than 20 minutes:

```sh
python3 -m venv ~/spectio-venv
ref="git+https://github.com/spectio-org/spectio.git@autopilot/integration"
~/spectio-venv/bin/pip install \
  "spectio-sdk @ $ref#subdirectory=packages/spectio-sdk" \
  "spectio @ $ref#subdirectory=packages/spectio"
```

Give both packages in one command: `spectio` depends on `spectio-sdk`. The branch is `autopilot/integration` because `main` does not have `runner connect` yet.

## 2. Connect

1. In the web page, open **Account** (the avatar at the top right), then **Connect a runner** → **Get the command**. The command is shown once. Its token works once and expires after 15 minutes.
2. Start a tmux session, so the runner keeps running after you log out:

    ```sh
    tmux new -s spectio-runner
    source ~/spectio-venv/bin/activate
    ```

3. Paste the command. It has this form:

    ```sh
    SPECTIO_RUNNER_TOKEN=<token> spectio runner connect https://<server>
    ```

    Your shell history may keep the line; the token is useless once used.

4. Look for `connected as runner …`, then detach with `Ctrl-b d`. Come back with `tmux attach -t spectio-runner`.

5. The **Account** page, under **Connect a runner**, then says that the runner on your machine is online, or offline once it stops.

## Later

- **Restart** (after a reboot, or `Ctrl-C`): run `spectio runner connect https://<server>` in tmux again. The credential kept by the first connect is used; no new token is needed.
- **Allowed locations.** The first connect writes `[runner] allowed_locations` to your `spectio.toml` (your home directory, `https://github.com/` and one institute Git server). The runner refuses a launch from anywhere else; edit the list to change it.
- **If the command is refused**, the token was already used or has expired. Reload the Account page and get a new one.

## Known limits

- **Linux only.** On macOS the runner connects, but a launch stays `queued`.
- **Set a time limit for SLURM jobs.** On the built-in `slurm` compute, a launch that sets no time gets a default time of 120 minutes per job, unless the pipeline sets its own ([checked on a cluster](../research/pilot-path-2026-12-25.md#default-time) with a Snakemake pipeline). For longer jobs, set the time on the Launch page, or in a compute of your own. On a compute of your own that sets none, a job gets your site's default, which can be a few minutes: a Snakemake test pipeline failed this way with a 5-minute default and succeeded with 60 minutes ([Snakemake](../research/pilot-path-2026-12-25.md#snakemake)).
- **Snakemake on SLURM** needs `snakemake-executor-plugin-slurm` 2.8.0 or newer beside Snakemake, and `conda` or Apptainer on `PATH` for a pipeline that declares its software.
- **A slow login node makes a slow launch.** On one cluster, `nextflow -version` took about 100 s, and a four-task test pipeline took 14 to well over 15 minutes from launch to end, almost all of it in Nextflow's own start-ups ([measured](../research/pilot-path-2026-12-25.md#git-install)). `runner connect` waits 180 s for an engine to answer; set `SPECTIO_LOGIN_SHELL_TIMEOUT` (in seconds) before it if your site needs more. Moving `NXF_HOME` to the local disk did not help there. `export NXF_OFFLINE=true` in your login profile cut `nextflow config` by about a third ([timings](../research/pilot-path-2026-12-25.md#launch-start-up)), but Nextflow then downloads nothing, so try it only for pipelines that need no plugin download; a whole launch with it was not tried **[to be validated]**.
- Checked once on a cluster (2026-12-26): the Git install above, connect, a Git launch on SLURM that succeeded, and its log on the server's API. It used a local test server, without real SSO or the web page ([Git install](../research/pilot-path-2026-12-25.md#git-install)).
