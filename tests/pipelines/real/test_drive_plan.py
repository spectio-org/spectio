"""Tests for rounds/drive_plan.py: every row of the r20, r21 and r22 plans maps to a body
POST /runs accepts (the server's own LaunchIn), each launch key of the plans to its API field,
and an unknown key or args flag stops the driver before any launch.

  uv run -q --locked pytest -q tests/pipelines/real/test_drive_plan.py
"""

from __future__ import annotations

import builtins
import json
import sys
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE / "rounds"), str(HERE)]
import drive_plan as d  # noqa: E402
import via_spectio as vs  # noqa: E402
from spectio_server.api.runs_write import LaunchIn  # noqa: E402

PLANS = {name: HERE / name / "plan.yaml" for name in ("r20", "r21", "r22")}
COUNTS = {"r20": 11, "r21": 19, "r22": 45}


def smk(**over) -> dict:
    row = {"n": 1, "wave": 22, "kind": "pipeline", "engine": "snakemake",
           "location": "owner/repo", "version": "v1.0.0", "software": "conda",
           "directory": "", "args": "--sdm conda --cores 2"}
    row.update(over)
    return row


def nf(**over) -> dict:
    row = {"n": 1, "wave": 21, "kind": "pipeline", "engine": "nextflow",
           "location": "nf-core/repo", "version": "1.0.0", "software": "apptainer",
           "test_profile": "test,apptainer", "args": ""}
    row.update(over)
    return row


# --- the three plans end to end ---------------------------------------------------------


@pytest.mark.parametrize("name", sorted(PLANS))
def test_every_plan_row_maps_to_a_body_launchin_accepts(name):
    rows = d.load_plan(str(PLANS[name]))
    assert len(rows) == COUNTS[name]
    assert d.problems(rows) == []
    refused = []
    for row in rows:
        body = d.body_of(row)
        try:
            LaunchIn.model_validate(body)
        except ValidationError as exc:
            fields = "; ".join(
                f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()
            )
            refused.append(f"{name} n={row['n']} {row['location']}: {fields}")
    assert not refused, "the model refuses plan rows (the plans are not edited):\n" + "\n".join(refused)


def test_dry_run_prints_one_json_line_per_row(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["drive_plan.py", "--plan", str(PLANS["r22"]), "--dry-run"])
    assert d.main() == 0
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == COUNTS["r22"]
    for line in lines:
        assert set(json.loads(line)) == {"n", "location", "body", "prepare"}


def test_load_plan_accepts_json_and_yaml(tmp_path):
    rows = d.load_plan(str(PLANS["r20"]))
    path = tmp_path / "plan.json"
    path.write_text(json.dumps({"plan": rows}))
    assert d.load_plan(str(path)) == rows


def test_yaml_missing_error_names_the_uv_command(tmp_path, monkeypatch):
    plan = tmp_path / "plan.yaml"
    plan.write_text("plan: []\n")
    real_import = builtins.__import__

    def no_yaml(name, *args, **kwargs):
        if name == "yaml":
            raise ImportError("No module named 'yaml'")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", no_yaml)
    with pytest.raises(SystemExit) as exc:
        d.load_plan(str(plan))
    assert "uv run --no-project --with pyyaml" in str(exc.value)


# --- one test per mapped key ------------------------------------------------------------


def test_test_profile_becomes_profiles():
    assert d.body_of(nf(test_profile="test,apptainer"))["profiles"] == ["test", "apptainer"]


def test_nextflow_params_pass_through():
    body = d.body_of(nf(params={"samplesheet": "$CHECKOUT/tests/test.csv"}))
    assert body["params"]["samplesheet"] == "$CHECKOUT/tests/test.csv"


def test_nextflow_config_becomes_config_file(tmp_path):
    e = nf(n=287, wave=21, config="apptainer.pullTimeout = '2h'\n")
    body = d.body_of(e, config_dir=str(tmp_path))
    path = Path(body["config_file"])
    assert path == tmp_path / "r21-287.config"
    assert path.is_absolute()
    d.write_config(e, str(tmp_path))
    assert path.read_text() == e["config"]


def test_snakemake_config_becomes_params():
    body = d.body_of(smk(config={"tmp_dir": "none", "chunks": -1}, params={"chunks": 4}))
    assert body["params"] == {"tmp_dir": "none", "chunks": 4}


