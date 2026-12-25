"""Unit tests for via_spectio.py: the merged corpus and its validation, the launch mapping, the
sign-in flows, and a run followed to its end — the HTTP and CLI calls faked, no network.

  uv run pytest tests/pipelines/real/test_via_spectio.py -q
  python3 -m unittest tests/pipelines/real/test_via_spectio.py
"""

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import via_spectio

TICKET = "t" * 43  # a ticket's shape: 43 of [A-Za-z0-9_-]
COOKIE = "spectio_session_8080=s%3Aabc; Path=/; HttpOnly"


def fake_api(script=None):
    """via_spectio.Api with every call answered from `script` — {(method, path): (status, doc,
    headers)}, or a list of them popped per call, the last one repeating (a poll's answers).
    Records (method, path, body, headers) per call; raises on an unscripted call."""

    class Fake:
        def __init__(self):
            self.script = {
                k: (list(v) if isinstance(v, list) else v) for k, v in (script or {}).items()
            }
            self.calls = []
            self.cookie = None

        def call(self, method, path, body=None, headers=None, timeout=30.0):
            self.calls.append((method, path, body, headers))
            key = (method, path.split("?")[0])
            assert key in self.script, f"no script for {method} {path}"
            answer = self.script[key]
            if isinstance(answer, list):
                return answer.pop(0) if len(answer) > 1 else answer[0]
            return answer

    return Fake()


def entry(**over):
    """A corpus entry as via_spectio shapes one: nf-core/demo, the lightest of the corpus."""
    e = {
        "engine": "nextflow",
        "name": "demo",
        "location": "https://github.com/nf-core/demo.git",
        "revision": "1.2.0",
        "software": ["docker"],
        "base_profiles": ["test"],
        "params": {},
        "params_file": None,
        "workdir": None,
        "main_script": None,
        "unmapped": [],
        "tier": "pr",
        "class": "run-only",
        "note": "",
        "from": "corpus.yaml:nfcore",
    }
    e |= over
    return e


class MergeTest(unittest.TestCase):
    """corpus.yaml and corpus-proposal-2026-11-30.yaml merged into one list; the proposal's
    modules are not launched, so they are not in it."""

    @classmethod
    def setUpClass(cls):
        cls.entries = via_spectio.load_entries()

    def by_name(self, engine, name):
        return next(e for e in self.entries if e["engine"] == engine and e["name"] == name)

    def test_both_files_are_in_and_the_modules_are_not(self):
        self.assertIn("demo", [e["name"] for e in self.entries])  # corpus.yaml
        self.assertIn("bacass", [e["name"] for e in self.entries])  # the proposal
        for e in self.entries:
            self.assertNotIn("module", e["from"], "a module section leaked into the entries")

    def test_a_proposal_pin_becomes_the_revision(self):
        self.assertEqual(self.by_name("nextflow", "bacass")["revision"], "2.7.0")
        self.assertRegex(
            self.by_name("snakemake", "accel-amplicon-trimming")["revision"], r"^[0-9a-f]{40}$"
        )

    def test_nf_args_pairs_become_params(self):
        e = self.by_name("nextflow", "ampliseq")
        self.assertEqual(
            e["params"], {"config_profile_contact": "none", "config_profile_url": "none"}
        )

    def test_row_sends_the_parser(self):
        """A corpus row whose env sets NXF_SYNTAX_PARSER sends it in the launch body's workflow,
        not as an unmapped token; a row without it (the demo) sends no such key."""
        for name in ("viralrecon", "mikrokondo"):
            e = self.by_name("nextflow", name)
            self.assertEqual(e["nxf_syntax_parser"], "v1")
            self.assertNotIn("env:NXF_SYNTAX_PARSER", e["unmapped"])
            body = via_spectio.launch_body(e, e["software"][0], None, {})
            self.assertEqual(body["workflow"]["nxf_syntax_parser"], "v1")
        demo = via_spectio.launch_body(self.by_name("nextflow", "demo"), "docker", None, {})
        self.assertNotIn("nxf_syntax_parser", demo["workflow"])

    def test_smk_configfile_and_leftovers(self):
        e = self.by_name("snakemake", "rna-seq-star-deseq2")
        self.assertEqual(e["params_file"], ".test/config_basic/config.yaml")
        for token in ("--sdm", "conda", "--cores", "2", "--retries"):
            self.assertIn(token, e["unmapped"])
        self.assertEqual(e["base_profiles"], [])  # the server deploys conda itself
        self.assertEqual(e["software"], ["conda"])

    def test_every_location_is_https_github_ending_dot_git(self):
        for e in self.entries:
            self.assertTrue(
                e["location"].startswith("https://github.com/") and e["location"].endswith(".git")
            )


