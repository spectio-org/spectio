"""Config layers and admin rules as data (api §5.14): the strict models of the three layers —
the engine settings of a compute and engine, the run settings' variants of a catalog entry and
compute, the rules — their pair keys, the multi-line texts and the files they live in, written
and read back by `spectio.envfile`."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from spectio import configlayers as cl
from spectio import envfile

TEXT = 'process {\n  memory = "2.GB"\n  queue = "htc" \\ not\\an\\escape\n}'
KINDS: dict[str, envfile.Kind[Any]] = {
    "engine-settings": cl.ENGINE_SETTINGS,
    "run-settings": cl.RUN_SETTINGS,
    "rules": cl.RULES,
}


@pytest.fixture
def path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    data = tmp_path / "data"
    data.mkdir(mode=0o700)
    monkeypatch.setenv("SPECTIO_CONFIG", str(data / "spectio.toml"))
    return envfile.environments_path().parent


def hand_write(kind: envfile.Kind[Any], text: str, mode: int = 0o600) -> envfile.File[Any]:
    target = kind.path()
    target.write_text(text)
    target.chmod(mode)
    return envfile.read_kind(kind, target, [])


# --- The pair keys ---------------------------------------------------------------------------


def test_pair_keys() -> None:
    """`engine_key` and `run_key` are `unpair`'s inverse: `.` separates, a name's own `-` stays
    part of it (`rna` and `mylab-gpu` must not read as `rna-mylab` and `gpu`)."""
    assert cl.engine_key("mylab", "nextflow") == "mylab.nextflow"
    assert cl.run_key("rna", "mylab-gpu") == "rna.mylab-gpu"
    assert cl.unpair("rna.mylab-gpu") == ("rna", "mylab-gpu")
    assert cl.unpair("mylab.nextflow") == ("mylab", "nextflow")


# --- Layer 1: engine settings ----------------------------------------------------------------


def test_engine_settings_strict() -> None:
    for bad in (
        {"mode": "path"},  # no path
        {"path": "/lab/nextflow.conf"},  # mode text with a path
        {"mode": "path", "path": "lab/nextflow.conf"},  # not absolute
        {"mode": "path", "path": "/lab/x.conf", "text": "a=1"},  # a text on a path
        {"snapshot_sha": "0" * 64},  # a snapshot on a text layer
        {"mode": "path", "path": "/lab/x.conf", "snapshot_at": "2026-12-02T10:00:00"},  # naive
        {"snapshot_sha": "zz"},  # not a SHA-256
        {"text": "a = 1\r\nb = 2"},  # a carriage return
        {"text": "a\x00b"},  # a control character
        {"text": "x" * (64 * 1024 + 1)},  # over 64 KiB
        {"extra": 1},
    ):
        with pytest.raises(ValidationError):
            cl.EngineSettingsLayer.model_validate(bad)


def test_engine_settings_name_is_the_pair() -> None:
    ok = cl.EngineSettingsLayer(name="mylab.nextflow")
    assert (ok.name, ok.mode, ok.text) == ("mylab.nextflow", "text", "")
    for bad in ("mylab", "mylab.docker", ".nextflow", "mylab.nextflow ", "Mylab.nextflow"):
        with pytest.raises(ValidationError):
            cl.EngineSettingsLayer.model_validate({"name": bad})


def test_engine_settings_accepts_the_file_shape() -> None:
    found = cl.EngineSettingsLayer.model_validate(
        {
            "name": "mylab.nextflow",
            "mode": "path",
            "path": "/lab/nextflow.conf",
            "snapshot_sha": "0" * 64,
            "snapshot_at": "2026-12-02T10:00:00Z",
        }
    )
    assert found.snapshot_at is not None and found.snapshot_at.utcoffset() == timedelta(0)
    assert found.model_dump(mode="json")["snapshot_at"].endswith(("Z", "+00:00"))


# --- Layer 2: run settings -------------------------------------------------------------------


def variant(name: str, **fields: Any) -> dict[str, Any]:
    return {"name": name, "text": f"{name} = 1", **fields}


def test_run_settings_refusals() -> None:
    bad_settings: tuple[dict[str, Any], ...] = (
        {"variants": []},
        {
            "variants": [
                variant("a"),
                variant("b"),
                variant("c"),
                variant("d"),
                variant("e"),
                variant("f"),  # a sixth
            ]
        },
        {"variants": [variant("a"), variant("a")]},  # one name twice
        {"variants": [variant("a"), variant("b")]},  # no default
        {"variants": [variant("a", default=True), variant("b", default=True)]},  # two defaults
        {"variants": [{"name": "Big", "text": "", "default": True}]},  # not a name
        {"variants": [{"name": "a", "text": "", "default": True, "extra": 1}]},
    )
    for bad in bad_settings:
        with pytest.raises(ValidationError):
            cl.RunSettings.model_validate(bad)


def test_run_settings_names_the_pair() -> None:
    good = cl.RunSettings.model_validate(
        {"name": "rna.mylab-gpu", "variants": [variant("a", default=True)]}
    )
    assert good.variants[0].text == "a = 1"
    assert cl.unpair(good.name or "") == ("rna", "mylab-gpu")
    for bad in ("rna", "rna.", ".mylab", "RNA.mylab", "rna..mylab"):
        with pytest.raises(ValidationError):
            cl.RunSettings.model_validate({"name": bad, "variants": [variant("a", default=True)]})


# --- Layer 4: admin rules --------------------------------------------------------------------


def test_rules_refusals() -> None:
    for bad in (
        {"key": "a", "mode": "locked"},  # no value
        {"key": "a", "mode": "locked", "value": "htc", "max": 2},  # a max on a locked one
        {"key": "a", "mode": "locked", "value": "htc", "allowed": ["htc"]},
        {"key": "a", "mode": "bounded"},  # neither a max nor an allowed list
        {"key": "a", "mode": "bounded", "value": "x", "max": 2},  # a value on a bounded one
        {"key": "a", "mode": "free", "value": "htc"},  # a value on a free one
        {"key": "a", "mode": "free", "max": 2},
        {"key": "a", "mode": "free", "allowed": ["htc"]},
        {"key": "a", "mode": "locked", "value": "a\nb"},  # a control character
        {"key": "a", "mode": "free", "engine_key": "executor queueSize"},  # a space
        {"key": "a", "mode": "free", "engine_key": "a" * 101},
        {"key": "a", "mode": "free", "allowed": []},  # an empty allowed list
        {"key": "a", "mode": "free", "allowed": [""]},
        {"key": "A", "mode": "free"},  # not a name
    ):
        with pytest.raises(ValidationError):
            cl.Rule.model_validate({"engine_key": "executor.queueSize", **bad})


def test_rules_models() -> None:
    bounded = cl.Rule.model_validate(
        {"key": "jobs", "engine_key": "e", "mode": "bounded", "max": 100, "allowed": ["a"]}
    )
    assert (bounded.value, bounded.max, bounded.allowed) == (None, 100, ["a"])
    locked = cl.Rule.model_validate({"key": "p", "engine_key": "e", "mode": "locked", "value": 100})
    assert (locked.value, locked.max, locked.allowed) == (100, None, None)
    free = cl.Rule.model_validate({"key": "m", "engine_key": "e", "mode": "free"})
    assert (free.value, free.max, free.allowed) == (None, None, None)
    assert (
        cl.Rule.model_validate(
            {"key": "m", "engine_key": "e", "mode": "locked", "value": 1.5}
        ).value
        == 1.5
    )
    with pytest.raises(ValidationError):  # one key twice
        cl.Rules.model_validate(
            {
                "rules": [
                    {"key": "a", "engine_key": "e", "mode": "free"},
                    {"key": "a", "engine_key": "e", "mode": "free"},
                ]
            }
        )


def test_rules_name_is_the_pair() -> None:
    assert cl.Rules(name="mylab.nextflow").rules == []
    for bad in ("mylab", "mylab.docker", "mylab.nextflow-x"):
        with pytest.raises(ValidationError):
            cl.Rules.model_validate({"name": bad})


# --- The empty defaults ----------------------------------------------------------------------


def test_empty_defaults() -> None:
    settings = cl.empty_engine_settings("mylab", "nextflow")
    assert settings.model_dump() == {
        "name": "mylab.nextflow",
        "mode": "text",
        "text": "",
        "path": None,
        "snapshot_sha": None,
        "snapshot_at": None,
    }
    assert settings == cl.empty_engine_settings("mylab", "nextflow")
    run = cl.empty_run_settings("rna", "mylab")
    assert run.name == "rna.mylab"
    assert [(v.name, v.text, v.default) for v in run.variants] == [("default", "", True)]
    rules = cl.empty_rules("mylab", "snakemake")
    assert rules.name == "mylab.snakemake" and rules.rules == []


# --- The files -------------------------------------------------------------------------------


def test_files_sit_next_to_spectio_toml(path: Path) -> None:
    assert cl.ENGINE_SETTINGS.path() == path / "engine-settings.toml"
    assert cl.RUN_SETTINGS.path() == path / "run-settings.toml"
    assert cl.RULES.path() == path / "rules.toml"


def test_engine_settings_written_and_read_back(path: Path) -> None:
    body = cl.EngineSettingsLayer(mode="text", text=TEXT)
    entry = body.model_copy(update={"name": cl.engine_key("mylab", "nextflow")})
    target = cl.ENGINE_SETTINGS.path()
    written = envfile.update_kind(cl.ENGINE_SETTINGS, target, [], lambda current: (None, [entry]))
    assert written.state == "ok" and written.entries == (entry,)
    again = envfile.read_kind(cl.ENGINE_SETTINGS, target, [])
    assert again.state == "ok" and again.entries == (entry,)
    assert 'text = """' in target.read_text()  # a multi-line string


