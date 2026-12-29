"""The parameters a run really used (ui-spec §4.4, api §7 `params_resolved`): the engine's own
config from the spool, or the merge of the config files at an index rebuild."""

from pathlib import Path

import pytest

from spectio.config import Settings
from spectio.runner.rundir import RunManifest, Workflow, make_run_dirs, write_run_manifest
from spectio_server import resolved
from spectio_server.rebuild import rebuild_index
from spectio_server.store.writer import Writer

from .conftest import add_run, client_for
from .test_failure import RUN, detail, event, push

BOOT = "0f9e1b7b-0000-4000-8000-000000000000"
SENT = {"values": {"genome": "hg38", "ref": {"release": 114}}, "origins": {"ref": "launch"}}


def test_the_engine_config_is_served_and_the_launch_params_are_kept(
    settings: Settings, writer: Writer
) -> None:
    launch = add_run(writer, settings, RUN, "r", "running", engine="snakemake")
    client = client_for(settings, writer)

    before = detail(client)
    assert before["params_resolved"] is None
    assert "before Spectio recorded them" in before["params_reason"]

    push(writer, settings, launch, event(1, "snakemake.config", **SENT))

    found = detail(client)
    assert found["params_resolved"] == {"source": "engine", **SENT}
    assert found["params_reason"] is None
    assert found["params"] == {"reads": 4}  # what Relaunch sends again


@pytest.mark.parametrize(
    ("omitted", "said"), [("too_large", "larger than 48 KiB"), ("unreadable", "could not be read")]
)
def test_an_omitted_config_says_why(
    settings: Settings, writer: Writer, omitted: str, said: str
) -> None:
    launch = add_run(writer, settings, RUN, "r", "running", engine="snakemake")
    push(writer, settings, launch, event(1, "snakemake.config", omitted=omitted))

    found = detail(client_for(settings, writer))

    assert found["params_resolved"] is None
    assert said in found["params_reason"]


def test_a_nextflow_run_s_params_are_served_launch_keys_marked(
    settings: Settings, writer: Writer
) -> None:
    launch = add_run(writer, settings, RUN, "r", "running")
    client = client_for(settings, writer)
    assert "or Nextflow stopped" in detail(client)["params_reason"]
    values = {"reads": 4, "genome": "hg38", "hub_token": "planted"}

    push(writer, settings, launch, event(1, "nextflow.params", values=values))

    found = detail(client)
    assert found["params_resolved"] == {
        "source": "engine",
        "values": {"reads": 4, "genome": "hg38", "hub_token": "***"},
        "origins": {"reads": "launch"},
    }
    assert found["params"] == {"reads": 4}  # what Relaunch sends again


def test_nextflow_params_left_out_say_why(settings: Settings, writer: Writer) -> None:
    launch = add_run(writer, settings, RUN, "r", "running")
    push(writer, settings, launch, event(1, "nextflow.params", omitted="unreadable"))

    found = detail(client_for(settings, writer))

    assert found["params_resolved"] is None
    assert found["params_reason"] == "Nextflow's configuration could not be read."


# --- From the files --------------------------------------------------------------------------


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def pipeline(root: Path, snakefile: str = 'include: "rules/common.smk"\n') -> Path:
    write(root / "workflow" / "Snakefile", snakefile)
    write(root / "workflow" / "rules" / "common.smk", 'configfile: "config/config.yaml"\n')
    write(root / "config" / "config.yaml", "genome: hg19\nref: {release: 1, species: human}\n")
    write(root / "test.yaml", "genome: hg38\nsamples: s.tsv\n")
    return root


def given(tmp_path: Path, root: Path) -> list[tuple[Path, Path, str]]:
    write(tmp_path / "own" / "params.json", '{"ref": {"release": 114}}')
    return [
        (root, root / "test.yaml", "config_file"),
        (tmp_path / "own", tmp_path / "own" / "params.json", "launch"),
    ]


def test_merge_in_snakemake_s_order(tmp_path: Path) -> None:
    root = pipeline(tmp_path / "p")

    content = resolved.merge(root, None, None, given(tmp_path, root))

    assert content == {
        "source": "files",
        "values": {
            "genome": "hg38",
            "ref": {"release": 114, "species": "human"},
            "samples": "s.tsv",
        },
        "origins": {"genome": "config_file", "samples": "config_file", "ref": "launch"},
    }


@pytest.mark.parametrize(
    "snakefile",
    [
        "configfile: os.path.join('config', 'config.yaml')\n",
        "if x:\n    configfile: 'config/config.yaml'\n",
        "include: f'{x}.smk'\n",
    ],
)
def test_merge_gives_up_on_what_only_running_tells(tmp_path: Path, snakefile: str) -> None:
    root = pipeline(tmp_path / "p", snakefile)

    with pytest.raises(resolved.NotKnown):
        resolved.merge(root, None, None, given(tmp_path, root))


@pytest.mark.parametrize(
    "text", ["a: &a [1]\nb: *a\n", "- a list\n", "!!python/object/apply:os.system [id]\n"]
)
def test_merge_refuses_unsafe_yaml(tmp_path: Path, text: str) -> None:
    root = pipeline(tmp_path / "p")
    files = given(tmp_path, root)
    write(root / "test.yaml", text)

    with pytest.raises(resolved.NotKnown):
        resolved.merge(root, None, None, files)


def test_an_index_rebuild_fills_from_the_files_and_marks_it(
    settings: Settings, writer: Writer
) -> None:
    root = pipeline(settings.runs_root.parent / "pipe")
    paths = make_run_dirs(settings.runs_root, RUN)
    manifest = RunManifest(
        run_id=RUN,
        name="old",
        workflow=Workflow(location=str(root), engine="snakemake", params_file="test.yaml"),
        params={"ref": {"release": 114}},
        profiles=[],
        created_at="2026-12-01T00:00:00Z",
    )
    write_run_manifest(paths.run_dir, manifest)
    own = paths.launch_dir / ".spectio"
    for name, text in (
        ("params.json", '{"ref": {"release": 114}}'),
        ("head.pid", f"7 7 7 {BOOT} h\n"),
    ):
        (own / name).write_text(text)
        (own / name).chmod(0o600)

    assert rebuild_index(writer, settings.runs_root).added == 1

    found = writer.submit(lambda conn: resolved.latest(conn, RUN)).result()
    assert found is not None
    assert found["source"] == "files"
    assert found["values"]["ref"] == {"release": 114, "species": "human"}


def test_the_read_masks_again(settings: Settings, writer: Writer) -> None:
    launch = add_run(writer, settings, RUN, "r", "running", engine="snakemake")
    values = {"api_key": "k", "nested": {"authToken": "t"}, "max_tokens": 3}
    push(writer, settings, launch, event(1, "snakemake.config", values=values))

    found = detail(client_for(settings, writer))["params_resolved"]["values"]

    assert found == {"api_key": "***", "nested": {"authToken": "***"}, "max_tokens": 3}


def test_the_file_merge_masks(tmp_path: Path) -> None:
    root = pipeline(tmp_path / "p")
    write(root / "test.yaml", "Password: x\nurl: https://u:p@h/x\ntokenizer: bert\n")

    values = resolved.merge(root, None, None, given(tmp_path, root))["values"]

    assert values["Password"] == "***"  # noqa: S105 - the mask
    assert values["url"] == "https://***@h/x"
    assert values["tokenizer"] == "bert"