class ValidateTest(unittest.TestCase):
    def test_the_merged_corpus_is_valid(self):
        self.assertEqual(
            via_spectio.validate_entries(
                via_spectio.corpus_entries() + via_spectio.proposal_entries()
            ),
            [],
        )

    def bad(self, key, value):
        return via_spectio.validate_entries([entry(**{key: value})])

    def test_a_branch_ref_is_rejected(self):
        errs = self.bad("revision", "main")
        self.assertEqual(len(errs), 1)
        self.assertIn("demo", errs[0])

    def test_a_non_https_location_is_rejected(self):
        self.assertTrue(self.bad("location", "file:///repo.git"))
        self.assertTrue(self.bad("location", "https://github.com/nf-core/demo"))  # no .git

    def test_a_plain_params_file_passes_even_under_test(self):
        self.assertEqual(self.bad("params_file", ".test/config_basic/config.yaml"), [])

    def test_a_second_bad_field_is_reported_too(self):
        errs = via_spectio.validate_entries([entry(params={"x": "`id`"})])
        self.assertEqual(len(errs), 1)
        self.assertIn("outside", errs[0])

    def test_a_catalog_name_the_catalog_refuses_is_rejected(self):
        errs = self.bad("name", "Demo Pipeline")
        self.assertEqual(len(errs), 1)
        self.assertIn("catalog name", errs[0])


class CatalogNameTest(unittest.TestCase):
    def test_every_entry_gets_a_short_unique_name(self):
        entries = via_spectio.load_entries()
        names = [via_spectio.catalog_name(e) for e in entries]
        self.assertEqual(len(names), len(set(names)))
        for name in names:
            self.assertLessEqual(len(name), via_spectio.NAME_MAX)
            self.assertTrue(via_spectio.CATALOG_NAME.fullmatch(name))

    def test_the_engines_are_prefixed_and_long_names_kept_short(self):
        self.assertEqual(via_spectio.catalog_name(entry()), "nf-demo")
        self.assertEqual(via_spectio.catalog_name(entry(engine="snakemake")), "smk-demo")
        long = via_spectio.catalog_name(
            entry(engine="snakemake", name="dna-seq-short-read-circle-map")
        )
        self.assertLessEqual(len(long), via_spectio.NAME_MAX)
        self.assertTrue(long.startswith("smk-dna-seq-short"))
        self.assertNotEqual(long, "smk-dna-seq-short-read-circle-map")  # 33 characters, too long


class MappingTest(unittest.TestCase):
    def test_nf_pairs_and_leftovers(self):
        params, unmapped = via_spectio.nf_params("--a 1 --b x-y --flag".split())
        self.assertEqual(params, {"a": "1", "b": "x-y"})
        self.assertEqual(unmapped, ["--flag"])
        self.assertEqual(via_spectio.nf_params(["--a"])[1], ["--a"])  # a valueless key

    def test_smk_takes_the_first_configfile_and_keeps_the_rest(self):
        configfile, rest = via_spectio.smk_configfile(
            "--cores 2 --configfile a.yaml --configfile b.yaml".split()
        )
        self.assertEqual(configfile, "a.yaml")
        self.assertEqual(rest, ["--cores", "2", "--configfile", "b.yaml"])


