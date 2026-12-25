"""`spectio check` (cli §7): three Nextflow fixtures pinned in the repository, one Snakemake
pipeline written by the test, and a local Git clone; nothing reaches the network."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from spectio.check import EXIT, check, main, mask

FIXTURES = Path(__file__).parent / "test_check_fixtures"


def test_mask_keeps_offsets_and_hides_strings_and_comments():
    text = "a = 'x { y' // c { \n/* { */ b { }"
    masked = mask(text)
    assert len(masked) == len(text)
    assert masked.count("{") == 1 and masked.count("}") == 1
    assert masked.index("{") == text.rindex("{")


def test_a_current_nf_core_pipeline_is_ready():
    report = check(FIXTURES / "nf_ready")
    caps = report["capabilities"]
    assert report["engine"] == "nextflow" and report["verdict"] == "ready"
    assert caps["profiles"] == [
        "apptainer",
        "conda",
        "debug",
        "singularity",
        "test",
        "test_full",
    ]  # `withName: 'X' {` inside conda and the brace in a string are not profiles
    assert caps["test_profiles"] == ["test", "test_full"]
    assert caps["parameter_schema"] == {
        "file": "nextflow_schema.json",
        "dialect": "https://json-schema.org/draft/2020-12/schema",
        "groups": 2,
        "parameters": 3,
        "required": ["input", "outdir"],
    }
    assert (caps["containers"], caps["conda"]) == (1, 1)
    assert caps["modules"]["modules/nf-core"] == 1
    assert caps["min_engine"] == "!>=25.10.4" and caps["plugins"] == ["nf-schema@2.5.1"]
    assert caps["entry_scripts"] == ["main.nf"]
    assert report["overlay"] == [] and report["unsupported"] == []


def test_an_old_template_without_an_apptainer_profile_gets_a_launch_value():
    report = check(FIXTURES / "nf_old", software="apptainer")
    assert report["verdict"] == "ready" and report["overlay"] == []
    assert report["launch_values"][0]["what"] == "apptainer.enabled = true"
    assert "'singularity' is there" in report["launch_values"][0]["why"]
    notes = " ".join(report["notes"])
    assert "params.max_*" in notes
    assert "BWA_INDEX" in notes and "memory = 1.GB" in notes  # a note, not an overlay
    assert "NXF_SYNTAX_PARSER=v1" in notes
    assert check(FIXTURES / "nf_old", software="conda")["verdict"] == "ready"


@pytest.mark.parametrize(
    ("config", "verdict"),
    [
        ("docker.enabled = true\n", "overlay"),
        ("docker {\n  enabled = true\n}\n", "overlay"),
        ("includeConfig 'base.config'\n", "overlay"),  # base.config enables docker
        ("profiles { test { docker.enabled = true } }\n", "overlay"),
        ("profiles { docker { docker.enabled = true } }\n// docker.enabled = true\n", "ready"),
    ],
)
def test_apptainer_stays_an_overlay_beside_another_enabled_engine(tmp_path, config, verdict):
    (tmp_path / "main.nf").write_text("workflow { }\n")
    (tmp_path / "nextflow.config").write_text(config)
    (tmp_path / "base.config").write_text("docker.enabled = true\n")
    assert check(tmp_path)["verdict"] == verdict


def test_a_typed_params_block_is_v2_and_an_older_engine_is_unsupported():
    assert check(FIXTURES / "nf_v2")["capabilities"]["syntax"].startswith("v2")
    assert check(FIXTURES / "nf_v2", engine_version="26.10.4")["verdict"] == "ready"
    old = check(FIXTURES / "nf_v2", engine_version="25.10.4")
    assert old["verdict"] == "unsupported"
    assert old["unsupported"] == ["the pipeline needs nextflow 26.4.0, the engine is 25.10.4"]


def test_a_missing_test_profile_is_a_note_not_an_overlay():
    report = check(FIXTURES / "nf_ready", profile="test_missing")
    assert report["verdict"] == "ready"
    assert "no 'test_missing' profile: the launch needs its own params file" in report["notes"]


@pytest.fixture
def smk(tmp_path):
    root = tmp_path / "smk"
    (root / "workflow/rules/sub").mkdir(parents=True)
    (root / "workflow/envs").mkdir()
    (root / "workflow/schemas").mkdir()
    (root / ".test/config").mkdir(parents=True)
    (root / "profiles/slurm").mkdir(parents=True)
    (root / "workflow/Snakefile").write_text(
        'from snakemake.utils import min_version, validate\nmin_version("9.1.0")\n'
        'CONFIG = "config/config.yaml"\nconfigfile: CONFIG\n'
        'validate(config, "schemas/config.schema.yaml")\n'
        'include: "rules/a.smk"\n# rule commented:\nrule all:\n    input: "x"\n'
    )
    (root / "workflow/rules/a.smk").write_text(
        "rule a:\n    conda: '../envs/a.yaml'\n    threads: workflow.cores // 2\n"
        "    shell: 'true'\n"
        "checkpoint b:\n    wrapper: 'v5.0.0/bio/fastqc'\n"
    )
    (root / "workflow/rules/sub/c.smk").write_text("if True:\n    rule c:\n        shell: 'true'\n")
    (root / "workflow/envs/a.yaml").write_text("dependencies: [python]\n")
    (root / "workflow/schemas/config.schema.yaml").write_text("type: object\n")
    (root / ".test/config/config.yaml").write_text("samples: s.tsv\n")
    (root / "profiles/slurm/config.v8+.yaml").write_text("executor: slurm\n")
    return root


def test_zero_thread_rules_make_an_overlay_and_are_listed(smk):
    assert check(smk, software="conda")["zero_thread_rules"] == []
    (smk / "workflow/rules/z.smk").write_text(
        "rule z:\n    threads: 0\n    shell: 'true'\n"
        "rule ok:\n    threads: 4  # threads: 0 in a comment\n    shell: 'threads: 0'\n"
        "rule tens:\n    threads: 10\n"
    )
    report = check(smk, software="conda")
    assert report["zero_thread_rules"] == ["z"] and report["verdict"] == "overlay"
    assert [(i["what"], i["why"]) for i in report["overlay"]] == [
        ("a rule with `threads: 0`", "rule z declares threads: 0; Spectio sets it to 1 on SLURM")
    ]


def test_a_snakemake_pipeline_lists_its_capabilities(smk):
    report = check(smk, software="conda")
    caps = report["capabilities"]
    assert report["engine"] == "snakemake" and report["verdict"] == "ready"
    assert (caps["rules"], caps["checkpoints"], caps["wrappers"]) == (3, 1, 1)
    assert (caps["conda_envs"], caps["conda_directives"], caps["smk_files"]) == (1, 1, 3)
    assert caps["configfile"] == "config/config.yaml" and caps["validated"] is True
    assert caps["profiles"] == ["profiles/slurm"]
    assert caps["test_configs"] == [".test/config/config.yaml"]
    assert caps["min_engine"] == "9.1.0"
    assert [i["what"] for i in report["launch_values"]] == [
        "--cores N beside --jobs",
        "--directory .test (or .tests)",
    ]
    assert check(smk, software="apptainer")["verdict"] == "overlay"  # no image anywhere


def test_main_script_elsewhere(tmp_path):
    """`--main-script` names the entry script anywhere in the pipeline (cli §7.1); a bad path is
    a usage error (exit 2), never a verdict."""
    root = tmp_path / "smk"
    (root / "sub/rules").mkdir(parents=True)
    (root / "sub/envs").mkdir()
    (root / "sub/Snakefile").write_text('min_version("9.1.0")\ninclude: "rules/a.smk"\n')
    (root / "sub/rules/a.smk").write_text(
        "rule a:\n    conda: '../envs/a.yaml'\n    shell: 'true'\n"
    )
    (root / "sub/envs/a.yaml").write_text("dependencies: [python]\n")
    report = check(root, software="conda", main_script="sub/Snakefile")
    caps = report["capabilities"]
    assert report["engine"] == "snakemake" and report["verdict"] == "ready"
    assert caps["entry_scripts"] == ["sub/Snakefile"] and caps["smk_files"] == 2
    assert (caps["rules"], caps["conda_envs"], caps["min_engine"]) == (1, 1, "9.1.0")
    nf = tmp_path / "nf"  # a .nf name at the root makes the engine Nextflow
    nf.mkdir()
    (nf / "entry.nf").write_text("workflow { }\n")
    nf_report = check(nf, main_script="entry.nf")
    assert nf_report["engine"] == "nextflow"
    assert nf_report["capabilities"]["entry_scripts"] == ["entry.nf"]
    with pytest.raises(ValueError):  # a missing file, a link out of the root
        check(root, main_script="sub/missing.smk")
    (tmp_path / "outside.nf").write_text("workflow { }\n")
    (root / "linked.nf").symlink_to(tmp_path / "outside.nf")
    with pytest.raises(ValueError):
        check(root, main_script="linked.nf")
    assert main([str(root), "--main-script", "sub/missing.smk"]) == 2  # never a verdict
    default = check(root, software="conda")  # without the option, nothing is guessed
    assert default["engine"] is None and default["verdict"] == "unsupported"


def test_an_unknown_directory_is_unsupported(tmp_path):
    report = check(tmp_path)
    assert report["engine"] is None and report["verdict"] == "unsupported"


def test_main_clones_a_local_repository_at_a_tag_and_prints_json(tmp_path, capsys):
    repo = tmp_path / "repo"
    shutil.copytree(FIXTURES / "nf_old", repo)
    with (repo / "nextflow.config").open("a") as config:
        config.write("docker.enabled = true\n")  # so that it still needs an overlay: exit 20
    git = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@example.org"]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "add", "."], check=True)
    subprocess.run([*git, "commit", "-qm", "fixture"], check=True)
    subprocess.run([*git, "tag", "1.0.0"], check=True)
    code = main([str(repo), "--rev", "1.0.0", "--json"])
    report = json.loads(capsys.readouterr().out)
    assert code == EXIT["overlay"] == 20
    assert report["rev"] == "1.0.0" and report["verdict"] == "overlay"
    assert report["schema"] == 1


def test_main_exit_codes_and_a_refused_revision(capsys):
    assert main([str(FIXTURES / "nf_ready")]) == 0
    assert capsys.readouterr().out.rstrip().endswith("verdict: ready")
    assert main([str(FIXTURES / "nf_v2"), "--engine-version", "25.10.4"]) == 21
    assert main([str(FIXTURES / "nf_ready"), "--rev=-x"]) == 1  # never an option to git


def test_main_returns_2_on_a_usage_error(capsys):
    assert main(["--no-such-option", str(FIXTURES / "nf_ready")]) == 2  # unknown option
    assert main([]) == 2  # missing location
    assert main([str(FIXTURES / "nf_ready"), "--software", "podman"]) == 2  # not a choice
    assert "usage:" in capsys.readouterr().err


def test_main_returns_1_on_a_location_that_does_not_exist(tmp_path, capsys):
    missing = tmp_path / "no" / "such" / "pipeline"  # not a directory, not owner/repo
    assert main([str(missing)]) == 1
    assert "not fetched" in capsys.readouterr().err


def test_main_returns_21_on_a_directory_that_is_no_engine_pipeline(tmp_path, capsys):
    (tmp_path / "README.md").write_text("not a pipeline\n")
    assert main([str(tmp_path)]) == EXIT["unsupported"] == 21
    assert capsys.readouterr().out.rstrip().endswith("verdict: unsupported")


def test_a_link_out_of_the_pipeline_is_not_read(tmp_path):
    outside = tmp_path / "outside.config"
    outside.write_text("profiles { leaked_profile { } }\n")
    pipe = tmp_path / "pipe"
    pipe.mkdir()
    (pipe / "main.nf").write_text("\n")
    (pipe / "nextflow.config").symlink_to(outside)
    assert "leaked_profile" not in json.dumps(check(pipe))


def test_conda_on_every_rule_that_runs_needs_no_image_under_the_default_software():
    report = check(FIXTURES / "smk_conda")
    assert report["verdict"] == "ready" and report["overlay"] == []
    assert any("conda" in n and "no image" in n for n in report["notes"])
    # conda is not what a launch would deploy with under these
    for software in ("singularity", "docker"):
        assert check(FIXTURES / "smk_conda", software=software)["verdict"] == "overlay"


@pytest.mark.parametrize(
    ("added", "cause", "detail"),
    [
        (
            'rule bare:\n    shell: "true"\n',
            "a rule that runs without `conda:` or `wrapper:`",
            "bare in ",
        ),
        (
            'rule py:\n    run:\n        shell("true")\n',
            "a rule that runs without `conda:` or `wrapper:`",
            "py in ",
        ),
        ("include: config['extra']\n", "a computed include", "Snakefile: include: config"),
        (
            'module other:\n    snakefile: "https://example.org/Snakefile"\n',
            "a `module`",
            "other",
        ),
        ('include: "rules/missing.smk"\n', "an include that cannot be read", "missing.smk"),
    ],
)
def test_conda_does_not_cover_what_it_cannot_reach(tmp_path, added, cause, detail):
    root = tmp_path / "smk"
    shutil.copytree(FIXTURES / "smk_conda", root)
    with (root / "workflow/Snakefile").open("a") as snakefile:
        snakefile.write("\n\n" + added)
    report = check(root)
    assert report["verdict"] == "overlay"
    (item,) = report["overlay"]
    assert item["what"] == "a container image"
    # the class groups the report; the rule or file is in the detail
    assert item["why"].endswith(f"and conda does not cover it: {cause}"), item
    assert detail in item["detail"] and cause not in item["detail"]


def test_no_rule_declaring_conda_is_its_own_cause(tmp_path):
    (tmp_path / "Snakefile").write_text("rule all:\n    input: 'x'\n")
    (item,) = check(tmp_path)["overlay"]
    assert item["why"].endswith("conda does not cover it: no rule declares `conda:` or `wrapper:`")
    assert "detail" not in item


def test_other_software_keeps_the_plain_reason(tmp_path):
    shutil.copytree(FIXTURES / "smk_conda", tmp_path / "smk")
    (item,) = check(tmp_path / "smk", software="singularity")["overlay"]
    assert item["why"] == "no rule and no top-level `container:` names an image"


def test_a_dsl1_pipeline_is_unsupported_from_nextflow_22_12():
    for engine in (None, "22.12.0", "26.10.4"):  # none: Spectio's floor is 25.4
        report = check(FIXTURES / "nf_dsl1", engine_version=engine)
        assert report["verdict"] == "unsupported"
        (reason,) = report["unsupported"]
        assert "DSL1" in reason and "docs.seqera.io/nextflow/migrations/dsl1" in reason
        assert report["capabilities"]["syntax"].startswith("DSL1")
        assert not any("NXF_SYNTAX_PARSER" in n for n in report["notes"])
    old = check(FIXTURES / "nf_dsl1", engine_version="22.10.0")
    assert old["unsupported"] == [] and any("DSL1" in n for n in old["notes"])


@pytest.mark.parametrize(
    "main_nf",
    [
        "nextflow.enable.dsl = 1\n",
        "nextflow.enable.dsl=1\n",
        "Channel.value(1)\n    .into { a; b }\n",
        "process p {\n  output:\n  set val(x), file('y') into (ch_a, ch_b)\n}\n",
        "process p {\n  output:\n  stdout into ch\n}\n",
    ],
)
def test_each_dsl1_mark_is_enough(tmp_path, main_nf):
    (tmp_path / "main.nf").write_text(main_nf)
    assert check(tmp_path)["verdict"] == "unsupported"


def test_into_in_a_comment_a_string_or_a_shell_block_is_not_dsl1(tmp_path):
    (tmp_path / "main.nf").write_text(
        "nextflow.enable.dsl = 2\n"
        "// file x into ch; .into { a }\n"
        "/*\n  file y into ch\n  nextflow.enable.dsl = 1\n*/\n"
        "log.info 'val x into ch .into { a }'\n"
        "process p {\n  output:\n  path 'into.txt', emit: into\n  script:\n"
        '  """\n  file into out\n  set -e; echo x.into { }\n  """\n}\n'
        "workflow { p() }\n"
    )
    assert check(tmp_path)["unsupported"] == []


# --- Python imports at the top of a rule file (cli §7.2): the engine parses them, not `conda:` ---


def _smk_with(tmp_path, snakefile, files=None):
    (tmp_path / "workflow/rules").mkdir(parents=True)
    (tmp_path / "workflow/Snakefile").write_text(snakefile)
    for name, text in (files or {}).items():
        (tmp_path / "workflow" / name).write_text(text)
    return tmp_path


def test_pandas_and_numpy_are_an_engine_environment_need_not_an_overlay(tmp_path):
    root = _smk_with(
        tmp_path,
        "import os\nimport pandas as pd\nfrom snakemake.utils import validate\n"
        "include: 'rules/a.smk'\n",
        {"rules/a.smk": "import numpy as np, sys\nrule a:\n    conda: 'e.yaml'\n    shell: 'x'\n"},
    )
    report = check(root)
    assert report["verdict"] == "ready" and report["overlay"] == []
    assert report["capabilities"]["engine_modules"] == ["numpy", "pandas"]
    assert any("engine environment" in n and "numpy, pandas" in n for n in report["notes"])


def test_another_third_party_module_is_an_overlay_for_the_engine(tmp_path):
    root = _smk_with(
        tmp_path,
        "import pandas\nfrom cyvcf2 import VCF\nimport peppy.project\n"
        "rule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
    )
    report = check(root)
    assert report["verdict"] == "overlay"
    (item,) = report["overlay"]
    assert item["what"] == "a Python module for the engine"
    assert item["detail"] == "cyvcf2, peppy"  # not pandas, and the top package only
    assert report["capabilities"]["engine_modules"] == ["cyvcf2", "pandas", "peppy"]
    assert check(root, software="docker")["verdict"] == "overlay"  # whatever the software


def test_only_what_the_engine_does_not_have_counts(tmp_path):
    (tmp_path / "lib").mkdir()
    (tmp_path / "lib/__init__.py").write_text("")
    (tmp_path / "helpers.py").write_text("")
    root = _smk_with(
        tmp_path,
        "import os, json\nimport yaml\nimport jinja2\nimport snakemake\nfrom . import x\n"
        "import helpers\nfrom lib import y\nfrom __future__ import annotations\n"
        "# import pandas\nDOC = '''\nimport numpy\n'''\n"
        "if True:\n    import scipy\n"  # indented: a rule-body or branch import is not read
        "def f():\n    import numpy\n"
        "rule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
    )
    report = check(root)
    assert report["verdict"] == "ready" and report["overlay"] == []
    assert report["capabilities"]["engine_modules"] == []
    assert not any("engine environment" in n for n in report["notes"])


def test_an_import_in_an_included_file_outside_rules_counts(tmp_path):
    root = _smk_with(
        tmp_path,
        "include: 'common/c.smk'\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
    )
    (root / "workflow/common").mkdir()
    (root / "workflow/common/c.smk").write_text("import magic\n")
    (item,) = check(root)["overlay"]
    assert item["what"] == "a Python module for the engine" and item["detail"] == "magic"


# --- Imports in `run:` blocks and handlers: Snakemake runs them in its own process too ---------


def test_a_third_party_import_in_a_run_block_is_an_overlay_for_the_engine(tmp_path):
    root = _smk_with(
        tmp_path,
        "rule a:\n    conda: 'e.yaml'\n    run:\n        import scipy.stats\n        x = 1\n",
    )
    (item,) = check(root)["overlay"]
    assert item["what"] == "a Python module for the engine" and item["detail"] == "scipy"


def test_an_engine_environment_import_in_a_run_block_stays_ready(tmp_path):
    root = _smk_with(
        tmp_path,
        "rule a:\n    conda: 'e.yaml'\n    run:\n        import pandas as pd\n"
        "        from os import path\n    shell: 'true'\n",
    )
    report = check(root)
    assert report["verdict"] == "ready" and report["overlay"] == []
    assert report["capabilities"]["engine_modules"] == ["pandas"]


def test_a_handler_import_counts_but_a_rule_body_and_a_later_block_do_not(tmp_path):
    root = _smk_with(
        tmp_path,
        "onsuccess:\n    import requests_cache\n"
        "onerror:\n    from slack_sdk import WebClient\n"
        "rule a:\n    conda: 'e.yaml'\n    run:\n        pass\n"
        "    params:\n        x = 1\n"
        "def f():\n    import numpy\n",  # outside any run:/handler block: not read
    )
    report = check(root)
    assert report["capabilities"]["engine_modules"] == ["requests_cache", "slack_sdk"]


def test_a_commented_or_quoted_import_in_a_run_block_is_not_read(tmp_path):
    root = _smk_with(
        tmp_path,
        "rule a:\n    conda: 'e.yaml'\n    run:\n        # import scipy\n"
        "        s = '''\n        import scipy\n        '''\n        shell('true')\n",
    )
    assert check(root)["capabilities"]["engine_modules"] == []


def test_every_engine_environment_module_is_pinned_in_both_engine_locks():
    from spectio.check import ENGINE_ENV_MODULES

    dev = Path(__file__).resolve().parents[3] / "dev"
    for lock in ("snakemake.lock.txt", "snakemake.lock.arm64.txt"):
        text = (dev / lock).read_text()
        for module in ENGINE_ENV_MODULES:
            assert f"\n{module}==" in text, f"{module} is not pinned in dev/{lock}"


# --- A rule file that replaces Snakemake's `Resources` class (cli §7.2) -----------------------


def test_a_from_import_of_own_resources_is_unsupported(tmp_path):
    root = _smk_with(
        tmp_path,
        "from resources import Resources\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
    )
    report = check(root)
    assert report["verdict"] == "unsupported"
    (why,) = report["unsupported"]
    assert "workflow/Snakefile" in why and "9.16.1" in why and "Resources" in why


def test_an_own_resources_class_definition_is_unsupported(tmp_path):
    root = _smk_with(
        tmp_path,
        "class Resources:\n    pass\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
    )
    report = check(root)
    assert report["verdict"] == "unsupported"
    assert any("class" in u and "9.16.1" in u for u in report["unsupported"])


@pytest.mark.parametrize(
    "snakefile",
    [
        "import Resources as other\n",
        "from snakemake import Resources\n",
        "from snakemake.logging import Resources\n",
        "if True:\n    from x import Resources\n    class Resources: pass\n",
        "# from x import Resources\n# class Resources\n",
        "DOC = '''from x import Resources\nclass Resources\n'''\n",
        "x = 'class Resources'\n",
    ],
)
def test_an_alias_a_snakemake_import_an_indent_a_comment_or_a_string_is_not_own_resources(
    tmp_path, snakefile
):
    root = _smk_with(tmp_path, snakefile + "rule a:\n    conda: 'e.yaml'\n    shell: 'true'\n")
    report = check(root)
    assert report["unsupported"] == []  # a plain import of the engine's own class is fine


def test_own_resources_with_an_older_engine_is_a_note_not_unsupported(tmp_path):
    root = _smk_with(
        tmp_path,
        "from resources import Resources\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
    )
    report = check(root, engine_version="9.16.1")
    assert report["unsupported"] == []
    assert any("Resources" in n and "9.16.1" in n for n in report["notes"])
    assert check(root, engine_version="9.16.2")["verdict"] == "unsupported"
    assert check(root)["verdict"] == "unsupported"  # no --engine-version named


def test_own_resources_in_an_smk_file_outside_rules_names_that_file(tmp_path):
    (tmp_path / "workflow/common").mkdir(parents=True)
    root = _smk_with(
        tmp_path,
        "include: 'common/r.smk'\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
        {"common/r.smk": "from mylib import Resources\n"},
    )
    report = check(root)
    assert report["verdict"] == "unsupported"
    assert any("workflow/common/r.smk" in u for u in report["unsupported"])


# --- A symlinked Snakefile, and `workflow.config_args` (cli §7.2) -----------------------------


def test_symlinked_snakefile_is_unsupported(tmp_path):
    root = _smk_with(tmp_path, "rule a:\n    conda: 'e.yaml'\n    shell: 'true'\n")
    assert check(root)["unsupported"] == []  # a regular file is not flagged
    (root / "workflow/real").write_text("rule b:\n    shell: 'true'\n")
    (root / "workflow/Snakefile").unlink()
    (root / "workflow/Snakefile").symlink_to(root / "workflow/real")
    report = check(root)
    assert report["verdict"] == "unsupported"
    (why,) = report["unsupported"]
    assert "symbolic link" in why and "workflow/Snakefile" in why
    other = tmp_path / "linked"  # the same with --main-script
    (other / "sub").mkdir(parents=True)
    (other / "sub/real.smk").write_text("rule a:\n    shell: 'true'\n")
    (other / "sub/Snakefile").symlink_to(other / "sub/real.smk")
    report = check(other, main_script="sub/Snakefile")
    assert report["verdict"] == "unsupported"
    assert any("symbolic link" in u for u in report["unsupported"])


def test_workflow_config_args_is_unsupported_from_snakemake_8(tmp_path):
    root = _smk_with(
        tmp_path,
        "include: 'rules/c.smk'\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n",
        {"rules/c.smk": "args = workflow.config_args\n"},
    )
    report = check(root)
    assert report["verdict"] == "unsupported"
    (why,) = report["unsupported"]
    assert "workflow/rules/c.smk" in why and "config_args" in why and "8.0" in why
    (root / "workflow/rules/c.smk").unlink()  # the Snakefile itself reads it
    (root / "workflow/Snakefile").write_text(
        "args = workflow.config_args\nrule a:\n    conda: 'e.yaml'\n    shell: 'true'\n"
    )
    (why,) = check(root)["unsupported"]
    assert "workflow/Snakefile" in why
    old = check(root, engine_version="7.32.4")
    assert old["unsupported"] == [] and any("config_args" in n for n in old["notes"])
    assert check(root, engine_version="8.0.0")["verdict"] == "unsupported"
    assert check(root)["verdict"] == "unsupported"  # no --engine-version named


@pytest.mark.parametrize(
    "text",
    [
        "args = 'workflow.config_args'\n",
        "# workflow.config_args\n",
        "DOC = '''\nworkflow.config_args\n'''\n",
        "if hasattr(workflow, 'config_args'):\n    args = workflow.config_args\n",
        "args = getattr(workflow, 'config_args', {})\n",
    ],
)
def test_a_commented_quoted_or_guarded_config_args_is_not_flagged(tmp_path, text):
    root = _smk_with(tmp_path, text + "rule a:\n    conda: 'e.yaml'\n    shell: 'true'\n")
    assert check(root)["unsupported"] == []