def test_env_nxf_syntax_parser_becomes_workflow_field():
    assert d.body_of(nf(env={"NXF_SYNTAX_PARSER": "v1"}))["workflow"]["nxf_syntax_parser"] == "v1"
    assert "nxf_syntax_parser" not in d.body_of(nf())["workflow"]


def test_process_overrides_pass_through():
    overrides = {"BWAMEM1_INDEX": {"mem_mib": 4096}}
    assert d.body_of(nf(process_overrides=overrides))["process_overrides"] == overrides


def test_set_resources_pass_through():
    resources = {"star_index": {"mem_mib": 16000, "time_min": 240}}
    assert d.body_of(smk(set_resources=resources))["set_resources"] == resources


def test_engine_packages_pass_through():
    body = d.body_of(smk(engine_packages=["hybracter==0.14.1"]))
    assert body["engine_packages"] == ["hybracter==0.14.1"]


def test_engine_version_pass_through():
    assert d.body_of(smk(engine_version="9.16.1"))["engine_version"] == "9.16.1"
    assert d.body_of(nf(engine_version="26.04.9"))["engine_version"] == "26.04.9"
    assert "engine_version" not in d.body_of(smk())


def test_environment_becomes_execution_profile():
    assert d.body_of(smk(environment="slurm-conda"))["execution_profile"] == "slurm-conda"
    assert d.body_of(smk())["execution_profile"] == "ds-conda-el10"


def test_default_mem_mib_becomes_default_resources():
    assert d.body_of(smk(default_mem_mib=8192))["default_resources"] == {"mem_mib": 8192}
    assert "default_resources" not in d.body_of(smk())
    assert d.body_of(smk(), mem_mib=4096)["default_resources"] == {"mem_mib": 4096}
    assert d.body_of(smk(default_mem_mib=8192), mem_mib=4096)["default_resources"] == {
        "mem_mib": 8192
    }


def test_args_default_resources_mem_mb_becomes_default_resources():
    e = smk(args="--sdm conda --default-resources mem_mb=1000")
    assert d.problems([e]) == []
    assert d.body_of(e, mem_mib=4096)["default_resources"] == {"mem_mib": 1000}


def test_snakefile_flag_becomes_main_script():
    e = smk(args="--snakefile workflow/Snakefile --sdm conda --cores 2")
    assert d.body_of(e)["workflow"]["main_script"] == "workflow/Snakefile"


def test_configfile_flag_becomes_params_file():
    e = smk(args="--configfile .test/config/config.yml --sdm conda --cores 2")
    assert d.body_of(e)["workflow"]["params_file"] == ".test/config/config.yml"


def test_workflow_profile_flag_becomes_workflow_profile():
    e = smk(args="--workflow-profile .test/profile --sdm conda --cores 2")
    assert d.body_of(e)["workflow"]["workflow_profile"] == ".test/profile"


def test_directory_key_and_flag_become_workdir():
    assert d.body_of(smk(directory="tests"))["workflow"]["workdir"] == "tests"
    assert "workdir" not in d.body_of(smk(directory="."))["workflow"]
    assert "workdir" not in d.body_of(smk(directory=""))["workflow"]
    e = smk(directory=".", args="--directory .test --sdm conda --cores 2")
    assert d.body_of(e)["workflow"]["workdir"] == ".test"


def test_name_carries_wave_n_and_location():
    assert d.body_of(nf(n=287, wave=21, location="nf-core/bacmodel"))["name"] == "r21-287-bacmodel"
    assert d.body_of(smk(n=5, wave=22, location="o/rna-seq-xengsort"))["name"] != d.body_of(
        smk(n=5, wave=22, location="o/dna-seq-mtb")
    )["name"]


def test_data_and_checkout_substitute_every_string():
    e = smk(location="nf-core/bacmodel", directory="$DATA/work",
            args="--configfile $DATA/cfg.yaml --sdm conda",
            config={"path": "$CHECKOUT/ref.fa", "n": 2})
    out = d.sub(e, e, "/lot/data", "/lot/checkouts")
    assert out["directory"] == "/lot/data/work"
    assert out["args"] == "--configfile /lot/data/cfg.yaml --sdm conda"
    assert out["config"] == {"path": "/lot/checkouts/nf-core/bacmodel/ref.fa", "n": 2}
    assert d.sub(e, e, None, None)["config"] == {"path": "$CHECKOUT/ref.fa", "n": 2}