class ApiShapeTest(unittest.TestCase):
    """--server and --socket are checked before the first call: the Host allow-list takes a
    loopback name only."""

    def test_exactly_one_of_server_or_socket(self):
        with self.assertRaises(SystemExit):  # neither
            via_spectio.Api()
        with self.assertRaises(SystemExit):  # both
            via_spectio.Api("http://127.0.0.1:18080", "/a/sock")

    def test_a_server_must_be_a_loopback_http_url(self):
        for url in (
            "https://127.0.0.1:18080",
            "http://example.com:18080",
            "http://127.0.0.1:18080/x",
            "ftp://127.0.0.1",
        ):
            with self.assertRaises(SystemExit):
                via_spectio.Api(server=url)
        api = via_spectio.Api(server="http://127.0.0.1:18080")
        self.assertEqual(
            (api.host_header, api.origin), ("127.0.0.1:18080", "http://127.0.0.1:18080")
        )

    def test_a_socket_names_the_port_of_its_host_header(self):
        api = via_spectio.Api(socket_path="/a/sock", port=9090)
        self.assertEqual(api.host_header, "127.0.0.1:9090")
        self.assertEqual(api.origin, "http://127.0.0.1:9090")


class SignInTest(unittest.TestCase):
    """The two ways to a ticket: the server key over the API, `spectio login` on this machine."""

    def test_a_server_key_mints_a_link_and_the_exchange_sets_the_cookie(self):
        api = fake_api(
            {
                ("POST", "/api/v1/auth/links"): (
                    200,
                    {"url": f"http://127.0.0.1:8080/auth/link#{TICKET}"},
                    {},
                ),
                ("POST", "/api/v1/auth/magic-links:exchange"): (
                    204,
                    None,
                    {"set-cookie": [COOKIE]},
                ),
            }
        )
        via_spectio.sign_in(api, "spectio", "the-key")
        self.assertEqual(api.cookie, "spectio_session_8080=s%3Aabc")
        links = next(c for c in api.calls if c[:2] == ("POST", "/api/v1/auth/links"))
        self.assertEqual(links[3]["Authorization"], "Bearer the-key")
        exchange = next(
            c for c in api.calls if c[:2] == ("POST", "/api/v1/auth/magic-links:exchange")
        )
        self.assertEqual(exchange[2], {"ticket": TICKET})

    def test_a_refused_ticket_exits(self):
        api = fake_api(
            {
                ("POST", "/api/v1/auth/links"): (
                    200,
                    {"url": "http://127.0.0.1:8080/auth/link#short"},
                    {},
                ),
                ("POST", "/api/v1/auth/magic-links:exchange"): (401, {"detail": "bad key"}, {}),
            }
        )
        with self.assertRaises(SystemExit):
            via_spectio.sign_in(api, "spectio", "the-key")

    def test_a_login_without_a_ticket_exits(self):
        with mock.patch.object(
            via_spectio.subprocess,
            "run",
            return_value=subprocess.CompletedProcess([], 0, stdout="no ticket here\n"),
        ):
            with self.assertRaises(SystemExit):
                via_spectio.ticket_from_login("spectio")

    def test_the_login_sentinel_line_carries_the_ticket(self):
        out = subprocess.CompletedProcess(
            [], 0, stdout=f"spectio-ticket-v1 {json.dumps({'ticket': TICKET})}\n"
        )
        with mock.patch.object(via_spectio.subprocess, "run", return_value=out) as run:
            self.assertEqual(via_spectio.ticket_from_login("spectio"), TICKET)
        self.assertEqual(run.call_args[0][0], ["spectio", "login", "--print-link", "--json"])


class RegisterTest(unittest.TestCase):
    """register() puts the pipeline in the catalog with its Git source and pinned revision; a
    name that exists already (409) is fine: the launch repeats location and revision itself."""

    def test_a_new_entry_is_registered(self):
        api = fake_api({("POST", "/api/v1/catalog"): (201, {"name": "nf-demo"}, {})})
        self.assertEqual(via_spectio.register(api, entry()), "registered")
        body = api.calls[0][2]
        self.assertEqual(
            body,
            {
                "name": "nf-demo",
                "engine": "nextflow",
                "location": "https://github.com/nf-core/demo.git",
                "revision": "1.2.0",
            },
        )

    def test_an_existing_entry_is_fine(self):
        api = fake_api({("POST", "/api/v1/catalog"): (409, {"detail": "catalog-entry-exists"}, {})})
        self.assertEqual(via_spectio.register(api, entry()), "exists")

    def test_a_params_file_goes_along(self):
        api = fake_api({("POST", "/api/v1/catalog"): (201, {}, {})})
        via_spectio.register(api, entry(params_file="config/basic/config.yaml"))
        self.assertEqual(api.calls[0][2]["params_file"], "config/basic/config.yaml")