def test_engine_settings_two_pairs_one_file(path: Path) -> None:
    a = cl.EngineSettingsLayer(mode="text", text=TEXT).model_copy(
        update={"name": cl.engine_key("mylab", "nextflow")}
    )
    b = cl.EngineSettingsLayer(mode="path", path="/lab/snakemake/profile").model_copy(
        update={"name": cl.engine_key("mylab", "snakemake")}
    )
    target = cl.ENGINE_SETTINGS.path()
    found = envfile.update_kind(cl.ENGINE_SETTINGS, target, [], lambda current: (None, [a, b]))
    assert [e.name for e in found.entries] == ["mylab.nextflow", "mylab.snakemake"]
    text = target.read_text()
    assert '[engine-settings."mylab.nextflow"]' in text
    assert '[engine-settings."mylab.snakemake"]' in text
    assert 'path = "/lab/snakemake/profile"' in text
    assert "snapshot_at" not in text and "snapshot_sha" not in text


def test_run_settings_written_and_read_back(path: Path) -> None:
    entry = cl.RunSettings(
        variants=[
            cl.Variant(name="small", text="a=1", default=True),
            cl.Variant(name="big", label="Big jobs", text="b=2\nb=3"),
        ]
    ).model_copy(update={"name": cl.run_key("rna", "mylab")})
    target = cl.RUN_SETTINGS.path()
    found = envfile.update_kind(cl.RUN_SETTINGS, target, [], lambda current: (None, [entry]))
    assert found.state == "ok" and found.entries == (entry,)
    text = target.read_text()
    assert text.count('[[run-settings."rna.mylab".variants]]') == 2
    assert 'label = "Big jobs"' in text
    assert envfile.read_kind(cl.RUN_SETTINGS, target, []).entries == (entry,)


