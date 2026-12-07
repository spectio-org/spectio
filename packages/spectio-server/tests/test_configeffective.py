"""What the engine will use and the admin rules' check (api §5.14), without an engine."""

import json
from pathlib import Path
from typing import Any

from spectio.configlayers import Rule
from spectio_server import configeffective as ce

NF = {
    "process": {
        "executor": "slurm",
        "queue": "htc",
        "memory": "4 GB",
        "withName:ALIGN": {"memory": "64 GB"},
    },
    "executor": {"queueSize": 50},
}
LAYERS: list[dict[str, Any]] = [
    {"id": "0-spectio", "file": "0-spectio.config", "text": "process.executor = 'slurm'\n"},
    {"id": "1-engine", "file": "1-engine.config", "text": "process { queue = 'htc' }\n"},
    {"id": "3-this-run", "file": "3-this-run.config", "text": "executor.queueSize = 50\n"},
]


def rule(**fields: Any) -> Rule:
    return Rule.model_validate({"key": "k", **fields})


def test_lookup_nextflow_reads_selectors() -> None:
    assert ce.lookup("nextflow", NF, "process.memory") == [
        ce.Found("4 GB", ""),
        ce.Found("64 GB", "withName:ALIGN"),
    ]
    assert ce.lookup("nextflow", NF, "executor.queueSize") == [ce.Found(50, "")]
    assert ce.lookup("nextflow", NF, "process.time") == []


def test_lookup_snakemake_reads_resources_and_rules() -> None:
    config = {
        "jobs": 100,
        "default-resources": ["slurm_partition=htc", "mem_mb=4000"],
        "set-resources": {"align": {"mem_mb": 64000}},
    }
    assert ce.lookup("snakemake", config, "jobs") == [ce.Found(100, "")]
    assert ce.lookup("snakemake", config, "mem_mb") == [
        ce.Found("4000", ""),
        ce.Found(64000, "set-resources.align"),
    ]
    assert ce.lookup("snakemake", config, "resources.slurm_partition") == [ce.Found("htc", "")]


def test_check_locked_bounded_and_selectors() -> None:
    rules = [
        rule(engine_key="process.queue", mode="locked", value="htc"),
        rule(key="mem", label="Memory", engine_key="process.memory", mode="bounded", max="32 GB"),
        rule(engine_key="executor.queueSize", mode="bounded", max=20),
        rule(engine_key="process.cpus", mode="free"),
    ]
    found = ce.check("nextflow", NF, rules, LAYERS)
    assert [(v["setting"], v["value"], v["allowed"], v["layer_id"]) for v in found] == [
        ("process.memory (withName:ALIGN)", "64 GB", "at most 32 GB", "pipeline"),
        ("executor.queueSize", "50", "at most 20", "3-this-run"),
    ]
    assert found[0]["message"] == "Memory: 64 GB is not allowed, at most 32 GB"


def test_check_units_and_allowed_lists() -> None:
    config = {"process": {"time": "2h", "queue": "gpu", "memory": "8.GB"}}
    rules = [
        rule(engine_key="process.time", mode="bounded", max="90min"),
        rule(engine_key="process.queue", mode="bounded", allowed=["htc", "bigmem"]),
        rule(engine_key="process.memory", mode="locked", value="8192 MB"),
    ]
    found = ce.check("nextflow", config, rules, [])
    assert [(v["setting"], v["allowed"]) for v in found] == [
        ("process.time", "at most 90min"),
        ("process.queue", "one of htc, bigmem"),
    ]


def test_check_unreadable_value_is_a_violation() -> None:
    config = {"process": {"memory": "{ task.attempt * 4.GB }"}}
    found = ce.check(
        "nextflow", config, [rule(engine_key="process.memory", mode="bounded", max="8 GB")], []
    )
    assert found[0]["allowed"] == "at most 8 GB (this value cannot be read as one)"


def test_summary_levels_and_locks() -> None:
    lines = ce.summary(
        "nextflow", NF, [rule(engine_key="process.queue", mode="locked", value="htc")], LAYERS
    )
    assert [(x["label"], x["value"], x["level"], x["locked"]) for x in lines] == [
        ("Executor", "slurm", "Cluster", False),
        ("Partition", "htc", "Cluster", True),
        ("Parallel jobs", "50", "This run", False),
        ("Memory per task", "4 GB", "Pipeline", False),
    ]


def test_conflicts_name_the_stronger_layer() -> None:
    layers = [*LAYERS, {"id": "3-this-run", "file": "x", "text": "process.queue = 'gpu'\n"}]
    assert ce.conflicts("nextflow", layers) == [
        {
            "message": "Partition: 3-this-run overrides 1-engine",
            "layer_id": "3-this-run",
            "line": None,
        }
    ]


def test_snakemake_merge_per_top_level_key(tmp_path: Path) -> None:
    default = tmp_path / "profiles" / "default"
    default.mkdir(parents=True)
    (default / "config.yaml").write_text(
        "jobs: 10\ndefault-resources: [mem_mb=1000]\nuse-conda: true\n"
    )
    layers = [
        {"id": "1-engine", "text": "jobs: 100\n"},
        {"id": "3-this-run", "text": "default-resources: [mem_mb=2000]\n"},
    ]
    found = ce.snakemake(tmp_path, layers)
    assert found.config == {"jobs": 100, "default-resources": ["mem_mb=2000"], "use-conda": True}
    bad = ce.snakemake(tmp_path, [{"id": "3-this-run", "text": "jobs: [\n"}])
    assert bad.config is None and bad.error is not None and bad.error.startswith("3-this-run:")


def test_nextflow_passes_layers_as_c_files_in_order(tmp_path: Path) -> None:
    seen: list[list[str]] = []
    texts: list[str] = []

    def engine(name: str, argv: list[str]) -> tuple[int, str, str]:
        seen.append(argv)
        texts.extend(Path(argv[i + 1]).read_text() for i, a in enumerate(argv) if a == "-c")
        return 0, "login banner\n" + json.dumps(NF), ""

    layers: list[dict[str, Any]] = [
        *LAYERS,
        {"id": "1-engine", "file": "1-engine.config", "text": None, "path": "/lab/x"},
    ]
    found = ce.nextflow(engine, tmp_path, ["test"], layers)
    assert found.config == NF and found.error is None
    argv = seen[0]
    assert argv[0] == "-q" and argv[argv.index("config") :] == [
        "config",
        "-o",
        "json",
        "-profile",
        "test",
        str(tmp_path),
    ]
    assert texts == [layer["text"] for layer in LAYERS]  # the path-only layer is not passed


def test_nextflow_failure_is_kept_as_error(tmp_path: Path) -> None:
    found = ce.nextflow(
        lambda n, a: (1, "", "\nERROR ~ Unknown config attribute\n"), tmp_path, [], []
    )
    assert found.config is None and found.error == "ERROR ~ Unknown config attribute"


def test_as_text_flat_and_yaml() -> None:
    text = ce.as_text("nextflow", NF)
    assert text is not None
    assert "process.queue = 'htc'" in text and "process.'withName:ALIGN'.memory = '64 GB'" in text
    assert "executor.queueSize = 50" in text
    assert ce.as_text("snakemake", {"jobs": 5}) == "jobs: 5\n"


def test_summary_says_a_closure_is_dynamic() -> None:
    config = {"process": {"time": "{ task.attempt * 2.h }"}}
    lines = ce.summary("nextflow", config, [], [])
    assert lines[0]["value"] == "dynamic, computed per task"