class RunOneTest(unittest.TestCase):
    """One launch followed to its end: launched with the engine's profiles, polled, its row
    collected."""

    def setUp(self):
        self.api = fake_api(
            {
                ("POST", "/api/v1/runs"): (201, {"id": "run_1", "state": "queued"}, {}),
                ("GET", "/api/v1/runs/run_1"): [
                    (200, {"state": "queued", "task_counts": {}}, {}),
                    (200, {"state": "running", "task_counts": {"started": 2}}, {}),
                    (
                        200,
                        {
                            "state": "succeeded",
                            "task_counts": {"succeeded": 3},
                            "environment": "minikube",
                        },
                        {},
                    ),
                ],
            }
        )
        self.row = via_spectio.run_one(self.api, entry(), "docker", "registered", None, 60, 0)

    def test_a_succeeded_run_collects_its_row(self):
        self.assertEqual(
            (self.row["result"], self.row["run_id"], self.row["task_counts"]),
            ("succeeded", "run_1", {"succeeded": 3}),
        )
        self.assertEqual(self.row["registered"], "registered")
        self.assertIsInstance(self.row["seconds"], int)
        self.assertEqual(self.row["executor"], "minikube")  # the run's environment, no flag given

    def test_the_launch_body_pins_the_revision_and_names_the_profiles(self):
        body = next(c[2] for c in self.api.calls if c[:2] == ("POST", "/api/v1/runs"))
        self.assertEqual(
            body["workflow"],
            {
                "location": "https://github.com/nf-core/demo.git",
                "revision": "1.2.0",
                "engine": "nextflow",
            },
        )
        self.assertEqual(body["profiles"], ["test", "docker"])
        self.assertEqual(body["name"], "t1-nf-demo-docker")


class EnvironmentAndSoftwareTest(unittest.TestCase):
    def test_the_execution_profile_names_the_software_of_the_run(self):
        body = via_spectio.launch_body(entry(), "apptainer", "slurm-{software}", {})
        self.assertEqual(body["execution_profile"], "slurm-apptainer")
        self.assertEqual(body["profiles"], ["test", "apptainer"])
        self.assertNotIn("execution_profile", via_spectio.launch_body(entry(), "docker", None, {}))

    def test_the_default_memory_goes_into_default_resources(self):
        body = via_spectio.launch_body(entry(), "apptainer", None, {}, 8192)
        self.assertEqual(body["default_resources"], {"mem_mib": 8192})
        self.assertNotIn("default_resources", via_spectio.launch_body(entry(), "apptainer", None, {}))

    def test_a_snakemake_launch_sends_no_profile(self):
        smk = entry(engine="snakemake", base_profiles=[], software=["conda"])
        body = via_spectio.launch_body(smk, "conda", "slurm-{software}", {})
        self.assertEqual((body["profiles"], body["execution_profile"]), ([], "slurm-conda"))

    def test_the_software_flag_replaces_the_corpus_lists(self):
        runs = via_spectio.selected_runs([entry(software=["docker", "conda"])], "apptainer")
        self.assertEqual([s for _, s in runs], ["apptainer"])
        runs = via_spectio.selected_runs([entry(software=["docker", "conda"])])
        self.assertEqual([s for _, s in runs], ["docker", "conda"])

    def test_the_executor_of_a_row_is_the_environment_name_the_run_reports(self):
        api = fake_api(
            {
                ("POST", "/api/v1/runs"): (201, {"id": "run_1"}, {}),
                ("GET", "/api/v1/runs/run_1"): (
                    200,
                    {"state": "succeeded", "environment": {"name": "slurm-apptainer"}},
                    {},
                ),
            }
        )
        row = via_spectio.run_one(api, entry(), "apptainer", "registered", None, 60, 0)
        self.assertEqual(row["executor"], "slurm-apptainer")

    def test_a_202_launch_is_followed_while_the_run_is_preparing(self):
        api = fake_api(
            {
                ("POST", "/api/v1/runs"): (202, {"id": "run_1", "state": "preparing"}, {}),
                ("GET", "/api/v1/runs/run_1"): (200, {"state": "succeeded"}, {}),
            }
        )
        row = via_spectio.run_one(api, entry(), "apptainer", "registered", None, 60, 0)
        self.assertEqual((row["result"], row["run_id"]), ("succeeded", "run_1"))