def test_rules_written_and_read_back(path: Path) -> None:
    entry = cl.Rules(
        rules=[
            cl.Rule(
                key="jobs",
                label="Parallel jobs",
                engine_key="executor.queueSize",
                mode="bounded",
                max=100,
            ),
            cl.Rule(key="partition", engine_key="process.queue", mode="locked", value="htc"),
        ]
    ).model_copy(update={"name": cl.engine_key("mylab", "snakemake")})
    target = cl.RULES.path()
    found = envfile.update_kind(cl.RULES, target, [], lambda current: (None, [entry]))
    assert found.state == "ok" and found.entries == (entry,)
    text = target.read_text()
    assert "max = 100" in text and 'value = "htc"' in text
    assert envfile.read_kind(cl.RULES, target, []).entries == (entry,)


def test_snapshot_at_round_trips_as_a_toml_datetime(path: Path) -> None:
    at = datetime(2026, 12, 2, 10, 30, tzinfo=UTC)
    entry = cl.EngineSettingsLayer(
        mode="path", path="/lab/nextflow.conf", snapshot_sha="a" * 64, snapshot_at=at
    ).model_copy(update={"name": cl.engine_key("mylab", "nextflow")})
    target = cl.ENGINE_SETTINGS.path()
    envfile.update_kind(cl.ENGINE_SETTINGS, target, [], lambda current: (None, [entry]))
    assert "snapshot_at = 2026-12-02T10:30:00+00:00" in target.read_text()
    found = envfile.read_kind(cl.ENGINE_SETTINGS, target, [])
    assert found.entries[0].snapshot_at == at