def test_driver_timeout_s_and_second_try():
    assert d.row_timeout(smk(), 5.0) == 5.0 * 3600
    assert d.row_timeout(smk(driver_timeout_s=28800), 5.0) == 28800
    plan = [smk(n=1, config={"a": 1}),
            smk(n=2, config={"a": 1}, second_try={"config": {"a": 2}, "engine_version": "9.16.1"})]
    merged = d.rows_of(plan, set(), set(), True, None, None)
    assert [e["n"] for e in merged] == [2]
    assert merged[0]["config"] == {"a": 2}
    assert merged[0]["engine_version"] == "9.16.1"
    assert [e["n"] for e in d.rows_of(plan, set(), set(), False, None, None)] == [1, 2]
    assert [e["n"] for e in d.rows_of(plan, {1}, set(), False, None, None)] == [1]
    assert [e["n"] for e in d.rows_of(plan, set(), {2}, False, None, None)] == [1]


# --- a key or flag the driver cannot map stops it before any launch ---------------------


def test_unknown_key_stops_before_any_launch():
    errs = d.problems([smk(n=7, location="o/repo", bogus=1)])
    assert errs and "bogus" in errs[0] and "n=7" in errs[0]


def test_unknown_args_flag_stops_before_any_launch():
    errs = d.problems([smk(n=8, location="o/repo", args="--sdm conda --bogus 1 --cores 2")])
    assert errs and "--bogus" in errs[0] and "n=8" in errs[0]


def test_unmappable_flag_or_value_stops():
    assert d.problems([smk(args="--sdm conda --default-resources disk_mb=500")])
    assert d.problems([nf(env={"NXF_SYNTAX_PARSER": "v1", "OTHER": "x"})])
    assert d.problems([smk(config="full text, not a mapping")])
    assert d.problems([nf(config={"not": "text"})])
    assert d.problems([smk(kind="rule")])
    assert d.problems([nf(kind="module", test_profile="test")])


def test_sdm_must_agree_with_the_rows_software():
    errs = d.problems([smk(n=9, location="o/repo", software="conda",
                           args="--sdm apptainer --cores 2")])
    assert errs and "--sdm apptainer" in errs[0] and "software" in errs[0]


def test_dropped_flags_and_needs_cores_do_not_stop():
    e = smk(args="--sdm conda --cores 2 --retries 2 --keep-going --notemp --all-temp "
                  "--max-threads 1", needs_cores=16)
    assert d.problems([e]) == []
    body = d.body_of(e)
    assert "needs_cores" not in body
    assert "cores" not in json.dumps(body) and "retries" not in json.dumps(body)


def test_cli_stops_before_anything_is_printed(tmp_path, capsys, monkeypatch):
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps({"plan": [
        smk(n=4, location="o/repo", bogus=1, args="--bogus 1"),
    ]}))
    monkeypatch.setattr(sys, "argv", ["drive_plan.py", "--plan", str(plan), "--dry-run"])
    with pytest.raises(SystemExit) as exc:
        d.main()
    assert "n=4" in str(exc.value) and "bogus" in str(exc.value) and "--bogus" in str(exc.value)
    assert capsys.readouterr().out == ""


def test_nextflow_keeps_round_19_defaults_and_row_params_win():
    row = {"n": 1, "wave": 1, "engine": "nextflow", "location": "a/b", "version": "1", "software": "apptainer"}
    params = d.body_of({**row, "params": {"outdir": "mine"}})["params"]
    assert params == {"outdir": "mine", "custom_config_base": str(d.CONFIG_BASE)}
    assert d.body_of(row)["params"]["outdir"] == "results"


def test_execution_profile_follows_software_unless_the_row_names_one():
    row = {"n": 1, "wave": 1, "engine": "snakemake", "location": "a/b", "version": "1", "software": "conda"}
    assert d.body_of(row)["execution_profile"] == "ds-conda-el10"
    assert d.body_of({**row, "environment": "slurm-conda"})["execution_profile"] == "slurm-conda"


def test_nextflow_module_row_runs_the_registry_module():
    row = {"n": 3, "wave": 25, "kind": "module", "engine": "nextflow", "software": "apptainer",
           "location": "nf-core/samtools/sort", "version": "0.0.0-abc1234",
           "params": {"meta": {"id": "test"}, "bam": "https://example.org/a.bam"}}
    assert d.problems([row]) == []
    body = d.body_of(row)
    LaunchIn.model_validate(body)
    assert body["workflow"] == {"location": "nf-core/samtools/sort", "engine": "nextflow"}
    assert body["target"] == {"kind": "module", "version": "0.0.0-abc1234"}
    assert body["params"] == row["params"]  # no outdir, no custom_config_base
    assert body["name"] == "r25-03-samtools-sort"