class PipelineTestLaunchTest(unittest.TestCase):
    """A Snakemake pipeline is launched as its authors test it: `workdir`, `params_file` and
    `main_script` go into the launch's `workflow` (api §5.6), and the server reads the config
    file itself, so the driver sends no `params` for it."""

    def smk(self, **over):
        e = dict(
            engine="snakemake",
            name="accel-amplicon-trimming",
            location="https://github.com/snakemake-workflows/accel-amplicon-trimming.git",
            revision="babe6dd0b18004c2b93bf10943a5e77ebd85409b",
            base_profiles=[],
            software=["conda"],
            params_file=".test/config.yaml",
            workdir=".test",
            main_script=".test/Snakefile_1",
        )
        return entry(**(e | over))

    def test_the_three_fields_go_into_the_workflow(self):
        body = via_spectio.launch_body(self.smk(), "conda", None, {})
        self.assertEqual(
            body["workflow"],
            {
                "location": "https://github.com/snakemake-workflows/accel-amplicon-trimming.git",
                "revision": "babe6dd0b18004c2b93bf10943a5e77ebd85409b",
                "engine": "snakemake",
                "workdir": ".test",
                "params_file": ".test/config.yaml",
                "main_script": ".test/Snakefile_1",
            },
        )
        self.assertEqual(body["params"], {})

    def test_an_entry_without_them_sends_none(self):
        body = via_spectio.launch_body(entry(), "docker", None, {})
        self.assertEqual(set(body["workflow"]), {"location", "revision", "engine"})

    def test_the_catalog_gets_the_test_params_file(self):
        api = fake_api({("POST", "/api/v1/catalog"): (201, {}, {})})
        via_spectio.register(api, self.smk())
        self.assertEqual(api.calls[0][2]["params_file"], ".test/config.yaml")

    def test_run_one_sends_them_without_reading_the_file(self):
        api = fake_api(
            {
                ("POST", "/api/v1/runs"): (201, {"id": "run_1"}, {}),
                ("GET", "/api/v1/runs/run_1"): (200, {"state": "succeeded"}, {}),
            }
        )
        row = via_spectio.run_one(api, self.smk(), "conda", "registered", None, 60, 0)
        self.assertEqual(api.calls[0][:2], ("POST", "/api/v1/runs"))
        self.assertEqual(api.calls[0][2]["workflow"]["main_script"], ".test/Snakefile_1")
        self.assertEqual((row["workdir"], row["main_script"]), (".test", ".test/Snakefile_1"))

    def test_the_corpus_entries_carry_them(self):
        entries = via_spectio.load_entries()
        by = {e["name"]: e for e in entries if e["engine"] == "snakemake"}
        acc = by["accel-amplicon-trimming"]
        self.assertEqual((acc["workdir"], acc["main_script"]), (".test", ".test/Snakefile_1"))
        self.assertEqual(acc["params_file"], ".test/config.yaml")
        self.assertEqual(by["species-quantification"]["workdir"], ".test")
        self.assertIsNone(by["species-quantification"]["main_script"])
        self.assertEqual(by["rna-seq-star-deseq2"]["workdir"], ".test")  # corpus.yaml `directory`
        for e in entries:
            if e["engine"] == "nextflow":
                self.assertEqual((e["workdir"], e["main_script"]), (None, None))

    def test_a_workdir_that_leaves_the_pipeline_is_rejected(self):
        for bad in ("../x", "/etc", ".test/ a"):
            self.assertEqual(len(via_spectio.validate_entries([self.smk(workdir=bad)])), 1, bad)
        (err,) = via_spectio.validate_entries([entry(workdir=".test")])  # a Nextflow entry
        self.assertIn("Snakemake", err)