def test_hand_written_file(path: Path) -> None:
    """A file written by hand reads as the same data, a text written `'''` included."""
    target = cl.ENGINE_SETTINGS.path()
    target.write_text(
        '[engine-settings."mylab.nextflow"]\n'
        'mode = "text"\n'
        "text = '''\n"
        "process { queue = 'htc' }\n"
        "'''\n"
    )
    target.chmod(0o600)
    found = envfile.read_kind(cl.ENGINE_SETTINGS, target, [])
    assert found.state == "ok" and found.entries[0].text == "process { queue = 'htc' }\n"


@pytest.mark.parametrize(
    ("kind", "text"),
    [
        ("engine-settings", "[engine-settings.mylab]\nmode = 'text'\n"),  # no engine
        ("engine-settings", '[engine-settings."mylab.docker"]\nmode = "text"\n'),
        ("engine-settings", '[engine-settings."Mylab.nextflow"]\nmode = "text"\n'),  # the key
        ("run-settings", '[run-settings."rna.mylab"]\nvariants = []\n'),  # no variant
        (
            "run-settings",
            '[run-settings."rna.mylab"]\n'
            '[[run-settings."rna.mylab".variants]]\n'
            'name = "a"\ntext = ""\ndefault = true\n'
            '[[run-settings."rna.mylab".variants]]\n'
            'name = "a"\ntext = ""\ndefault = false\n',
        ),
        (
            "rules",
            '[rules."mylab.nextflow"]\n'
            '[[rules."mylab.nextflow".rules]]\n'
            'key = "a"\nengine_key = "e"\nmode = "locked"\n',  # no value
        ),
        ("rules", '[rules."mylab.nextflow"]\nrules = 1\n'),
    ],
)
def test_hand_written_bad_entries_are_invalid(path: Path, kind: str, text: str) -> None:
    found = hand_write(KINDS[kind], text)
    assert found.state == "invalid" and found.detail


def test_the_caps_keep_a_full_write_writable(path: Path) -> None:
    """A text of the full 64 KiB still renders under the file's cap: a write never fails on the
    file's size for content the models accept, and a file over the cap is `invalid`."""
    entry = cl.EngineSettingsLayer(mode="text", text="a" * (64 * 1024)).model_copy(
        update={"name": cl.engine_key("mylab", "nextflow")}
    )
    target = cl.ENGINE_SETTINGS.path()
    envfile.update_kind(cl.ENGINE_SETTINGS, target, [], lambda current: (None, [entry]))
    assert target.stat().st_size <= cl.ENGINE_SETTINGS.max_bytes
    target.write_bytes(target.read_bytes() + b"\n" * cl.ENGINE_SETTINGS.max_bytes)
    target.chmod(0o600)
    found = envfile.read_kind(cl.ENGINE_SETTINGS, target, [])
    assert found.state == "invalid" and "over" in (found.detail or "")