def test_snakemake_module_row_runs_the_wrapper_test():
    row = smk(kind="module", location="snakemake/snakemake-wrappers", version="v9.20.1",
              directory="bio/samtools/sort/test", targets=["mapped/a.sorted.bam"],
              args="--snakefile bio/samtools/sort/test/Snakefile")
    assert d.problems([row]) == []
    body = d.body_of(row)
    LaunchIn.model_validate(body)
    wf = body["workflow"]
    assert wf["main_script"] == "bio/samtools/sort/test/Snakefile"
    assert wf["workdir"] == "bio/samtools/sort/test"
    assert wf["targets"] == ["mapped/a.sorted.bam"]
    assert body["name"] == "r22-01-samtools-sort"
    assert d.module_of(row) == "bio/samtools/sort"


# --- the live runs of the server, whoever launched them ----------------------------------


class FakeApi:
    """The server's answers, one (status, doc) per call, in order; a call with no answer left
    raises ApiError, as the real Api does when the transport fails."""

    def __init__(self, answers):
        self.answers = list(answers)
        self.paths = []

    def call(self, method, path, body=None, headers=None, timeout=30.0):
        self.paths.append(path)
        if not self.answers:
            raise vs.ApiError(f"{method} {path}: the server does not answer")
        status, doc = self.answers.pop(0)
        return status, doc, {}


def test_runs_of_another_driver_on_the_server_count():
    api = FakeApi([
        (200, {"items": [{"id": "r1", "state": "running"},
                         {"id": "r2", "state": "preparing"}], "next": "cur+1="}),
        (200, {"items": [{"id": "r3", "state": "queued"}], "next": None}),
    ])
    assert d.server_live(api) == 3  # both pages count, whoever launched the runs
    assert api.paths[0] == f"{vs.PROBLEMS}/runs?limit=200&state={','.join(d.LIVE_STATES)}"
    assert "cursor=cur%2B1%3D" in api.paths[1]  # the opaque cursor is URL-encoded


def test_a_row_with_no_run_id_yet_counts_toward_the_limit():
    page = (200, {"items": [{"id": "r1", "state": "running"}] * 4, "next": None})
    api = FakeApi([page, page])
    assert d.may_start(api, 0, 1, 6) is True  # 4 on the server, 1 other head, none taken
    assert d.may_start(api, 1, 1, 6) is False  # + this driver's row with no run id yet


def test_a_failed_read_raises_and_never_counts_as_zero():
    gone = FakeApi([])  # the transport fails before the first page
    with pytest.raises(vs.ApiError):
        d.server_live(gone)
    with pytest.raises(vs.ApiError):
        d.may_start(gone, 0, 0, 6)
    for status, doc in [
        (500, {"detail": "the store is closed"}),
        (200, {"next": None}),  # no items at all
        (200, {"items": {"id": "r1"}, "next": None}),  # items is not a list
        (200, {"items": [{"id": "r1"}], "next": None}),  # a run of the list without a state
    ]:
        with pytest.raises(vs.ApiError):
            d.server_live(FakeApi([(status, doc)]))


def test_run_row_stops_counting_the_row_once_the_launch_is_answered(monkeypatch, tmp_path):
    at_follow = []

    def fake_follow(api, run_id, name, timeout, poll):
        at_follow.append(set(taken))
        return {"state": "succeeded"}, "succeeded"

    monkeypatch.setattr(vs, "follow", fake_follow)
    a = SimpleNamespace(default_mem_mib=0, config_dir=None)  # the two keys run_row reads
    e = smk()
    taken = {id(e)}
    api = FakeApi([(201, {"id": "run-1"})])
    d.run_row(api, e, 60.0, tmp_path / "a.jsonl", threading.Lock(), a, taken,
              threading.Lock())
    assert id(e) not in taken  # the server's own count has the run from its run id on
    assert id(e) not in at_follow[0]  # and already while it is followed, not only after
    refused = smk(n=2)
    taken = {id(refused)}
    api = FakeApi([(422, {"detail": "no"})])
    d.run_row(api, refused, 60.0, tmp_path / "b.jsonl", threading.Lock(), a, taken,
              threading.Lock())
    assert id(refused) not in taken  # a refused launch is live nowhere, the driver's count too
    assert json.loads((tmp_path / "a.jsonl").read_text())["run_id"] == "run-1"