class LaunchRefusedTest(unittest.TestCase):
    def test_a_refused_launch_is_a_row_not_a_crash(self):
        api = fake_api(
            {
                ("POST", "/api/v1/runs"): (
                    422,
                    {
                        "detail": "validation-failed",
                        "errors": [{"field": "workflow.location", "message": "not a git URL"}],
                    },
                    {},
                )
            }
        )
        row = via_spectio.run_one(api, entry(), "docker", "exists", None, 60, 0)
        self.assertEqual(row["result"], "launch-refused")
        self.assertIn("workflow.location", row["failure"])
        self.assertEqual(row["registered"], "exists")  # a 409 is fine, the run repeats the source


class FollowTest(unittest.TestCase):
    def run_with(self, get_answers, **kw):
        api = fake_api(
            {
                ("POST", "/api/v1/runs"): (201, {"id": "run_1", "state": "queued"}, {}),
                ("POST", "/api/v1/runs/run_1:cancel"): (202, {"state": "cancelling"}, {}),
                ("GET", "/api/v1/runs/run_1"): get_answers,
            }
        )
        args = {"timeout": 60, "poll": 0} | kw
        return api, via_spectio.run_one(
            api, entry(), "docker", "registered", None, args["timeout"], args["poll"]
        )

    def test_a_failed_run_carries_its_failure_summary(self):
        _, row = self.run_with(
            (
                200,
                {
                    "state": "failed",
                    "task_counts": {"failed": 1},
                    "failure": {"task_id": "t3", "attempt_n": 2, "message": "process DEMO exit 1"},
                },
                {},
            )
        )
        self.assertEqual((row["result"], row["failure"]), ("failed", "process DEMO exit 1"))
        self.assertEqual(row["task_counts"], {"failed": 1})

    def test_a_failed_task_without_a_failure_message_is_named(self):
        _, row = self.run_with(
            (200, {"state": "failed", "failures": [{"process_or_rule": "DEMO", "exit": 1}]}, {})
        )
        self.assertEqual(row["failure"], "DEMO exit 1")

    def test_a_timeout_cancels_the_run(self):
        running = (200, {"state": "running", "task_counts": {}}, {})
        with mock.patch.object(via_spectio, "CANCEL_WAIT_S", 0.01):
            api, row = self.run_with(running, timeout=0)
        self.assertEqual(row["result"], "timeout")
        self.assertIn(("POST", "/api/v1/runs/run_1:cancel"), [(c[0], c[1]) for c in api.calls])
        self.assertIn("still running after 0 s", row["failure"])

    def test_polls_that_stop_answering_end_in_error(self):
        api, row = self.run_with((503, {"detail": "the server is restarting"}, {}))
        self.assertEqual(row["result"], "error")
        self.assertIn("the server is restarting", row["failure"])
        self.assertEqual([c[0] for c in api.calls].count("GET"), via_spectio.GET_TRIES)


    def test_a_dropped_connection_is_polled_again(self):
        api = fake_api({("GET", "/api/v1/runs/run_1"): (200, {"state": "succeeded"}, {})})
        real = api.call
        dropped = []

        def call(method, path, body=None, headers=None, timeout=30.0):
            if not dropped:  # the server restarts once
                dropped.append(path)
                raise via_spectio.ApiError("Connection reset by peer")
            return real(method, path, body, headers, timeout)

        api.call = call
        detail, how = via_spectio.follow(api, "run_1", "demo/apptainer", 60, 0)
        self.assertEqual((how, detail["state"]), ("succeeded", "succeeded"))


