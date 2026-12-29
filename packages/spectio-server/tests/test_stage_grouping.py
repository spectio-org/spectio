"""Snakemake rules the rule files do not group, on small synthetic pipelines (ui-spec §5.1.1)."""

from pathlib import Path

from spectio_server.stages.detect_nf import detect_nextflow
from spectio_server.stages.detect_smk import detect_snakemake


def pipeline(root: Path, **files: str) -> Path:
    """The files of a pipeline (`__` in a name is `/`); the path of its `Snakefile`."""
    for name, text in files.items():
        path = root / (name.replace("__", "/") + ("" if name.endswith("Snakefile") else ".smk"))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    return root / "Snakefile"


def rules(*names: str, output: str = "") -> str:
    out = f"    output: '{output}'\n" if output else ""
    return "".join(f"rule {n}:\n{out}    shell: 'true'\n" for n in names)


def found(main: Path, defined: list[str] | None = None, **kw: Path) -> list[tuple]:
    stages = detect_snakemake(main, defined, **kw)
    return [(s.name, s.basis, sorted(s.match)) for s in stages]


def test_module_and_shared_prefix_then_other_steps(tmp_path: Path) -> None:
    main = pipeline(
        tmp_path,
        Snakefile='include: "rules/a.smk"\ninclude: "rules/b.smk"\n'
        "module reads:\n    snakefile: github('o/r', path='Snakefile', tag='v1')\n"
        "use rule * from reads as trim_*\n" + rules("all"),
        rules__a=rules("first"),
        rules__b=rules("second"),
    )
    ran = ["all", "first", "second", "trim_pe", "trim_se", "blast__make", "blast__query", "blast_x"]
    assert found(main, [*ran, "lone__one"]) == [
        ("A", "files", ["first"]),
        ("B", "files", ["second"]),
        ("Trim", "module", ["trim_pe", "trim_se"]),
        ("Blast", "prefix", ["blast__make", "blast__query", "blast_x"]),
        ("Final targets", "files", ["all"]),
        ("Other steps", "other", ["lone__one"]),
    ]


def test_section_comments_stand_for_several_rules(tmp_path: Path) -> None:
    banner = "## {0}\n## {1}\n## {0}\n".format
    main = pipeline(
        tmp_path,
        Snakefile=banner("-" * 8, "Rules")
        + rules("all")
        + banner("-" * 8, "Quality control")
        + "# one rule's own comment\n"
        + rules("fastqc", "multiqc")
        + "##### Mapping #####\n"
        + rules("index", "align"),
    )
    assert found(main) == [
        ("Quality control", "headers", ["fastqc", "multiqc"]),
        ("Mapping", "headers", ["align", "index"]),
        ("Final targets", "other", ["all"]),
    ]


def test_a_comment_before_each_rule_is_no_section(tmp_path: Path) -> None:
    text = "".join(f"# -----\n# Run {n}\n# -----\n" + rules(n) for n in ("a", "b", "c", "d"))
    assert found(pipeline(tmp_path, Snakefile=text)) == []


def test_output_folders(tmp_path: Path) -> None:
    main = pipeline(
        tmp_path,
        Snakefile=rules("trim", "filter", output="results/reads/{s}.fq")
        + rules("index", "align", output="results/mapping/{s}.bam")
        + rules("all"),
    )
    assert found(main) == [
        ("Reads", "folders", ["filter", "trim"]),
        ("Mapping", "folders", ["align", "index"]),
        ("Final targets", "other", ["all"]),
    ]


def test_one_folder_or_generic_folders_group_nothing(tmp_path: Path) -> None:
    text = rules("a", "b", output="results/logs/x") + rules("c", "d", output="work/x")
    assert found(pipeline(tmp_path, Snakefile=text)) == []


def test_rules_named_in_a_loop_join_their_file(tmp_path: Path) -> None:
    loop = 'for k in KINDS:\n    rule:\n        name:\n            f"plot_{k}"\n'
    main = pipeline(
        tmp_path,
        Snakefile='include: os.path.join("rules", "a.smk")\ninclude: "rules/b.smk"\n',
        rules__a=rules("count"),
        rules__b=rules("report") + loop,
    )
    assert found(main, ["count", "report", "plot_te"]) == [
        ("A", "files", ["count"]),
        ("B", "files", ["plot_te", "report"]),
    ]


def test_a_module_that_gives_all_its_rules_is_followed(tmp_path: Path) -> None:
    pipeline(
        tmp_path / "workflow",
        Snakefile='include: "rules/a.smk"\ninclude: "rules/b.smk"\n',
        rules__a=rules("ref"),
        rules__b=rules("map"),
    )
    main = pipeline(
        tmp_path / ".test",
        Snakefile="module real:\n    snakefile:\n        '../workflow/Snakefile'\n"
        "use rule * from real exclude ref\n" + rules("testing_all"),
    )
    assert [n for n, _, _ in found(main, top=tmp_path)] == ["A", "B", "Final targets"]
    assert found(main) == []  # outside the pipeline's directory, which defaults to the main's


def test_unlisted_rules_make_no_stage_but_keep_theirs(tmp_path: Path) -> None:
    main = pipeline(
        tmp_path,
        Snakefile='include: "rules/a.smk"\ninclude: "rules/b.smk"\n',
        rules__a=rules("count", "optional"),
        rules__b=rules("report"),
    )
    first = detect_snakemake(main, ["count", "report"])[0]
    assert first.match == ("count",) and first.unlisted == ("optional",)


def test_nextflow_subworkflow_that_holds_most_processes_is_a_stage() -> None:
    """With the pipeline's scope skipped among the wrappers, the largest one left is a stage."""
    names = [f"NFCORE_X:X:{n}" for n in ("ALIGN", "SORT", "REP:A", "REP:B", "REP:C", "PLOT")]
    names.insert(5, "NFCORE_X:X:REP:D")
    stages = detect_nextflow(names, "x", {})
    assert [s.name for s in stages] == ["Align, Sort", "Rep"]  # PLOT, a lone process, joins


def test_order_numbers_are_not_part_of_a_name(tmp_path: Path) -> None:
    main = pipeline(
        tmp_path,
        Snakefile='include: "rules/01_trim.smk"\ninclude: "rules/02.mapping.smk"\n'
        'include: "rules/16s.smk"\n',
        **{"rules__01_trim": rules("cut"), "rules__02.mapping": rules("map")},
        rules__16s=rules("ssu"),
    )
    assert [name for name, _, _ in found(main)] == ["Trim", "Mapping", "16s"]