class MatrixTest(unittest.TestCase):
    def test_the_matrix_files_carry_every_row(self):
        rows = [
            {
                "engine": "nextflow",
                "pipeline": "demo",
                "source": "github.com/nf-core/demo",
                "software": "docker",
                "executor": "default",
                "result": "succeeded",
                "seconds": 5,
                "run_id": "run_1",
                "failure": None,
            },
            {
                "engine": "nextflow",
                "pipeline": "bacass",
                "source": "github.com/nf-core/bacass",
                "software": "conda",
                "executor": "default",
                "result": "failed",
                "seconds": 9,
                "run_id": None,
                "failure": "boom | bust",
            },
        ]
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            via_spectio.write_matrix(out, rows, {"server": "socket:/a/sock"})
            doc = json.loads((out / "matrix.json").read_text())
            self.assertEqual([r["pipeline"] for r in doc["rows"]], ["demo", "bacass"])
            self.assertEqual(doc["meta"]["server"], "socket:/a/sock")
            text = (out / "matrix.md").read_text()
        self.assertEqual(
            text.splitlines()[0],
            "| engine | pipeline | source | software | executor"
            " | result | seconds | run | failure |",
        )
        self.assertIn("| nextflow | demo | github.com/nf-core/demo | docker |", text)
        self.assertIn(r"boom \| bust", text)  # a cell cannot break the table
        self.assertIn("2 runs: failed 1, succeeded 1", text.splitlines()[-1])


class MainTest(unittest.TestCase):
    """run() end to end, the API faked: demo alone, signed in through the login subprocess."""

    def drive(self, argv, script=None):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        api = fake_api(
            script
            or {
                ("POST", "/api/v1/auth/magic-links:exchange"): (
                    204,
                    None,
                    {"set-cookie": [COOKIE]},
                ),
                ("POST", "/api/v1/catalog"): (201, {"name": "nf-demo"}, {}),
                ("POST", "/api/v1/runs"): (201, {"id": "run_1", "state": "queued"}, {}),
                ("GET", "/api/v1/runs/run_1"): [
                    (200, {"state": "succeeded", "task_counts": {"succeeded": 1}}, {})
                ],
            }
        )
        env = dict(os.environ)
        env.pop("SPECTIO_SERVER_KEY", None)
        login = subprocess.CompletedProcess(
            [], 0, stdout=f"spectio-ticket-v1 {json.dumps({'ticket': TICKET})}\n"
        )
        with (
            mock.patch.dict("os.environ", env, clear=True),
            mock.patch.object(via_spectio.subprocess, "run", return_value=login),
            mock.patch("sys.stdout", new_callable=io.StringIO),
        ):
            rc = via_spectio.run([*argv, "--out", f"{tmp}/wd", "--poll", "0"], api)
        return (
            rc,
            Path(os.path.realpath(f"{tmp}/wd")),
            api,
        )  # make_workdir resolves /tmp → /private/tmp

    def test_demo_alone_runs_and_the_matrix_is_written(self):
        rc, wd, api = self.drive(["--engine", "nextflow", "--name", "demo"])
        self.assertEqual(rc, 0)
        doc = json.loads((wd / "matrix.json").read_text())
        self.assertEqual(
            [(r["pipeline"], r["result"]) for r in doc["rows"]], [("demo", "succeeded")]
        )
        self.assertIn("| nextflow | demo |", (wd / "matrix.md").read_text())
        catalog = next(c[2] for c in api.calls if c[:2] == ("POST", "/api/v1/catalog"))
        self.assertEqual(catalog["name"], "nf-demo")  # registered before the launch

    def test_a_failed_run_makes_the_drive_fail(self):
        rc, _, _ = self.drive(
            ["--engine", "nextflow", "--name", "demo"],
            {
                ("POST", "/api/v1/auth/magic-links:exchange"): (
                    204,
                    None,
                    {"set-cookie": [COOKIE]},
                ),
                ("POST", "/api/v1/catalog"): (201, {}, {}),
                ("POST", "/api/v1/runs"): (201, {"id": "run_1"}, {}),
                ("GET", "/api/v1/runs/run_1"): (
                    200,
                    {"state": "failed", "failure": {"message": "x"}},
                    {},
                ),
            },
        )
        self.assertEqual(rc, 1)

    def test_all_beside_a_selection_is_refused(self):
        with self.assertRaises(SystemExit):
            self.drive(["--all", "--engine", "nextflow"])

    def test_nothing_selected_exits(self):
        with self.assertRaises(SystemExit):
            self.drive(["--engine", "nextflow", "--name", "no-such-pipeline"])


if __name__ == "__main__":
    unittest.main()
